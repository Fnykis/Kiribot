// "Skapa årets show" — user context menu command (right-click a member → Apps), only usable in ch_Show.
// The target user is ignored; the command just needs to be started from inside ch_Show.
// Builds a rhythm setlist in an ephemeral message, then (on confirm) creates one
// public thread per rhythm (optional link as first message) and posts a numbered
// "# Show YYYY" index in the channel.

const {
	ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
	StringSelectMenuBuilder, ChannelType, MessageType, ThreadAutoArchiveDuration, MessageFlags,
} = require('discord.js');
const logActivity = require('../core/logger');
const { ch_Show } = require('../core/constants');
const { getNickname } = require('../utils/interactionUtils');

const COMMAND_NAME = 'Skapa årets show';
const PREFIX = 'arsshow_';
const MAX_RHYTHMS = 20;        // 4 rows of 5 buttons in the edit picker + 1 row for "Avbryt"
const MAX_NAME_LENGTH = 80;    // button label limit
const MAX_LINK_LENGTH = 500;
const FULL_SHOW_NAME = 'Hela showen';   // extra thread created after the rhythm threads
const HIDDEN_ROLE_NAMES = ['aktiv', 'inaktiv'];
const INTRO_TIP = '💡 Det rekommenderas starkt att du har en Google Drive-länk redo för varje rytm innan du börjar — ' +
	'länken blir första meddelandet i rytmens tråd.';

// userId -> { rhythms: { name: string, link: string|null }[], year: number|null,
//             fullShowLink: string|null, publishing: boolean }
const sessions = new Map();

function getSession(userId) {
	return sessions.get(userId);
}

function expired(interaction) {
	return interaction.update({
		content: 'Sessionen har gått ut (boten kan ha startats om). Kör kommandot **' + COMMAND_NAME + '** igen.',
		components: [],
	});
}

// ---------- Views ----------

// Compact list for the main view: 🔗 marks rhythms that have a link.
function rhythmList(rhythms) {
	return rhythms.map((r, i) => `${i + 1}. ${r.name}${r.link ? ' 🔗' : ''}`).join('\n');
}

// Full list with links (angle brackets suppress embeds). Falls back to the compact
// list if it would blow Discord's 2000-char message limit.
function rhythmListWithLinks(rhythms, budget) {
	const full = rhythms.map((r, i) => `${i + 1}. ${r.name}${r.link ? ' — <' + r.link + '>' : ' — *ingen länk*'}`).join('\n');
	return full.length <= budget ? full : rhythmList(rhythms);
}

// Accepts an empty value (no link). Adds https:// if the scheme is missing.
// Returns { link } on success or { error } if the text isn't a usable http(s) URL.
function parseLink(raw) {
	const text = (raw || '').trim();
	if (!text) return { link: null };
	const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'https://' + text;
	try {
		const url = new URL(candidate);
		if ((url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.')) return { link: url.href };
	} catch { /* fall through */ }
	return { error: `⚠️ "${text}" är inte en giltig länk.` };
}

function mainView(session, notice) {
	const hasRhythms = session.rhythms.length > 0;
	const body = hasRhythms ? rhythmList(session.rhythms) : 'Ingen rytm har lagts till ännu.';
	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(PREFIX + 'add').setLabel('Lägg till rytm').setStyle(ButtonStyle.Primary)
			.setDisabled(session.rhythms.length >= MAX_RHYTHMS),
		new ButtonBuilder().setCustomId(PREFIX + 'editlist').setLabel('Ändra rytm').setStyle(ButtonStyle.Secondary)
			.setDisabled(!hasRhythms),
		new ButtonBuilder().setCustomId(PREFIX + 'finish').setLabel('Slutför').setStyle(ButtonStyle.Success)
			.setDisabled(!hasRhythms),
	);
	return { content: (notice ? notice + '\n\n' : '') + body, components: [row] };
}

function editListView(session) {
	const rows = [];
	session.rhythms.forEach((r, i) => {
		if (i % 5 === 0) rows.push(new ActionRowBuilder());
		rows[rows.length - 1].addComponents(
			new ButtonBuilder().setCustomId(PREFIX + 'pick_' + i).setLabel(`${i + 1}. ${r.name}`.slice(0, 80)).setStyle(ButtonStyle.Secondary),
		);
	});
	rows.push(new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(PREFIX + 'back').setLabel('Avbryt').setStyle(ButtonStyle.Danger),
	));
	return { content: 'Vilken rytm vill du ändra?', components: rows };
}

