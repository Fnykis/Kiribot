const test = require('node:test');
const assert = require('node:assert');
const { MessageFlags } = require('discord.js');

// Replace the modules drive.js pulls in, so no Google or Discord connection is made
function stub(request, exports) {
	const filename = require.resolve(request);
	require.cache[filename] = { id: filename, filename, loaded: true, exports };
}

let folders = []; // { id, name, year, createdTime }
const sent = [];

const fakeDrive = {
	files: {
		list: async ({ q }) => {
			const yearLookup = q.match(/name='(\d{4})'/);
			if (yearLookup) return { data: { files: [{ id: `year-${yearLookup[1]}` }] } };
			const parent = q.match(/^'([^']+)' in parents/)[1];
			return { data: { files: folders.filter(f => `year-${f.year}` === parent) } };
		},
	},
};

stub('googleapis', { google: { drive: () => fakeDrive } });
stub('../../src/services/google/auth', { createAuth: () => ({}) });
stub('../../src/core/logger', () => {});
stub('../../src/core/client', {
	guilds: { cache: { get: () => ({ channels: { cache: { get: () => ({ send: async m => sent.push(m) }) } } }) } },
});
stub('../../src/features/signup', {});
stub('../../src/features/eventThread', {});

const { checkEmptyDriveFolders } = require('../../src/services/google/drive');

async function runOn(t, date, driveFolders) {
	t.mock.timers.enable({ apis: ['Date'], now: date });
	folders = driveFolders;
	sent.length = 0;
	await checkEmptyDriveFolders();
	return sent;
}

test('January run lists December folders from both the old and new year folder', async t => {
	const messages = await runOn(t, new Date(2027, 0, 1, 9), [
		{ id: 'a', name: '261212 Julspelning', year: 2026, createdTime: new Date(2026, 11, 13).toISOString() },
		{ id: 'b', name: '270115 Januarispelning', year: 2027, createdTime: new Date(2026, 11, 20).toISOString() },
	]);

	assert.strictEqual(messages.length, 1);
	assert.match(messages[0].content, /261212 Julspelning/);
	assert.match(messages[0].content, /270115 Januarispelning/);
});

test('header is grammatical Swedish', async t => {
	const messages = await runOn(t, new Date(2026, 11, 1, 9), [
		{ id: 'a', name: '261115 Städdagar', year: 2026, createdTime: new Date(2026, 10, 16).toISOString() },
	]);

	assert.match(messages[0].content, /Mappar som skapades i november som fortfarande är tomma/);
});

test('message is sent without link previews', async t => {
	const messages = await runOn(t, new Date(2026, 11, 1, 9), [
		{ id: 'a', name: '261115 Städdagar', year: 2026, createdTime: new Date(2026, 10, 16).toISOString() },
	]);

	assert.strictEqual(messages[0].flags, MessageFlags.SuppressEmbeds);
});
