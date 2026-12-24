import config, { ElevenLabsModel, FALLBACK_VOICE_ID, resolveModel } from '../../config';
import { JsonFile } from './JsonFile';

export interface GuildSettings {
  voiceId?: string;
  modelId?: string;
  /** 1 = normal */
  speed?: number;
  /** Percent, 100 = normal */
  volume?: number;
}

export interface ResolvedSettings {
  voiceId: string;
  model: ElevenLabsModel;
  speed: number;
  volume: number;
}

/** What /settings saves for each server */
class GuildSettingsStore {
  private readonly file = new JsonFile<Record<string, GuildSettings>>(
    'guild-settings.json',
    raw => (raw && typeof raw === 'object' ? raw as Record<string, GuildSettings> : {})
  );

  public get(guildId: string): ResolvedSettings {
    const saved = this.file.data[guildId] ?? {};
    return {
      voiceId: saved.voiceId || config.elevenLabsVoiceId || FALLBACK_VOICE_ID,
      model: resolveModel(saved.modelId || config.elevenLabsTtsModelId),
      speed: saved.speed ?? 1,
      volume: saved.volume ?? 100
    };
  }

  public update(guildId: string, changes: GuildSettings): void {
    this.file.data[guildId] = { ...this.file.data[guildId], ...changes };
    this.file.save();
  }
}

export const guildSettingsStore = new GuildSettingsStore();
