import { ChatInputCommandInteraction } from 'discord.js';
import { voiceReadManager } from '../services/voice/VoiceReadManager';
import { Command } from '../types/Command';
import { replyPrivately, requireSession } from './shared';

export const data: Command['data'] = {
  name: 'stop',
  description: 'Stop reading and leave the voice channel'
};

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const session = await requireSession(interaction);
  if (!session) return;
  voiceReadManager.endSession(session);
  await replyPrivately(interaction, '⏹️ Stopped reading.');
}