function editRhythmView(session, index) {
	const { name, link } = session.rhythms[index];
	const rows = [
		new ActionRowBuilder().addComponents(
			new ButtonBuilder().setCustomId(PREFIX + 'rename_' + index).setLabel('Ändra namn/länk').setStyle(ButtonStyle.Primary),
			new ButtonBuilder().setCustomId(PREFIX + 'remove_' + index).setLabel('Ta bort').setStyle(ButtonStyle.Danger),
			new ButtonBuilder().setCustomId(PREFIX + 'back').setLabel('Avbryt').setStyle(ButtonStyle.Secondary),
		),
	];
	if (session.rhythms.length > 1) {
		const select = new StringSelectMenuBuilder()
			.setCustomId(PREFIX + 'move_' + index)
			.setPlaceholder('Flytta till position…')
			.addOptions(session.rhythms.map((_, i) => ({
				label: `Position ${i + 1}`,
				value: String(i),
				default: i === index,
			})));
		rows.unshift(new ActionRowBuilder().addComponents(select));
	}
	return {
		content: `Ändra rytm: **${name}** (position ${index + 1})\nLänk: ${link ? '<' + link + '>' : '*ingen*'}`,
		components: rows,
	};
}

function confirmView(session) {
	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(PREFIX + 'publish').setLabel('Publicera').setStyle(ButtonStyle.Success),
		new ButtonBuilder().setCustomId(PREFIX + 'back').setLabel('Tillbaka').setStyle(ButtonStyle.Secondary),
	);
	const header = `# Show ${session.year}\n`;
	const fullShow = session.fullShowLink ? '<' + session.fullShowLink + '>' : '*ingen länk*';
	const footer = `\n\n**${FULL_SHOW_NAME}** — ${fullShow}` +
		'\n\n⚠️ Stämmer listan? När du klickar **Publicera** skapas en tråd per rytm plus en tråd för ' + FULL_SHOW_NAME +
		' (med länken som första meddelande) och listan postas i kanalen — den blir då synlig för resten av servern.';
	return {
		content: header + rhythmListWithLinks(session.rhythms, 2000 - header.length - footer.length) + footer,
		components: [row],
	};
}

// ---------- Modals ----------

function rhythmModal(customId, title, rhythm) {
	const nameInput = new TextInputBuilder()
		.setCustomId('name')
		.setLabel('Vad heter rytmen?')
		.setStyle(TextInputStyle.Short)
		.setRequired(true)
		.setMaxLength(MAX_NAME_LENGTH);
	if (rhythm?.name) nameInput.setValue(rhythm.name);
	const linkInput = new TextInputBuilder()
		.setCustomId('link')
		.setLabel('Länk (valfri), t.ex. Google Drive')
		.setPlaceholder('https://drive.google.com/…')
		.setStyle(TextInputStyle.Short)
		.setRequired(false)
		.setMaxLength(MAX_LINK_LENGTH);
	if (rhythm?.link) linkInput.setValue(rhythm.link);
	return new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(
		new ActionRowBuilder().addComponents(nameInput),
		new ActionRowBuilder().addComponents(linkInput),
	);
}

// Reads name + link from a rhythm modal. Returns { rhythm } or { error }.
function readRhythmModal(interaction) {
	const name = interaction.fields.getTextInputValue('name').trim();
	if (!name) return { error: '⚠️ Namnet kan inte vara tomt.' };
	const { link, error } = parseLink(interaction.fields.getTextInputValue('link'));
	if (error) return { error: error + ` Rytmen "${name}" sparades inte — försök igen.` };
	return { rhythm: { name, link } };
}

