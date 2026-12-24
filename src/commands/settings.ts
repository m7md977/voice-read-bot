import { ChatInputCommandInteraction } from 'discord.js';
import { ELEVENLABS_MODELS, ELEVENLABS_VOICE_CHOICES, findVoiceById } from '../config';
import { GuildSettings, guildSettingsStore } from '../services/storage/GuildSettingsStore';
import { PRIVATE_VOICE, userVoiceStore } from '../services/storage/UserVoiceStore';
import { voiceReadManager } from '../services/voice/VoiceReadManager';
import { Command } from '../types/Command';
import { canControl, isServerAdmin, replyPrivately } from './shared';

export const data: Command['data'] = {
  name: 'settings',
  description: 'See or change how the bot reads in this server',
  options: [
    {
      name: 'voice',
      description: 'Voice for everyone who has not picked their own',
      type: 3, // STRING
      choices: ELEVENLABS_VOICE_CHOICES
    },
    {
      name: 'quality',
      description: 'ElevenLabs model',
      type: 3, // STRING
      choices: Object.values(ELEVENLABS_MODELS).map(model => ({
        name: `${model.name} (${model.description})`,
        value: model.id
      }))
    },
    {
      name: 'speed',
      description: '1 is normal, 0.5 is half speed, 2 is double',
      type: 10, // NUMBER
      min_value: 0.5,
      max_value: 2
    },
    {
      name: 'volume',
      description: '100 is normal, 200 is loudest',
      type: 4, // INTEGER
      min_value: 0,
      max_value: 200
    }
  ]
};

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const { guild, options, user } = interaction;
  if (!guild) return replyPrivately(interaction, 'Use this in a server.');

  const changes: GuildSettings = {};
  const voiceId = options.getString('voice');
  const modelId = options.getString('quality');
  const speed = options.getNumber('speed');
  const volume = options.getInteger('volume');
  if (voiceId !== null) changes.voiceId = voiceId;
  if (modelId !== null) changes.modelId = modelId;
  if (speed !== null) changes.speed = speed;
  if (volume !== null) changes.volume = volume;

  const isChange = Object.keys(changes).length > 0;
  if (isChange) {
    const session = voiceReadManager.getSession(guild.id);
    if (session ? !canControl(interaction, session) : !isServerAdmin(interaction)) {
      return replyPrivately(interaction, '🔒 To change settings, be in the voice channel while I\'m reading, or ask a server admin.');
    }
    guildSettingsStore.update(guild.id, changes);
  }

  const settings = guildSettingsStore.get(guild.id);
  const choice = userVoiceStore.getChoice(guild.id, user.id);
  const ownVoice = choice === PRIVATE_VOICE ? '🔒 your private voice' : choice && findVoiceById(choice)?.name;

  await replyPrivately(interaction, [
    isChange ? '✅ **Saved.** This applies from the next message.' : '⚙️ **Settings for this server**',
    `• Voice: ${findVoiceById(settings.voiceId)?.name ?? 'Bot default'}`,
    `• Quality: ${settings.model.name}`,
    `• Speed: ${settings.speed}×`,
    `• Volume: ${settings.volume}%`,
    '',
    `Your messages are read with ${ownVoice || 'the server voice'}. Change that with \`/voice choose\`.`
  ].join('\n'));
}
