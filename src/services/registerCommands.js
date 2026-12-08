const { REST, Routes } = require('discord.js');
// Note: config.clientId is the Lineup Activity's app ID (used for OAuth), not the bot's,
// so the bot's application ID is looked up from the token below.
const { token, guildId } = require('../../config.json');

const commands = [
	{
		name: 'info',
		description: 'Lägg till eller ändra viktig information'
	},
	{
		name: 'one-time',
		description: 'Kör en tillfällig engångsfunktion från lokal fil',
		default_member_permissions: '8'
	},
	{
		name: 'Skapa årets show',
		type: 2 // User context menu (right-click a member → Apps); handler rejects use outside ch_Show
	}
];

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
	try {
		console.log('Started refreshing application (/) commands.');

		const { id: botApplicationId } = await rest.get(Routes.currentApplication());

		// Register commands for a specific guild (faster for testing)
		await rest.put(
			Routes.applicationGuildCommands(botApplicationId, guildId),
			{ body: commands }
		);

		console.log('Successfully registered application (/) commands.');
	} catch (error) {
		console.error('Error registering commands:', error);
	}
})();