function yearModal(session) {
	const yearInput = new TextInputBuilder()
		.setCustomId('year')
		.setLabel('Vilket år gäller showen?')
		.setStyle(TextInputStyle.Short)
		.setRequired(true)
		.setMinLength(4)
		.setMaxLength(4)
		.setValue(String(session.year || new Date().getFullYear() + 1));
	const linkInput = new TextInputBuilder()
		.setCustomId('link')
		.setLabel(`Länk för ${FULL_SHOW_NAME} (valfri)`)
		.setPlaceholder('https://drive.google.com/…')
		.setStyle(TextInputStyle.Short)
		.setRequired(false)
		.setMaxLength(MAX_LINK_LENGTH);
	if (session.fullShowLink) linkInput.setValue(session.fullShowLink);
	return new ModalBuilder().setCustomId(PREFIX + 'modal_year').setTitle('Årets show').addComponents(
		new ActionRowBuilder().addComponents(yearInput),
		new ActionRowBuilder().addComponents(linkInput),
	);
}

// ---------- Entry point ----------

async function executeCommand(interaction) {
	if (interaction.channelId !== ch_Show) {
		await interaction.reply({ content: 'Det här kommandot kan bara användas i <#' + ch_Show + '>.', flags: MessageFlags.Ephemeral });
		return;
	}
	const session = { rhythms: [], year: null, fullShowLink: null, publishing: false };
	sessions.set(interaction.user.id, session);
	logActivity(getNickname(interaction) + ' started "' + COMMAND_NAME + '"');
	await interaction.reply({ ...mainView(session, INTRO_TIP), flags: MessageFlags.Ephemeral });
}

// ---------- Component / modal routing ----------

function matches(customId) {
	return customId.startsWith(PREFIX);
}

async function execute(interaction) {
	const session = getSession(interaction.user.id);
	if (!session) return expired(interaction);
	if (session.publishing) {
		return interaction.reply({ content: 'Showen publiceras redan…', flags: MessageFlags.Ephemeral });
	}

	const action = interaction.customId.slice(PREFIX.length);
	const indexArg = parseInt(action.split('_').pop(), 10);
	const validIndex = Number.isInteger(indexArg) && indexArg >= 0 && indexArg < session.rhythms.length;

	if (interaction.isModalSubmit()) {
		if (action === 'modal_add') {
			const { rhythm, error } = readRhythmModal(interaction);
			if (error) return interaction.update(mainView(session, error));
			if (session.rhythms.length >= MAX_RHYTHMS) return interaction.update(mainView(session, `⚠️ Max ${MAX_RHYTHMS} rytmer.`));
			session.rhythms.push(rhythm);
			return interaction.update(mainView(session));
		}
		if (action.startsWith('modal_rename_')) {
			if (!validIndex) return interaction.update(mainView(session));
			const { rhythm, error } = readRhythmModal(interaction);
			if (error) return interaction.update(mainView(session, error.replace('sparades inte', 'ändrades inte')));
			session.rhythms[indexArg] = rhythm;
			return interaction.update(mainView(session));
		}
		if (action === 'modal_year') {
			const raw = interaction.fields.getTextInputValue('year').trim();
			const year = Number(raw);
			if (!/^\d{4}$/.test(raw) || year < 2000 || year > 2100) {
				return interaction.update(mainView(session, `⚠️ "${raw}" är inte ett giltigt år. Klicka **Slutför** och försök igen.`));
			}
			const { link, error } = parseLink(interaction.fields.getTextInputValue('link'));
			if (error) return interaction.update(mainView(session, error + ' Klicka **Slutför** och försök igen.'));
			session.year = year;
			session.fullShowLink = link;
			return interaction.update(confirmView(session));
		}
		return;
	}

	if (interaction.isStringSelectMenu() && action.startsWith('move_')) {
		if (!validIndex) return interaction.update(mainView(session));
		const to = parseInt(interaction.values[0], 10);
		if (Number.isInteger(to) && to >= 0 && to < session.rhythms.length && to !== indexArg) {
			const [item] = session.rhythms.splice(indexArg, 1);
			session.rhythms.splice(to, 0, item);
		}
		return interaction.update(mainView(session));
	}

	if (!interaction.isButton()) return;

	if (action === 'add') return interaction.showModal(rhythmModal(PREFIX + 'modal_add', 'Lägg till rytm'));
	if (action === 'back') return interaction.update(mainView(session));
	if (action === 'editlist') {
		if (session.rhythms.length === 0) return interaction.update(mainView(session));
		return interaction.update(editListView(session));
	}
	if (action.startsWith('pick_')) {
		if (!validIndex) return interaction.update(mainView(session));
		return interaction.update(editRhythmView(session, indexArg));
	}
	if (action.startsWith('rename_')) {
		if (!validIndex) return interaction.update(mainView(session));
		return interaction.showModal(rhythmModal(PREFIX + 'modal_rename_' + indexArg, 'Ändra rytm', session.rhythms[indexArg]));
	}
	if (action.startsWith('remove_')) {
		if (validIndex) session.rhythms.splice(indexArg, 1);
		return interaction.update(mainView(session));
	}
	if (action === 'finish') {
		if (session.rhythms.length === 0) return interaction.update(mainView(session));
		return interaction.showModal(yearModal(session));
	}
	if (action === 'publish') {
		if (!session.year || session.rhythms.length === 0) return interaction.update(mainView(session));
		return publish(interaction, session);
	}
}

