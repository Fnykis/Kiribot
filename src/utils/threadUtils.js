// Discord only adds a role's members to a thread when the role is mentioned by a message
// INSIDE the thread — a mention in the thread's starter message (which lives in the parent
// channel) pings them but adds nobody. This posts a plain message in the thread, edits the
// role mention in (edits don't notify, but still add the mentioned members), then deletes it.
// Throws on failure; callers decide how to log/report.
async function addRoleToThreadSilently(thread, roleId, {
    text = '​',
    sleep = ms => new Promise(r => setTimeout(r, ms)),
    deleteDelayMs = 1000
} = {}) {
    const msg = await thread.send({ content: text, allowedMentions: { parse: [] } });
    try {
        await msg.edit({ content: `${text} <@&${roleId}>`, allowedMentions: { parse: [], roles: [roleId] } });
        // Give Discord a moment to process the mention before the message disappears.
        await sleep(deleteDelayMs);
    } finally {
        await msg.delete().catch(() => {});
    }
}

module.exports = { addRoleToThreadSilently };
