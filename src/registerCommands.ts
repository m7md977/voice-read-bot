import { REST, Routes } from 'discord.js';
import { devCommands, publicCommands } from './commands';
import config from './config';
import { logger } from './services/logging';

/** Replace the slash commands shown in Discord with the ones in this code */
export async function registerCommands(): Promise<void> {
  const rest = new REST({ version: '10' }).setToken(config.botToken);

  if (config.globalCommands) {
    await rest.put(Routes.applicationCommands(config.clientId), { body: publicCommands.map(command => command.data) });
    logger.info('COMMANDS', `Registered ${publicCommands.length} commands`);
  } else {
    logger.info('COMMANDS', 'GLOBAL_COMMANDS is not true, so public commands were not registered');
  }

  if (config.devServerId) {
    await rest.put(
      Routes.applicationGuildCommands(config.clientId, config.devServerId),
      { body: devCommands.map(command => command.data) }
    );
    logger.info('COMMANDS', `Registered ${devCommands.length} dev server command(s)`);
  }
}