// ---------- Publish ----------

async function publish(interaction, session) {
	session.publishing = true;
	await interaction.update({ content: 'Publicerar showen…', components: [] });

	const channel = interaction.channel;
	const who = getNickname(interaction);
	const errors = [];
	const previous = [];      // { role, prevView } for every overwrite we touched
	let restoreFailed = false;

	// 0. Resolve every role up front: abort before touching anything if one is missing,
	// so threads are never created while a role can still see the channel.
	const roles = HIDDEN_ROLE_NAMES.map(name => ({
		name,
		role: interaction.guild.roles.cache.find(r => r.name.toLowerCase() === name),
	}));
	const missing = roles.filter(r => !r.role).map(r => '@' + r.name);
	if (missing.length) {
		session.publishing = false;
		logActivity(who + ' tried to publish show ' + session.year + ' but role(s) are missing: ' + missing.join(', '));
		await interaction.editReply({
			content: `❌ Avbrutet: hittade inte ${missing.join(' och ')}. Inget har ändrats — inga trådar skapades och behörigheterna är orörda.`,
			components: [new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId(PREFIX + 'back').setLabel('Tillbaka').setStyle(ButtonStyle.Secondary),
			)],
		});
		return;
	}

	try {
		if (!channel || channel.type !== ChannelType.GuildText) {
			throw new Error('Kanalen är inte en vanlig textkanal.');
		}

		// 1. Hide channel from aktiv/inaktiv, remembering previous ViewChannel state.
		for (const { role } of roles) {
			const overwrite = channel.permissionOverwrites.cache.get(role.id);
			const prevView = overwrite?.allow.has('ViewChannel') ? true : overwrite?.deny.has('ViewChannel') ? false : null;
			previous.push({ role, prevView });
			await channel.permissionOverwrites.edit(role, { ViewChannel: false }, { reason: COMMAND_NAME + ' (' + who + ')' });
		}
		logActivity(who + ' published show ' + session.year + ': hid channel from ' +
			previous.map(p => p.role.name + ' (was ' + p.prevView + ')').join(', '));

		// 2. One public thread per rhythm, plus a final "Hela showen" thread (no starter
		// message needed). If an entry has a link, post it as the thread's first message now —
		// while the channel is hidden and before anyone is added to the thread — so nobody is
		// notified about it.
		const entries = [...session.rhythms, { name: FULL_SHOW_NAME, link: session.fullShowLink }];
		const threads = [];
		for (const { name, link } of entries) {
			const thread = await channel.threads.create({
				name: name.slice(0, 100),
				type: ChannelType.PublicThread,
				autoArchiveDuration: ThreadAutoArchiveDuration.OneHour,
				reason: COMMAND_NAME + ' ' + session.year,
			});
			threads.push(thread);
			if (link) {
				try {
					await thread.send({ content: link, allowedMentions: { parse: [] } });
				} catch (error) {
					logActivity('Could not post link in show thread ' + name + ':', error);
					errors.push(`Länken kunde inte postas i tråden "${name}".`);
				}
			}
		}

		// 3. Remove the "X started a thread" system messages from the channel.
		await deleteThreadCreatedMessages(channel, threads.map(t => t.id), errors);

		// 4. Post the index message: numbered rhythm threads, then the "Hela showen" thread.
		const rhythmThreads = threads.slice(0, session.rhythms.length);
		const fullShowThread = threads[threads.length - 1];
		const list = rhythmThreads.map((t, i) => `${i + 1}. <#${t.id}>`).join('\n');
		await channel.send({ content: `# Show ${session.year}\n${list}\n\n<#${fullShowThread.id}>` });

		// 5. Restore permissions (the catch block also restores if anything above throws).
		restoreFailed = !(await restorePermissions(channel, previous));

		// 6. Silently add @aktiv members to every thread (needs the channel visible again).
		const aktivRole = previous.find(p => p.role.name.toLowerCase() === 'aktiv')?.role;
		if (restoreFailed) {
			errors.push('Behörigheterna kunde inte återställas, så @aktiv lades inte till i trådarna.');
		} else if (!aktivRole) {
			errors.push('@aktiv hittades inte, så ingen lades till i trådarna.');
		} else {
			for (let i = 0; i < threads.length; i++) {
				await addRoleToThread(threads[i], entries[i].name, aktivRole, errors);
			}
		}

		sessions.delete(interaction.user.id);
		const restoreNote = restoreFailed
			? '🔒 Behörigheterna kunde INTE återställas — kanalen är dold för @aktiv/@inaktiv. Återställ manuellt.'
			: 'Behörigheterna har återställts.';
		await interaction.editReply({
			content: `✅ Show ${session.year} publicerad med ${threads.length} trådar.\n${restoreNote}` +
				(errors.length ? '\n\n⚠️ ' + errors.join('\n⚠️ ') : ''),
			components: [],
		});
	} catch (error) {
		session.publishing = false;
		logActivity('Error publishing show for ' + who + ':', error);
		const restored = await restorePermissions(channel, previous);
		await interaction.editReply({
			content: '❌ Något gick fel vid publiceringen: ' + (error.message || error) +
				(restored
					? '\nBehörigheterna har återställts. Kontrollera kanalen innan du försöker igen (vissa trådar kan redan ha skapats).'
					: '\n🔒 Behörigheterna kunde INTE återställas — kanalen kan vara dold för @aktiv/@inaktiv. Återställ manuellt.'),
			components: [],
		}).catch(() => {});
	}
}

