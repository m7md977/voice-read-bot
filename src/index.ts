import { Client, GatewayIntentBits, Events, MessageFlags } from 'discord.js';
import { voiceReadManager } from './services/voice/VoiceReadManager';
import { logger } from './services/logging';
import config from './config';
import { commands } from './commands';
import { handlePanelButton } from './commands/panelButtons';
import { registerCommands } from './registerCommands';
import { initializeDiscordLogger, getDiscordLogger } from './utils/discordLogger';

// Create a new client instance
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

client.once(Events.ClientReady, async () => {
  logger.info('BOT', `Ready! Logged in as ${client.user?.tag}`);
  logger.info('BOT', `Voice Read Bot is active in ${client.guilds.cache.size} servers`);
  
  // Keep the commands shown in Discord in step with the running code
  await registerCommands().catch(error => logger.error('BOT', 'Could not register slash commands', error));
  
  // Initialize Discord logger
  initializeDiscordLogger(client);
  
  // Log all servers on startup
  const guilds = client.guilds.cache;
  if (guilds.size > 0) {
    logger.info('BOT', 'Current servers:');
    guilds.forEach(guild => {
      logger.info('BOT', `  - ${guild.name} (ID: ${guild.id}, Members: ${guild.memberCount})`);
    });
  }
  
  // Send startup log to Discord
  const discordLogger = getDiscordLogger();
  if (discordLogger) {
    await discordLogger.sendStartupLog();
  }
  
  // Set bot status to "Playing /read"
  client.user?.setActivity('/read', { type: 0 }); // 0 is ActivityType.Playing
});

// Handle slash commands, their suggestions, and the control panel buttons
client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isAutocomplete()) {
    try {
      await commands.get(interaction.commandName)?.autocomplete?.(interaction);
    } catch (error) {
      logger.warn('BOT', `Suggestions failed for ${interaction.commandName}`, error);
    }
    return;
  }

  if (interaction.isButton()) {
    try {
      await handlePanelButton(interaction);
    } catch (error) {
      logger.error('BOT', 'Error handling a panel button', error, interaction.guild ?? undefined);
    }
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  const command = commands.get(interaction.commandName);

  if (!command) {
    logger.warn('BOT', `No command matching ${interaction.commandName} was found.`);
    return;
  }

  try {
    await command.execute(interaction);
  } catch (error) {
    logger.error('BOT', `Error executing command ${interaction.commandName}`, error, interaction.guild ?? undefined);
    
    const errorReply = {
      content: '❌ Something went wrong. Please try again.',
      flags: MessageFlags.Ephemeral,
    } as const;

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(errorReply);
    } else {
      await interaction.reply(errorReply);
    }
  }
});

// Handle message events for voice reading
client.on(Events.MessageCreate, async message => {
  // Skip bot messages
  if (message.author.bot) return;
  
  // Skip messages without content
  if (!message.content) return;
  
  // Only process guild messages
  if (!message.guild) return;
  
  try {
    // Check if there's an active voice reading session for this text channel
    const session = voiceReadManager.findSessionByTextChannel(message.guild.id, message.channelId);
    if (!session) return;
    
    // Get nickname (display name) or fallback to username
    const member = message.member;
    let displayName = member?.displayName || message.author.displayName || message.author.username;
    
    // Shorten long nicknames (max 20 characters)
    if (displayName.length > 20) {
      displayName = displayName.substring(0, 17) + '...';
    }
    
    // Enqueue the message for reading
    await session.enqueue(message.content, displayName, message.author.id, message.id);
    
  } catch (error) {
    logger.error('MESSAGE_HANDLER', 'Error processing message for voice reading', error, message.guild);
  }
});

// Handle deleted messages: remove them from the voice reading queue
client.on(Events.MessageDelete, message => {
  if (!message.guild) return;
  
  try {
    const removed = voiceReadManager.findSessionByTextChannel(message.guild.id, message.channelId)?.removeById(message.id);
    if (removed) {
      logger.debug('MESSAGE_HANDLER', `Removed deleted message ${message.id} from voice reading`);
    }
  } catch (error) {
    logger.error('MESSAGE_HANDLER', 'Error handling message deletion', error, message.guild);
  }
});

