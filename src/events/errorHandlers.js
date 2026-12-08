const client = require('../core/client');
const logActivity = require('../core/logger');

function register() {
	// Add error handlers to prevent crashes
	client.on('error', (error) => {
		logActivity('Discord client error:', error);
	});

	// discord.js queues and retries rate-limited requests automatically. Short per-route
	// waits (e.g. bulk message deletes hitting the 5-per-5s bucket) are normal — only log
	// global limits or long waits, which signal a real problem.
	client.rest.on('rateLimited', (info) => {
		if (!info.global && info.retryAfter < 10000) return;
		logActivity(`Rate limited by Discord API: ${info.method} ${info.route} — retry after ${info.retryAfter}ms (global: ${info.global}, scope: ${info.scope})`);
	});

	client.rest.on('invalidRequestWarning', (invalidRequestWarningData) => {
		logActivity('Invalid request warning from Discord API:', invalidRequestWarningData);
	});

	client.on('disconnect', () => {
		logActivity('Discord client disconnected. Will attempt to reconnect.');
	});

	process.on('unhandledRejection', (reason, promise) => {
		let errorDetails = '';
		if (reason instanceof Error) {
			errorDetails = `Error: ${reason.name} - ${reason.message}${reason.code ? ` (code: ${reason.code})` : ''}`;
			if (reason.stack) {
				errorDetails += `\nStack: ${reason.stack.split('\n').slice(0, 5).join('\n')}`;
			}
		} else {
			errorDetails = `Reason: ${String(reason)}`;
		}
		logActivity(`Unhandled Rejection: ${errorDetails}`);
	});

	process.on('uncaughtException', (error) => {
		logActivity('Uncaught Exception:', error);
		logActivity('WARNING: Uncaught exception detected. The application may be in an unstable state.');
	});
}

module.exports = { register };
