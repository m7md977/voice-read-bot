import { ChatInputCommandInteraction } from 'discord.js';
import { Command } from '../types/Command';
import { replyPrivately, requireSession } from './shared';

export const data: Command['data'] = {
  name: 'skip',
  description: 'Skip the message being read'
};

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const session = await requireSession(interaction);
  if (!session) return;
  await replyPrivately(interaction, session.skipCurrent() ? '⏭️ Skipped.' : 'ℹ️ Nothing is being read right now.');
}
