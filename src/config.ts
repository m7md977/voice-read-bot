import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

// Available ElevenLabs voices and their characteristics
export interface ElevenLabsVoice {
  id: string;
  name: string;
  description: string;
  previewUrl?: string;
  category?: string;
  labels?: { [key: string]: string };
}

export const ELEVENLABS_VOICES: { [key: string]: ElevenLabsVoice } = {
  // English Voices
  'rachel': {
    id: '21m00Tcm4TlvDq8ikWAM',
    name: 'Rachel 🇺🇸',
    description: 'Calm and professional English voice',
    category: 'english'
  },
  'domi': {
    id: 'AZnzlk1XvdvUeBnXmlld',
    name: 'Domi 🇺🇸',
    description: 'Confident and energetic English voice',
    category: 'english'
  },
  'bella': {
    id: 'EXAVITQu4vr4xnSDxMaL',
    name: 'Bella 🇺🇸',
    description: 'Soft and gentle English voice',
    category: 'english'
  },
  'antoni': {
    id: 'ErXwobaYiN019PkySvjV',
    name: 'Antoni 🇺🇸',
    description: 'Warm and engaging male English voice',
    category: 'english'
  },
  'elli': {
    id: 'MF3mGyEYCl7XYWbV9V6O',
    name: 'Elli 🇺🇸',
    description: 'Approachable and friendly English voice',
    category: 'english'
  },
  'josh': {
    id: 'TxGEqnHWrfWFTfGW9XjX',
    name: 'Josh 🇺🇸',
    description: 'Deep and authoritative male English voice',
    category: 'english'
  },
  'arnold': {
    id: 'VR6AewLTigWG4xSOukaG',
    name: 'Arnold 🇺🇸',
    description: 'Powerful and commanding male English voice',
    category: 'english'
  },
  'sam': {
    id: 'yoZ06aMxZJJ28mfd3POQ',
    name: 'Sam 🇺🇸',
    description: 'Serious and thoughtful male English voice',
    category: 'english'
  },
  'glinda': {
    id: 'z9fAnlkpzviPz146aGWa',
    name: 'Glinda 🇺🇸',
    description: 'Witchy and dramatic female English voice',
    category: 'english'
  },
  'lily': {
    id: 'pFZP5JQG7iQjIQuC4Bku',
    name: 'Lily 🇬🇧',
    description: 'British accent, warm and expressive',
    category: 'english'
  },
  'george': {
    id: 'JBFqnCBsd6RMkjVDRZzb',
    name: 'George 🇬🇧',
    description: 'British male, warm and conversational',
    category: 'english'
  },
  'callum': {
    id: 'N2lVS1w4EtoT3dr4eOWO',
    name: 'Callum 🇬🇧',
    description: 'British male, hoarse and intense',
    category: 'english'
  },
  'charlotte': {
    id: 'XB0fDUnXU5powFXDhCwa',
    name: 'Charlotte 🇬🇧',
    description: 'British female, seductive and confident',
    category: 'english'
  },
  
  // Arabic Voices - Modern Standard Arabic (MSA)
  'salma': {
    id: 'a1KZUXKFVFDOb33I1uqr',
    name: 'Salma 🇸🇦 عربي',
    description: 'Modern Standard Arabic female voice - Clear and professional',

    category: 'arabic'
  },
  'mohammad': {
    id: 'tlETan7Okc4pzjD0z62P',
    name: 'Mohammad 🇸🇦 عربي',
    description: 'Modern Standard Arabic male voice - Deep and authoritative',

    category: 'arabic'
  },
  
  // Gulf Arabic
  'adeeb': {
    id: 's83SAGdFTflAwJcAV81K',
    name: 'Adeeb 🇦🇪 خليجي',
    description: 'Gulf Arabic male voice - Warm and engaging',
    category: 'arabic'
  }
};

