import { ChannelType, ChatInputCommandInteraction, GuildTextBasedChannel, MessageFlags, PermissionFlagsBits } from 'discord.js';
import config from '../config';
import { logger } from '../services/logging';
import { voiceReadManager } from '../services/voice/VoiceReadManager';
import { Command } from '../types/Command';
import { getVoiceChannel, replyPrivately } from './shared';

export const data: Command['data'] = {
  name: 'read',
  description: 'Read this channel aloud in your voice channel'
};

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const { guild } = interaction;
  const textChannel = interaction.channel as GuildTextBasedChannel | null;
  if (!guild || !textChannel) return replyPrivately(interaction, 'Use this in a server channel.');

  if (config.ttsProvider !== 'elevenlabs' || !config.elevenLabsApiKey) {
    return replyPrivately(interaction, '❌ The bot\'s owner still needs to add an ElevenLabs API key.');
  }

  const voiceChannel = getVoiceChannel(guild, interaction.user.id);
  if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
    return replyPrivately(interaction, '👋 Join a voice channel first, then use `/read` again.');
  }

  const me = guild.members.me ?? await guild.members.fetchMe();
  const missing = [
    { name: `View Channel in ${voiceChannel}`, ok: voiceChannel.permissionsFor(me).has(PermissionFlagsBits.ViewChannel) },
    { name: `Connect in ${voiceChannel}`, ok: voiceChannel.permissionsFor(me).has(PermissionFlagsBits.Connect) },
    { name: `Speak in ${voiceChannel}`, ok: voiceChannel.permissionsFor(me).has(PermissionFlagsBits.Speak) },
    { name: `View Channel in ${textChannel}`, ok: textChannel.permissionsFor(me).has(PermissionFlagsBits.ViewChannel) }
  ].filter(permission => !permission.ok);
  if (missing.length > 0) {
    return replyPrivately(interaction, `❌ Ask an admin to give me:\n${missing.map(({ name }) => `• ${name}`).join('\n')}`);
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let session = voiceReadManager.getSession(guild.id);
  const alreadyHere = session?.voiceChannel.id === voiceChannel.id && session.sourceTextChannel.id === textChannel.id;

  if (session && session.voiceChannel.id !== voiceChannel.id &&
      session.voiceChannel.members.some(member => !member.user.bot)) {
    return replyPrivately(interaction, `ℹ️ I'm already reading for people in ${session.voiceChannel}. Join them, or ask them to use \`/stop\`.`);
  }

  if (!session || !alreadyHere) {
    try {
      session = await voiceReadManager.startSession(guild, voiceChannel, textChannel);
    } catch (error) {
      logger.error('READ_COMMAND', 'Failed to start reading', error, guild);
      return replyPrivately(interaction, `❌ I couldn't join ${voiceChannel}. It may be full. Please try again in a moment.`);
    }
  }

  let panelPosted = true;
  try {
    await session.postPanel();
  } catch (error) {
    panelPosted = false;
    logger.warn('READ_COMMAND', 'Could not post the control panel', error, guild);
  }

  await replyPrivately(interaction,
    (alreadyHere ? '✅ I\'m already reading this channel.' : `✅ Reading ${textChannel} in ${voiceChannel}.`) +
    (panelPosted
      ? '\nWant your own voice? Use `/voice choose`.'
      : '\n⚠️ I can\'t post buttons here (I need Send Messages and Embed Links). Use `/skip` and `/stop` instead.'));
}