// Puts each touched role's ViewChannel back to what it was before (allow / deny / unset).
// Returns true if every overwrite was restored.
async function restorePermissions(channel, previous) {
	let ok = true;
	for (const { role, prevView } of previous) {
		try {
			await channel.permissionOverwrites.edit(role, { ViewChannel: prevView }, { reason: COMMAND_NAME + ' klar' });
		} catch (error) {
			ok = false;
			logActivity('Could not restore ViewChannel for @' + role.name + ' in show channel:', error);
		}
	}
	if (previous.length) {
		logActivity('Show channel permissions ' + (ok ? 'restored' : 'NOT fully restored') + ': ' +
			previous.map(p => p.role.name + ' -> ' + p.prevView).join(', '));
	}
	return ok;
}

// Adds a role's members to a thread without pinging: post a plain message, edit the role
// mention in (edits don't notify, but still add mentioned members), then delete it.
async function addRoleToThread(thread, rhythmName, role, errors) {
	const text = 'Årets show: ' + rhythmName;
	try {
		const msg = await thread.send({ content: text, allowedMentions: { parse: [] } });
		await msg.edit({ content: text + ' <@&' + role.id + '>', allowedMentions: { roles: [role.id] } });
		await new Promise(r => setTimeout(r, 1000));
		await msg.delete();
	} catch (error) {
		logActivity('Could not add @' + role.name + ' to thread ' + thread.name + ':', error);
		errors.push(`@${role.name} kunde inte läggas till i tråden "${rhythmName}".`);
	}
}

async function deleteThreadCreatedMessages(channel, threadIds, errors) {
	const remaining = new Set(threadIds);
	for (let attempt = 0; attempt < 3 && remaining.size > 0; attempt++) {
		if (attempt > 0) await new Promise(r => setTimeout(r, 1500));
		const recent = await channel.messages.fetch({ limit: 100 });
		for (const msg of recent.values()) {
			const threadId = msg.reference?.channelId;
			if (msg.type === MessageType.ThreadCreated && remaining.has(threadId)) {
				try {
					await msg.delete();
					remaining.delete(threadId);
				} catch (error) {
					logActivity('Could not delete thread-created message ' + msg.id + ':', error);
				}
			}
		}
	}
	if (remaining.size > 0) errors.push(`${remaining.size} "startade en tråd"-meddelande(n) kunde inte tas bort.`);
}

module.exports = { COMMAND_NAME, executeCommand, matches, execute };