// Text-to-speech models offered in /settings
export interface ElevenLabsModel {
  id: string;
  name: string;
  description: string;
  defaultSettings: {
    stability: number;
    similarity_boost: number;
  };
}

export const DEFAULT_MODEL_ID = 'eleven_v4_turbo';

export const ELEVENLABS_MODELS: { [key: string]: ElevenLabsModel } = {
  'eleven_v4_turbo': {
    id: 'eleven_v4_turbo',
    name: 'v4 Turbo',
    description: 'recommended: natural and fast',
    defaultSettings: { stability: 0.5, similarity_boost: 0.75 }
  },
  'eleven_v4': {
    id: 'eleven_v4',
    name: 'v4',
    description: 'best quality, costs about double',
    defaultSettings: { stability: 0.5, similarity_boost: 0.75 }
  },
  'eleven_flash_v2_5': {
    id: 'eleven_flash_v2_5',
    name: 'Flash v2.5',
    description: 'older and simpler, quickest to start',
    defaultSettings: { stability: 0.5, similarity_boost: 0.7 }
  }
  // NOTE: only text-to-speech model_ids belong here. STS / TTV / Scribe / Music
  // models fail on the text-to-speech endpoint and must not be listed.
};

/** Falls back to the default for unset, retired or unknown model IDs (e.g. eleven_turbo_v2_5) */
export function resolveModel(modelId?: string): ElevenLabsModel {
  return (modelId && ELEVENLABS_MODELS[modelId]) || ELEVENLABS_MODELS[DEFAULT_MODEL_ID];
}

export function findVoiceById(voiceId: string): ElevenLabsVoice | undefined {
  return Object.values(ELEVENLABS_VOICES).find(voice => voice.id === voiceId);
}

export function isKnownVoiceId(voiceId: string): boolean {
  return Object.values(ELEVENLABS_VOICES).some(voice => voice.id === voiceId);
}

export const ELEVENLABS_VOICE_CHOICES = Object.values(ELEVENLABS_VOICES).map(voice => ({
  name: `${voice.name} - ${voice.description}`.slice(0, 100),
  value: voice.id
}));

export const FALLBACK_VOICE_ID = ELEVENLABS_VOICES.rachel.id;

interface Config {
  botToken: string;
  clientId: string;
  globalCommands: boolean;
  // TTS Configuration
  ttsProvider?: 'elevenlabs' | 'none';
  elevenLabsApiKey?: string;
  elevenLabsVoiceId?: string;
  elevenLabsTtsModelId?: string;
  // Voice Read Bypass
  bypassRoleId?: string;
  // Dev Server
  devServerId?: string;
  // Logging Channels
  botCategoryId?: string;
  logsChannelId?: string;
  joinLeftChannelId?: string;
}

const config: Config = {
  botToken: process.env.BOT_TOKEN || '',
  clientId: process.env.CLIENT_ID || '',
  globalCommands: process.env.GLOBAL_COMMANDS?.toLowerCase() === 'true',
  // TTS
  ttsProvider: (process.env.TTS_PROVIDER as Config['ttsProvider']) || 'elevenlabs',
  elevenLabsApiKey: process.env.ELEVENLABS_API_KEY,
  elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID,
  elevenLabsTtsModelId: process.env.ELEVENLABS_TTS_MODEL_ID,
  // Voice Read Bypass
  bypassRoleId: process.env.BYPASSROLEID,
  // Dev Server
  devServerId: process.env.DEV_SERVER_ID,
  // Logging Channels
  botCategoryId: process.env.BOT_CATEGORY,
  logsChannelId: process.env.LOGS_CHANNEL,
  joinLeftChannelId: process.env.JOIN_LEFT_CHANNEL,
};

// Validate required configuration
if (!config.botToken) {
  throw new Error('Missing required environment variable: BOT_TOKEN');
}
if (!config.clientId) {
  throw new Error('Missing required environment variable: CLIENT_ID');
}

export default config;
