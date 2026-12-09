const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMetricsStore } = require('../../src/core/messageMetrics');
const {
	ch_Spelningar,
	ch_PrivataMeddelanden,
	ch_ContactWorkgroup,
	ch_ContactInstrument,
} = require('../../src/core/constants');

function tmpDir() {
	return fs.mkdtempSync(path.join(os.tmpdir(), 'kiri-metrics-'));
}

const general = { id: 'c1', name: 'allmänt', parentId: 'cat1' };

test('counts messages and reactions per channel with monthly breakdown', () => {
	const dir = tmpDir();
	const store = createMetricsStore({ dir, now: () => new Date('2026-03-10T12:00:00Z') });
	store.recordMessage(general, new Date('2026-03-10T12:00:00Z'));
	store.recordMessage(general, new Date('2026-03-11T12:00:00Z'));
	store.recordReaction(general, { id: null, name: '👍' });
	store.recordReaction(general, { id: '999', name: 'kirilove' });
	store.flush();

	const data = JSON.parse(fs.readFileSync(path.join(dir, 'kiriaka-metrics-2026.json'), 'utf8'));
	const ch = data.channels.c1;
	assert.strictEqual(ch.messages, 2);
	assert.strictEqual(ch.reactions, 2);
	assert.deepStrictEqual(ch.months['03'], { messages: 2, reactions: 2 });
	assert.deepStrictEqual(ch.emojis, { '👍': 1, '999': 1 });
	assert.strictEqual(data.emojiNames['999'], 'kirilove');
	assert.ok(!JSON.stringify(data).includes('content'));
});

test('event forum threads are counted per thread under events', () => {
	const dir = tmpDir();
	const store = createMetricsStore({ dir, now: () => new Date('2026-12-01T12:00:00Z') });
	const thread = { id: 't1', name: '[SOC] Musikhjälpen 3 dec', parentId: ch_Spelningar };
	store.recordMessage(thread);
	store.recordMessage(thread);
	store.recordReaction(thread, { id: null, name: '🎺' });
	store.flush();

	const data = JSON.parse(fs.readFileSync(path.join(dir, 'kiriaka-metrics-2026.json'), 'utf8'));
	assert.deepStrictEqual(data.events.t1, { name: '[SOC] Musikhjälpen 3 dec', messages: 2, reactions: 1, emojis: { '🎺': 1 } });
	assert.deepStrictEqual(data.channels, {});
});

test('excluded channels and their threads are never counted', () => {
	const dir = tmpDir();
	const store = createMetricsStore({ dir, now: () => new Date('2026-06-01T12:00:00Z') });
	for (const id of [ch_PrivataMeddelanden, ch_ContactWorkgroup, ch_ContactInstrument]) {
		store.recordMessage({ id, name: 'x', parentId: null });
		store.recordMessage({ id: `thread-${id}`, name: 'x', parentId: id });
		store.recordReaction({ id, name: 'x', parentId: null }, { id: null, name: '👍' });
	}
	store.flush();
	assert.strictEqual(fs.existsSync(path.join(dir, 'kiriaka-metrics-2026.json')), false);
});

test('rolls over to a new file at Swedish New Year and resumes from disk', () => {
	const dir = tmpDir();
	let clock = new Date('2026-12-31T22:30:00Z'); // 23:30 in Stockholm
	const store = createMetricsStore({ dir, now: () => clock });
	store.recordMessage(general, clock);
	clock = new Date('2026-12-31T23:30:00Z'); // 00:30 Jan 1 in Stockholm
	store.recordMessage(general, clock);
	store.flush();

	const y2026 = JSON.parse(fs.readFileSync(path.join(dir, 'kiriaka-metrics-2026.json'), 'utf8'));
	const y2027 = JSON.parse(fs.readFileSync(path.join(dir, 'kiriaka-metrics-2027.json'), 'utf8'));
	assert.strictEqual(y2026.channels.c1.messages, 1);
	assert.strictEqual(y2027.channels.c1.messages, 1);
	assert.deepStrictEqual(Object.keys(y2027.channels.c1.months), ['01']);

	// New store (bot restart) continues counting from the saved file.
	const restarted = createMetricsStore({ dir, now: () => clock });
	restarted.recordMessage(general, clock);
	restarted.flush();
	const again = JSON.parse(fs.readFileSync(path.join(dir, 'kiriaka-metrics-2027.json'), 'utf8'));
	assert.strictEqual(again.channels.c1.messages, 2);
});

test('corrupt file is moved aside, not overwritten', () => {
	const dir = tmpDir();
	fs.writeFileSync(path.join(dir, 'kiriaka-metrics-2026.json'), '{not json');
	const logged = [];
	const store = createMetricsStore({ dir, now: () => new Date('2026-05-01T12:00:00Z'), log: msg => logged.push(msg) });
	store.recordMessage(general);
	store.flush();
	const files = fs.readdirSync(dir);
	assert.ok(files.some(f => f.startsWith('kiriaka-metrics-2026.corrupt-')));
	assert.strictEqual(logged.length, 1);
	assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'kiriaka-metrics-2026.json'), 'utf8')).channels.c1.messages, 1);
});