// Handle edited messages: re-filter their queued text (or remove it)
client.on(Events.MessageUpdate, (oldMessage, newMessage) => {
  if (!newMessage.guild) return;
  
  try {
    const session = voiceReadManager.findSessionByTextChannel(newMessage.guild.id, newMessage.channelId);
    if (!session) return;
    
    if (typeof newMessage.content === 'string' && newMessage.content.trim()) {
      session.updateById(newMessage.id, newMessage.content);
    } else {
      // Content removed/embed-only edit — treat as a delete for queue purposes
      session.removeById(newMessage.id);
    }
  } catch (error) {
    logger.error('MESSAGE_HANDLER', 'Error handling message edit', error, newMessage.guild);
  }
});

// Handle voice state updates for session management
client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  try {
    // Handle users leaving voice channels where voice reading is active
    if (oldState.channel && !newState.channel) {
      // User left a channel - this is handled by the VoiceReadSession's empty channel monitoring
      logger.debug('VOICE_STATE', `User ${newState.member?.displayName} left voice channel ${oldState.channel.name}`);
    }
    
    // Handle users joining voice channels where voice reading is active
    if (!oldState.channel && newState.channel) {
      logger.debug('VOICE_STATE', `User ${newState.member?.displayName} joined voice channel ${newState.channel.name}`);
    }
    
  } catch (error) {
    logger.error('VOICE_STATE_HANDLER', 'Error handling voice state update', error, newState.guild);
  }
});

// Handle errors
client.on(Events.Error, error => {
  logger.error('CLIENT_ERROR', 'Discord client error', error);
});

// Handle warnings
client.on(Events.Warn, info => {
  logger.warn('CLIENT_WARN', 'Discord client warning', info);
});

// Handle guild join events
client.on(Events.GuildCreate, async guild => {
  logger.info('GUILD_JOIN', `Bot joined a new server: ${guild.name} (ID: ${guild.id}, Members: ${guild.memberCount})`);
  logger.info('GUILD_JOIN', `Total servers: ${client.guilds.cache.size}`);
  
  // Fetch owner information and send to Discord
  try {
    const owner = await guild.fetchOwner();
    logger.info('GUILD_JOIN', `Server owner: ${owner.user.tag} (${owner.user.id})`);
    
    // Send to join-left Discord channel
    const discordLogger = getDiscordLogger();
    if (discordLogger) {
      await discordLogger.sendJoinLeaveLog(
        'join',
        guild.name,
        guild.id,
        guild.memberCount,
        owner.user.tag,
        owner.user.id
      );
    }
  } catch (error) {
    logger.debug('GUILD_JOIN', 'Could not fetch owner information', error);
    
    // Still send log without owner info
    const discordLogger = getDiscordLogger();
    if (discordLogger) {
      await discordLogger.sendJoinLeaveLog(
        'join',
        guild.name,
        guild.id,
        guild.memberCount
      );
    }
  }
});

// Handle guild leave events
client.on(Events.GuildDelete, async guild => {
  logger.info('GUILD_LEAVE', `Bot left server: ${guild.name} (ID: ${guild.id})`);
  logger.info('GUILD_LEAVE', `Total servers: ${client.guilds.cache.size}`);
  
  // Send to join-left Discord channel
  const discordLogger = getDiscordLogger();
  if (discordLogger) {
    await discordLogger.sendJoinLeaveLog(
      'leave',
      guild.name,
      guild.id,
      guild.memberCount
    );
  }
  
  // Clean up any active voice reading sessions for this guild so their
  // timers and voice connections don't leak after we've left.
  voiceReadManager.stopSession(guild.id);
});

// Graceful shutdown
process.on('SIGINT', () => {
  logger.info('BOT', 'Received SIGINT, shutting down gracefully...');
  client.destroy();
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('BOT', 'Received SIGTERM, shutting down gracefully...');
  client.destroy();
  process.exit(0);
});

// Log in to Discord with your client's token
client.login(config.botToken).catch(error => {
  logger.error('BOT', 'Failed to login to Discord', error);
  process.exit(1);
});
