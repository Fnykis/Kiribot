const { Events } = require('discord.js');
const client = require('../core/client');
const messageMetrics = require('../core/messageMetrics');

module.exports = {
	name: Events.MessageReactionAdd,
	once: false,
	async execute(reaction, user) {
		try {
			if (user.partial) user = await user.fetch();
			if (user.bot) return;

			// Reaction/message may be partial (message from before the last restart);
			// channelId and emoji are always present, so no message fetch is needed.
			const channelId = reaction.message.channelId;
			const channel = client.channels.cache.get(channelId)
				?? await client.channels.fetch(channelId).catch(() => null);
			if (!channel) return;

			messageMetrics.recordReaction(channel, reaction.emoji);
		} catch (_) {
			// Metrics must never break anything.
		}
	},
};
