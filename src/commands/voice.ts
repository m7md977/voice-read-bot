import { AutocompleteInteraction, ChatInputCommandInteraction, Guild, MessageFlags, User } from 'discord.js';
import config, { ELEVENLABS_VOICES, ELEVENLABS_VOICE_CHOICES, findVoiceById, isKnownVoiceId } from '../config';
import { logger } from '../services/logging';
import { guildSettingsStore } from '../services/storage/GuildSettingsStore';
import { PRIVATE_VOICE, userVoiceStore } from '../services/storage/UserVoiceStore';
import { checkVoice, isVoiceIdFormat } from '../services/voice/elevenlabs';
import { Command } from '../types/Command';
import { isServerAdmin, replyPrivately } from './shared';

const SERVER_VOICE = 'server';

const userOption = {
  name: 'user',
  description: 'Admins only: do this for someone else',
  type: 6 // USER
} as const;

export const data: Command['data'] = {
  name: 'voice',
  description: 'The voice that reads your messages',
  options: [
    {
      name: 'choose',
      description: 'Pick the voice that reads your messages',
      type: 1, // SUB_COMMAND
      options: [
        {
          name: 'voice',
          description: 'Pick from the list',
          type: 3, // STRING
          required: true,
          autocomplete: true
        },
        userOption
      ]
    },
    {
      name: 'add',
      description: 'Use your own ElevenLabs voice. Nobody else can use it',
      type: 1, // SUB_COMMAND
      options: [
        {
          name: 'id',
          description: 'The Voice ID from ElevenLabs. Nobody else sees it',
          type: 3, // STRING
          required: true,
          max_length: 100
        },
        userOption
      ]
    },
    {
      name: 'remove',
      description: 'Delete your own voice from the bot',
      type: 1, // SUB_COMMAND
      options: [userOption]
    }
  ]
};

export async function autocomplete(interaction: AutocompleteInteraction): Promise<void> {
  const typed = interaction.options.getFocused().toLowerCase();
  const targetId = interaction.options.get('user')?.value ?? interaction.user.id;

  const choices = [{ name: '↩️ Server voice (no personal voice)', value: SERVER_VOICE }];
  // A private voice is only ever offered to the person it belongs to
  if (targetId === interaction.user.id && userVoiceStore.getPrivate(interaction.user.id)) {
    choices.unshift({ name: '🔒 My private voice', value: PRIVATE_VOICE });
  }
  choices.push(...ELEVENLABS_VOICE_CHOICES);

  await interaction.respond(choices.filter(choice => choice.name.toLowerCase().includes(typed)).slice(0, 25));
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const { guild } = interaction;
  if (!guild) return replyPrivately(interaction, 'Use this in a server.');

  const target = interaction.options.getUser('user') ?? interaction.user;
  if (target.id !== interaction.user.id) {
    if (!isServerAdmin(interaction)) {
      return replyPrivately(interaction, '🔒 You can only change your own voice.');
    }
    if (target.bot || !await guild.members.fetch(target.id).catch(() => null)) {
      return replyPrivately(interaction, '❌ Pick a member of this server.');
    }
  }

  switch (interaction.options.getSubcommand()) {
    case 'choose': return choose(interaction, guild, target);
    case 'add': return add(interaction, guild, target);
    case 'remove': return remove(interaction, target);
  }
}

async function choose(interaction: ChatInputCommandInteraction, guild: Guild, target: User): Promise<void> {
  const isSelf = target.id === interaction.user.id;
  const whose = isSelf ? 'Your messages' : `Messages from ${target}`;
  const picked = interaction.options.getString('voice', true).trim();

  if (picked === SERVER_VOICE) {
    userVoiceStore.reset(guild.id, target.id);
    return replyPrivately(interaction, `✅ ${whose} will use the server voice.`);
  }

  if (picked === PRIVATE_VOICE && isSelf && userVoiceStore.getPrivate(target.id)) {
    userVoiceStore.choose(guild.id, target.id, PRIVATE_VOICE);
    return replyPrivately(interaction, '✅ Your messages will use 🔒 your private voice.');
  }

  // Typing "george" and pressing Enter works too
  const typedName = picked.toLowerCase();
  const voice = findVoiceById(picked) ??
    (Object.hasOwn(ELEVENLABS_VOICES, typedName) ? ELEVENLABS_VOICES[typedName] : undefined);
  if (!voice) {
    return replyPrivately(interaction, '❌ Pick a voice from the list. To use your own ElevenLabs voice, use `/voice add`.');
  }
  userVoiceStore.choose(guild.id, target.id, voice.id);
  return replyPrivately(interaction, `✅ ${whose} will use **${voice.name}**.`);
}

async function add(interaction: ChatInputCommandInteraction, guild: Guild, target: User): Promise<void> {
  const isSelf = target.id === interaction.user.id;
  const voiceId = interaction.options.getString('id', true).trim();

  if (!isVoiceIdFormat(voiceId)) {
    return replyPrivately(interaction, '❌ That doesn\'t look like a Voice ID. In ElevenLabs, open **Voices**, find your voice, and choose **Copy voice ID** from its menu.');
  }
  if (isKnownVoiceId(voiceId) || voiceId === config.elevenLabsVoiceId) {
    return replyPrivately(interaction, 'ℹ️ That voice is shared with everyone, so it can\'t be made private. Pick it with `/voice choose`.');
  }
  // An admin of one server must not replace a voice someone set up for themselves
  const current = userVoiceStore.getPrivate(target.id);
  if (!isSelf && current && current.addedBy !== interaction.user.id) {
    return replyPrivately(interaction, `🔒 ${target} already has a private voice. Only they can change it.`);
  }
  const taken = '🔒 That voice belongs to someone else.';
  if (userVoiceStore.isOwnedByAnother(voiceId, target.id)) return replyPrivately(interaction, taken);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const problem = await checkVoice(voiceId, guildSettingsStore.get(guild.id).model);
  if (problem) {
    return replyPrivately(interaction, problem.status === 404
      ? '❌ ElevenLabs can\'t find that voice. It must be in the same ElevenLabs account as the bot\'s API key.'
      : `❌ ElevenLabs didn't accept that voice (\`${problem.code}\`). Nothing was saved.`);
  }

  if (!userVoiceStore.addPrivate(guild.id, target.id, voiceId, interaction.user.id)) {
    return replyPrivately(interaction, taken);
  }
  logger.info('VOICE_COMMAND', `Private voice saved for user ${target.id}`);
  return replyPrivately(interaction, isSelf
    ? '✅ Your messages will now be read in your own voice.\n🔒 Only you can use it. In other servers, pick it with `/voice choose`.'
    : `✅ Messages from ${target} will now use that voice.\n🔒 Only ${target} can use it.`);
}

async function remove(interaction: ChatInputCommandInteraction, target: User): Promise<void> {
  const isSelf = target.id === interaction.user.id;
  const current = userVoiceStore.getPrivate(target.id);

  if (!isSelf && current && current.addedBy !== interaction.user.id) {
    return replyPrivately(interaction, `🔒 Only ${target} can remove their private voice.`);
  }
  if (!current) {
    return replyPrivately(interaction, `ℹ️ ${isSelf ? 'You don\'t' : `${target} doesn't`} have a private voice saved.`);
  }
  userVoiceStore.removePrivate(target.id);
  logger.info('VOICE_COMMAND', `Private voice removed for user ${target.id}`);
  return replyPrivately(interaction, `🗑️ Deleted ${isSelf ? 'your' : `${target}'s`} private voice from the bot. It is still in ElevenLabs.`);
}
