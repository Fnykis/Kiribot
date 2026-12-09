const fs = require('fs');
const path = require('path');
const logActivity = require('./logger');
const {
	ch_Spelningar,
	ch_PrivataMeddelanden,
	ch_ContactWorkgroup,
	ch_ContactInstrument,
} = require('./constants');

// Yearly message/reaction counters. Counts only — no message content, no user ids.
// One file per year: logs/metrics/yearly/kiriaka-metrics-<year>.json. Year/month are taken in
// Swedish time so the rollover happens at local midnight on New Year's Eve.

const DEFAULT_DIR = path.join(__dirname, '..', '..', 'logs', 'metrics', 'yearly');
const FLUSH_INTERVAL_MS = 5 * 60 * 1000;
const TIME_ZONE = 'Europe/Stockholm';

// Channels never counted. A thread inside one of these is excluded too.
const EXCLUDED_CHANNELS = new Set([ch_PrivataMeddelanden, ch_ContactWorkgroup, ch_ContactInstrument]);

// Forum whose threads are individual events — counted per thread under "events".
const EVENT_FORUM = ch_Spelningar;

const ymFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit' });

function yearMonth(date) {
	const parts = ymFormatter.formatToParts(date);
	return {
		year: parts.find(p => p.type === 'year').value,
		month: parts.find(p => p.type === 'month').value,
	};
}

function emptyYear(year) {
	return { version: 1, year: Number(year), updatedAt: null, channels: {}, events: {}, emojiNames: {} };
}

function createMetricsStore({ dir = DEFAULT_DIR, now = () => new Date(), log = logActivity } = {}) {
	const years = new Map(); // year string -> data
	const dirty = new Set();

	function filePath(year) {
		return path.join(dir, `kiriaka-metrics-${year}.json`);
	}

	function load(year) {
		if (years.has(year)) return years.get(year);
		let data = emptyYear(year);
		const file = filePath(year);
		try {
			if (fs.existsSync(file)) {
				const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
				data = { ...emptyYear(year), ...parsed };
			}
		} catch (err) {
			// Never overwrite a file we failed to read: move it aside and start fresh.
			const aside = path.join(dir, `kiriaka-metrics-${year}.corrupt-${Date.now()}.json`);
			try { fs.renameSync(file, aside); } catch (_) {}
			log(`messageMetrics: could not read ${file}, moved to ${aside}: ${err.message}`);
		}
		years.set(year, data);
		return data;
	}

	function bucketFor(data, channel) {
		if (channel.parentId === EVENT_FORUM) {
			const entry = data.events[channel.id] ||= { name: channel.name, messages: 0, reactions: 0, emojis: {} };
			entry.name = channel.name ?? entry.name;
			return entry;
		}
		const entry = data.channels[channel.id] ||= {
			name: channel.name, parentId: channel.parentId ?? null, messages: 0, reactions: 0, months: {}, emojis: {},
		};
		entry.name = channel.name ?? entry.name;
		entry.parentId = channel.parentId ?? entry.parentId;
		return entry;
	}

	function isExcluded(channel) {
		if (!channel) return true;
		if (channel.id === EVENT_FORUM) return true; // forum itself has no messages, only threads
		return EXCLUDED_CHANNELS.has(channel.id) || EXCLUDED_CHANNELS.has(channel.parentId);
	}

	function bump(channel, date, kind, emoji) {
		if (isExcluded(channel)) return;
		const { year, month } = yearMonth(date);
		const data = load(year);
		const entry = bucketFor(data, channel);
		entry[kind] += 1;
		if (entry.months) {
			const m = entry.months[month] ||= { messages: 0, reactions: 0 };
			m[kind] += 1;
		}
		if (emoji) {
			const key = emoji.id || emoji.name;
			if (key) {
				entry.emojis[key] = (entry.emojis[key] || 0) + 1;
				if (emoji.id && emoji.name) data.emojiNames[emoji.id] = emoji.name;
			}
		}
		dirty.add(year);
	}

	// channel: { id, name, parentId }. date: when the message was created.
	function recordMessage(channel, date = now()) {
		bump(channel, date, 'messages');
	}

	// Reactions are counted in the year/month they are added, not when the message was written.
	function recordReaction(channel, emoji) {
		bump(channel, now(), 'reactions', emoji);
	}

	// Synchronous write (tmp file + rename): no overlapping saves, no half-written files.
	function flush() {
		if (dirty.size === 0) return;
		fs.mkdirSync(dir, { recursive: true });
		for (const year of dirty) {
			const data = years.get(year);
			data.updatedAt = now().toISOString();
			const file = filePath(year);
			const tmp = `${file}.tmp`;
			fs.writeFileSync(tmp, JSON.stringify(data, null, '\t'));
			fs.renameSync(tmp, file);
		}
		dirty.clear();
		// Past years are done once written; keep only the current year in memory.
		const current = yearMonth(now()).year;
		for (const year of years.keys()) {
			if (year !== current) years.delete(year);
		}
	}

	function snapshot(year) {
		return load(String(year));
	}

	return { recordMessage, recordReaction, flush, snapshot };
}

// Shared instance for the bot.
const store = createMetricsStore();
let started = false;

function safeFlush() {
	try {
		store.flush();
	} catch (err) {
		logActivity(`messageMetrics: flush failed: ${err.message}`);
	}
}

function start() {
	if (started) return;
	started = true;
	setInterval(safeFlush, FLUSH_INTERVAL_MS).unref();
	process.on('exit', safeFlush);
	for (const signal of ['SIGINT', 'SIGTERM']) {
		process.once(signal, () => {
			safeFlush();
			process.exit(0);
		});
	}
}

module.exports = {
	createMetricsStore,
	start,
	recordMessage: (...args) => { try { store.recordMessage(...args); } catch (_) {} },
	recordReaction: (...args) => { try { store.recordReaction(...args); } catch (_) {} },
	flush: safeFlush,
};
