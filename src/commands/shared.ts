import { Guild, Interaction, MessageFlags, PermissionFlagsBits, RepliableInteraction } from 'discord.js';
import { voiceReadManager, VoiceReadSession } from '../services/voice/VoiceReadManager';

/** Reply that only the person who used the command can see */
export async function replyPrivately(interaction: RepliableInteraction, content: string): Promise<void> {
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({ content });
  } else {
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
  }
}

export function isServerAdmin(interaction: Interaction): boolean {
  return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

export function getVoiceChannel(guild: Guild, userId: string) {
  return guild.voiceStates.cache.get(userId)?.channel ?? null;
}

/** People listening with the bot can control it; so can server admins from anywhere */
export function canControl(interaction: Interaction, session: VoiceReadSession): boolean {
  return isServerAdmin(interaction) ||
    getVoiceChannel(session.guild, interaction.user.id)?.id === session.voiceChannel.id;
}

/** The session this person may control, or null after telling them why not */
export async function requireSession(interaction: RepliableInteraction): Promise<VoiceReadSession | null> {
  const session = interaction.guild ? voiceReadManager.getSession(interaction.guild.id) : undefined;
  if (!session) {
    await replyPrivately(interaction, 'ℹ️ I\'m not reading right now. Join a voice channel and use `/read`.');
    return null;
  }
  if (!canControl(interaction, session)) {
    await replyPrivately(interaction, `🔒 Join ${session.voiceChannel} to control the reading.`);
    return null;
  }
  return session;
}
