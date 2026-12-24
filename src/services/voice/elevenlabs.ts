import { Readable } from 'stream';
import type { ReadableStream } from 'stream/web';
import config, { ElevenLabsModel } from '../../config';
import { logger } from '../logging';

const RESPONSE_TIMEOUT_MS = 15_000;

export type SpeechResult =
  | { ok: true; audio: Readable }
  | { ok: false; status: number; code: string };

/** ElevenLabs voice IDs are plain alphanumerics; anything else must not reach the URL */
export function isVoiceIdFormat(value: string): boolean {
  return /^[A-Za-z0-9]{10,64}$/.test(value);
}

export async function requestSpeech(text: string, voiceId: string, model: ElevenLabsModel): Promise<SpeechResult> {
  // Only the wait for a response is limited; the audio itself may stream for longer
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RESPONSE_TIMEOUT_MS);

  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream`, {
      method: 'POST',
      headers: {
        'xi-api-key': config.elevenLabsApiKey ?? '',
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg'
      },
      // Speed is applied during playback: the v4 models ignore the API's speed setting
      body: JSON.stringify({ text, model_id: model.id, voice_settings: model.defaultSettings }),
      signal: controller.signal
    });

    if (response.ok && response.body) {
      return { ok: true, audio: Readable.fromWeb(response.body as ReadableStream) };
    }

    const detail = (await response.json().catch(() => null) as any)?.detail;
    const code = String(detail?.code ?? detail?.status ?? 'unknown');
    // Log the code only: the full error text can contain a member's private voice ID
    logger.warn('ELEVENLABS', `Text-to-speech failed: HTTP ${response.status} ${code} (${model.id})`);
    return { ok: false, status: response.status, code };
  } catch (error) {
    logger.warn('ELEVENLABS', `Text-to-speech request failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    return { ok: false, status: 0, code: 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

/** Speak one short word to confirm the bot's account can use a voice. Null means it works. */
export async function checkVoice(voiceId: string, model: ElevenLabsModel): Promise<{ status: number; code: string } | null> {
  const result = await requestSpeech('Hi', voiceId, model);
  if (!result.ok) return result;
  result.audio.on('error', () => { /* cancelled on purpose */ });
  result.audio.destroy();
  return null;
}
