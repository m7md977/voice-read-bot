import { ChatInputCommandInteraction } from 'discord.js';
import { Command } from '../types/Command';
import { replyPrivately } from './shared';

export const data: Command['data'] = {
  name: 'help',
  description: 'How to use the bot'
};

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await replyPrivately(interaction, [
    '**To start:** join a voice channel, then use `/read` in the channel you want read aloud.',
    '',
    '`/read` start reading this channel',
    '`/skip` skip the current message',
    '`/stop` stop and leave',
    '`/voice choose` pick the voice that reads *your* messages',
    '`/voice add` use your own ElevenLabs voice; only you can use it',
    '`/voice remove` delete your own voice from the bot',
    '`/settings` server voice, quality, speed and volume'
  ].join('\n'));
}
