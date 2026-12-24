import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { pipeline, Readable } from 'stream';

/** Change speaking speed without changing pitch. Returns 48 kHz stereo 16-bit PCM. */
export function applySpeed(source: Readable, speed: number): Readable {
  const ffmpeg = spawn(ffmpegPath ?? 'ffmpeg', [
    '-loglevel', 'quiet',
    '-i', 'pipe:0',
    '-filter:a', `atempo=${speed}`,
    '-f', 's16le', '-ar', '48000', '-ac', '2',
    'pipe:1'
  ], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });

  ffmpeg.on('error', error => ffmpeg.stdout.destroy(error));
  // Playback was skipped or finished: don't leave the process running
  ffmpeg.stdout.on('close', () => ffmpeg.kill());
  pipeline(source, ffmpeg.stdin, () => { /* a skip closes the pipe early, which is fine */ });
  return ffmpeg.stdout;
}
