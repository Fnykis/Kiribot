const { Client, GatewayIntentBits, Partials } = require('discord.js');

const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildMembers,
		GatewayIntentBits.GuildMessages,
		GatewayIntentBits.MessageContent,
		GatewayIntentBits.GuildVoiceStates,
		GatewayIntentBits.GuildMessageReactions,
	],
	// Needed so reactions on messages from before the last restart still fire messageReactionAdd.
	partials: [Partials.Message, Partials.Reaction, Partials.User],
});

client.setMaxListeners(30);

module.exports = client;
