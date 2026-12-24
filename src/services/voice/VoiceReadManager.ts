import {
  AudioPlayer,
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  joinVoiceChannel,
  NoSubscriberBehavior,
  VoiceConnection,
  VoiceConnectionStatus,
  StreamType,
  entersState,
} from '@discordjs/voice';
import { Guild, GuildTextBasedChannel, VoiceBasedChannel, GuildMember } from 'discord.js';
import config from '../../config';
import { logger } from '../logging';
import { EmojiProcessor } from './EmojiProcessor';
import { userVoiceStore } from '../storage/UserVoiceStore';
import { guildSettingsStore } from '../storage/GuildSettingsStore';
import { requestSpeech, SpeechResult } from './elevenlabs';
import { applySpeed } from './speed';
import { buildPanel } from './panel';

type QueueItem = {
  text: string;
  userTag?: string;
  userId?: string;
  /** Discord message ID this queue item came from (for edit/delete tracking) */
  messageId?: string;
};

type VoiceReadOptions = {
  maxLength: number;
  filterLinks: boolean;
  pauseOnVoiceActivity: boolean;
  processEmojis: boolean;
  emojiMode: 'replace' | 'explain' | 'both';
  bypassRole?: string;
};

export class VoiceReadSession {
  public readonly guild: Guild;
  public readonly voiceChannel: VoiceBasedChannel;
  public readonly sourceTextChannel: GuildTextBasedChannel;
  public readonly options: VoiceReadOptions;
  private connection: VoiceConnection | null = null;
  private player: AudioPlayer | null = null;
  private queue: QueueItem[] = [];
  private isPlaying = false;
  private isPaused = false;
  private destroyed = false;
  private voiceActivityPaused = false;
  private emptyChannelTimer: NodeJS.Timeout | null = null;
  private voiceActivityTimer: NodeJS.Timeout | null = null;
  private speakingUsers = new Map<string, number>(); // userId -> timestamp when started speaking
  private lastSpokenUserTag: string | null = null;
  /** Discord message ID of the item currently being (or about to be) spoken, for edit/delete tracking */
  private currentMessageId: string | null = null;
  /** Discord message ID of the control panel (current message + buttons) */
  private panelMessageId: string | null = null;
  /** What the panel shows as being read right now */
  private currentText: string | null = null;
  /** Tell the channel about a text-to-speech problem once, not for every message */
  private failureNotified = false;
  private readonly EMPTY_CHANNEL_TIMEOUT = 30000; // 30 seconds
  private readonly VOICE_ACTIVITY_PAUSE = 2500; // 2.5 seconds after speaking stops (more natural)
  private readonly MIN_SPEAKING_DURATION = 700; // Ignore brief sounds under 0.7s
  private readonly MAX_QUEUE_SIZE = 25; // Maximum messages in queue to prevent memory issues
  private connectionRetryCount = 0;
  private readonly MAX_CONNECTION_RETRIES = 3;
  private readonly CONNECTION_RETRY_DELAY = 5000; // 5 seconds

  constructor(guild: Guild, voiceChannel: VoiceBasedChannel, sourceTextChannel: GuildTextBasedChannel, options: VoiceReadOptions) {
    this.guild = guild;
    this.voiceChannel = voiceChannel;
    this.sourceTextChannel = sourceTextChannel;
    this.options = options;
  }

  public async start(): Promise<void> {
    if (this.destroyed) return;

    // Create the audio player up front so it can be (re)subscribed to every
    // connection we establish — including any recreated after a reconnect.
    if (!this.player) {
      this.player = createAudioPlayer({
        behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
      });
      this.player.on(AudioPlayerStatus.Idle, () => {
        this.isPlaying = false;
        this.currentMessageId = null;
        void this.playNext();
      });
      this.player.on(AudioPlayerStatus.Playing, () => {
        // Paused while this message was still being prepared: hold it until resume
        if (this.isPaused) this.player?.pause();
      });
      this.player.on('error', (err) => {
        logger.error('VOICE_READ', 'Audio player error', err);
        this.isPlaying = false;
        this.currentMessageId = null;
        void this.playNext();
      });
    }

    // Fail straight away on the first connect so the user hears about it;
    // retries are for connections lost later on.
    await this.establishVoiceConnection(false);

    // Start monitoring for empty channel
    this.startEmptyChannelMonitoring();

    // Set up voice activity detection if enabled
    if (this.options.pauseOnVoiceActivity) {
      this.setupVoiceActivityDetection();
    }
  }

  private async establishVoiceConnection(retry = true): Promise<void> {
    if (this.destroyed) return;
    
    try {
      if (!this.connection) {
        this.connection = joinVoiceChannel({
          channelId: this.voiceChannel.id,
          guildId: this.guild.id,
          adapterCreator: this.guild.voiceAdapterCreator,
          selfDeaf: false,
        });
        
        this.setupConnectionEventHandlers();
      }
      
      // Wait for connection to be ready with timeout
      await entersState(this.connection, VoiceConnectionStatus.Ready, 10_000);
      logger.info('VOICE_READ', `Successfully connected to voice channel: ${this.voiceChannel.name}`);

      // (Re)subscribe the player to the (possibly newly created) connection so
      // audio keeps flowing after a reconnect, not just on the first connect.
      if (this.player && this.connection) {
        this.connection.subscribe(this.player);
      }

      // Reset retry count on successful connection
      this.connectionRetryCount = 0;

    } catch (error) {
      logger.error('VOICE_READ', 'Failed to establish voice connection', error);
      
      // Clean up failed connection
      try { this.connection?.destroy(); } catch { /* noop */ }
      this.connection = null;
      
      // Retry if we haven't exceeded max retries
      if (retry && this.connectionRetryCount < this.MAX_CONNECTION_RETRIES && !this.destroyed) {
        this.connectionRetryCount++;
        logger.info('VOICE_READ', `Retrying connection (${this.connectionRetryCount}/${this.MAX_CONNECTION_RETRIES}) in ${this.CONNECTION_RETRY_DELAY}ms`);
        
        setTimeout(() => {
          if (!this.destroyed) {
            // Attach a catch: this retry runs detached, so if it exhausts all
            // attempts and throws, the rejection would otherwise be unhandled
            // and could crash the process.
            void this.establishVoiceConnection().catch(retryError => {
              logger.error('VOICE_READ', 'Voice connection retries exhausted', retryError);
              this.notify('❌ I lost the voice channel and could not get back in. Use `/read` to start again.');
              voiceReadManager.endSession(this);
            });
          }
        }, this.CONNECTION_RETRY_DELAY);

        return;
      }
      
      // Max retries exceeded or destroyed
      throw new Error(`Failed to connect to voice channel: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private setupConnectionEventHandlers(): void {
    if (!this.connection) return;
    
    // Handle connection lifecycle with recovery
    this.connection.on(VoiceConnectionStatus.Disconnected, async () => {
      if (this.destroyed) return;
      
      logger.warn('VOICE_READ', 'Voice connection disconnected, attempting recovery...');
      
      try {
        // Try to reconnect
        await Promise.race([
          entersState(this.connection!, VoiceConnectionStatus.Signalling, 5_000),
          entersState(this.connection!, VoiceConnectionStatus.Connecting, 5_000),
        ]);
        // Reconnection successful
        logger.info('VOICE_READ', 'Voice connection recovered successfully');
      } catch {
        // Reconnection failed, clean up and retry
        logger.warn('VOICE_READ', 'Voice connection recovery failed, cleaning up...');
        try { this.connection?.destroy(); } catch { /* noop */ }
        this.connection = null;
        
        // Attempt to re-establish connection
        if (!this.destroyed) {
          setTimeout(() => {
            if (!this.destroyed) {
              void this.establishVoiceConnection().catch(error => {
                logger.error('VOICE_READ', 'Failed to re-establish connection after disconnect', error);
                this.notify('❌ I lost the voice channel and could not get back in. Use `/read` to start again.');
                voiceReadManager.endSession(this);
              });
            }
          }, this.CONNECTION_RETRY_DELAY);
        }
      }
    });

    this.connection.on(VoiceConnectionStatus.Destroyed, () => {
      logger.info('VOICE_READ', 'Voice connection destroyed');
      if (!this.destroyed) {
        this.connection = null;
      }
    });
  }

  public async enqueue(text: string, userTag?: string, userId?: string, messageId?: string): Promise<void> {
    if (this.destroyed || this.isPaused) return;
    
    // Filter text based on options
    const filteredText = this.filterText(text);
    if (!filteredText) return; // Skip if filtered out
    
    // Enforce queue size limit to prevent memory issues in busy channels
    if (this.queue.length >= this.MAX_QUEUE_SIZE) {
      logger.warn('VOICE_READ', `Queue is full (${this.queue.length}/${this.MAX_QUEUE_SIZE}), dropping oldest message`);
      this.queue.shift(); // Remove oldest message
    }
    
    this.queue.push({ text: filteredText, userTag, userId, messageId });
    logger.debug('VOICE_READ', `Message queued. Queue size: ${this.queue.length}`);
    
    if (!this.isPlaying) {
      await this.playNext();
    }
  }

  private filterText(text: string): string | null {
    // Skip empty or whitespace-only messages
    const trimmed = text.trim();
    if (!trimmed) return null;
    
    let processedText = trimmed;
    
    // Remove URLs and links if enabled (instead of skipping entire message)
    if (this.options.filterLinks) {
      // Remove Discord invite links
      processedText = processedText.replace(/discord\.gg\/[^\s]+/gi, '');
      processedText = processedText.replace(/discord\.com\/invite\/[^\s]+/gi, '');
      
      // Remove HTTP/HTTPS URLs
      processedText = processedText.replace(/https?:\/\/[^\s]+/gi, '');
      
      // Remove www. links
      processedText = processedText.replace(/www\.[^\s]+/gi, '');
      
      // Remove common domain patterns
      processedText = processedText.replace(/[^\s]+\.(com|net|org|io|co|me|ly|gg|tv|xyz|app|dev|cc|gg|bot|de|uk|ca|edu|gov)[^\s]*/gi, '');
      
      // Clean up extra whitespace left by removals
      processedText = processedText.replace(/\s+/g, ' ').trim();
    }
    
    // Remove user and role mentions (read as text instead)
    processedText = processedText.replace(/<@!?(\d+)>/g, 'someone');
    processedText = processedText.replace(/<@&(\d+)>/g, 'a role');
    
    // Remove channel mentions
    processedText = processedText.replace(/<#(\d+)>/g, 'a channel');
    
    // Remove custom emojis (but keep regular emojis for processing)
    processedText = processedText.replace(/<a?:\w+:\d+>/g, '');
    
    // Clean up again after all replacements
    processedText = processedText.replace(/\s+/g, ' ').trim();
    
    // Skip if message is now empty after filtering
    if (!processedText) {
      logger.info('VOICE_READ', 'Message empty after filtering links/mentions');
      return null;
    }
    
    // Process emojis if enabled
    if (this.options.processEmojis && EmojiProcessor.containsEmojis(processedText)) {
      // Collapse repeated emojis first (😂😂😂 -> 😂) so each unique emoji is read once
      processedText = EmojiProcessor.dedupeEmojis(processedText);

      const emojiCount = EmojiProcessor.countEmojis(processedText);
      logger.info('VOICE_READ', `Processing ${emojiCount} emoji(s) in message`);
      
      processedText = EmojiProcessor.processEmojis(processedText, {
        mode: this.options.emojiMode,
        addPauses: true
      });
    }
    
    // Check message length after emoji processing
    if (processedText.length > this.options.maxLength) {
      logger.info('VOICE_READ', `Skipping long message after processing (${processedText.length} > ${this.options.maxLength} chars)`);
      return null;
    }
    
    // Filter out messages that are mostly special characters or numbers
    // But be more lenient if emojis were processed (since they add readable text)
    const alphaCount = (processedText.match(/[a-zA-Z\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length;
    const hasEmojis = EmojiProcessor.containsEmojis(trimmed);
    const threshold = hasEmojis ? 0.1 : 0.2; // More lenient for emoji messages
    
    if (alphaCount < processedText.length * threshold && processedText.length > 10) {
      logger.info('VOICE_READ', 'Skipping message with too few letters');
      return null;
    }
    
    // Skip messages that are just markdown formatting, code blocks, etc.
    if (/^[\`\*\_\~\|\>\#\-\=\+\[\]\(\)\{\}]+$/.test(processedText)) {
      logger.info('VOICE_READ', 'Skipping message with only formatting characters');
      return null;
    }
    
    // Remove markdown formatting for better TTS
    processedText = processedText.replace(/\*\*(.+?)\*\*/g, '$1'); // Bold
    processedText = processedText.replace(/\*(.+?)\*/g, '$1'); // Italic
    processedText = processedText.replace(/\_\_(.+?)\_\_/g, '$1'); // Underline
    processedText = processedText.replace(/\_(.+?)\_/g, '$1'); // Italic underscore
    processedText = processedText.replace(/\~\~(.+?)\~\~/g, '$1'); // Strikethrough
    processedText = processedText.replace(/\|\|(.+?)\|\|/g, '$1'); // Spoiler
    processedText = processedText.replace(/\`\`\`(.+?)\`\`\`/gs, 'code block'); // Code blocks
    processedText = processedText.replace(/\`(.+?)\`/g, '$1'); // Inline code
    
    // Final cleanup
    processedText = processedText.replace(/\s+/g, ' ').trim();
    
    return processedText;
  }

  public pause(): void {
    this.isPaused = true;
    if (this.player && this.isPlaying) {
      this.player.pause();
    }
  }

  public resume(): void {
    this.isPaused = false;
    if (this.player) {
      this.player.unpause();
      // Resume processing queue if not currently playing
      if (!this.isPlaying && this.queue.length > 0) {
        void this.playNext();
      }
    }
  }

  private async synthesize(text: string, userId?: string): Promise<SpeechResult> {
    const settings = guildSettingsStore.get(this.guild.id);
    const personalVoiceId = userId ? userVoiceStore.resolve(this.guild.id, userId) : undefined;

    if (personalVoiceId) {
      const result = await requestSpeech(text, personalVoiceId, settings.model);
      // A bad key, rate limit or network problem would fail with any voice
      if (result.ok || [0, 401, 429].includes(result.status)) return result;
      logger.warn('VOICE_READ', `Personal voice of user ${userId} failed, using the server voice instead`);
    }
    return requestSpeech(text, settings.voiceId, settings.model);
  }

  private notifySpeechFailure(code: string): void {
    if (this.failureNotified) return;
    this.failureNotified = true;
    this.notify(code === 'quota_exceeded'
      ? '⚠️ The ElevenLabs credits have run out, so I can\'t read messages right now.'
      : '⚠️ ElevenLabs could not read that message. I\'ll keep trying with the next ones.');
  }

  /** Best-effort message to the text channel */
  private notify(content: string): void {
    this.sourceTextChannel.send(content).catch(() => { /* no permission to post */ });
  }

  private async playNext(): Promise<void> {
    if (this.destroyed || !this.player || this.isPaused) return;
    
    // Check for voice activity if enabled - WAIT until no one is talking
    if (this.options.pauseOnVoiceActivity && this.isVoiceActivityDetected()) {
      logger.info('VOICE_READ', 'Waiting for voice activity to stop before reading...');
      // Wait and try again
      setTimeout(() => void this.playNext(), 1000);
      return;
    }
    
    const next = this.queue.shift();
    if (!next) {
      if (this.currentText !== null) {
        this.currentText = null;
        void this.refreshPanel();
      }
      return;
    }
    this.isPlaying = true;
    this.currentMessageId = next.messageId ?? null;

    const shouldAnnounceName = Boolean(next.userTag) && next.userTag !== this.lastSpokenUserTag;
    const textToSpeak = shouldAnnounceName ? `${next.userTag}: ${next.text}` : next.text;
    this.lastSpokenUserTag = next.userTag ?? null;
    const speech = await this.synthesize(textToSpeak, next.userId);
    if (this.destroyed) {
      if (speech.ok) speech.audio.destroy();
      return;
    }
    if (!speech.ok) {
      this.notifySpeechFailure(speech.code);
      this.isPlaying = false;
      return void this.playNext();
    }
    this.failureNotified = false;
    // If the message was deleted or skipped while we were synthesizing, discard it
    if (next.messageId && this.currentMessageId !== next.messageId) {
      logger.info('VOICE_READ', 'Message was removed while synthesizing - skipping playback');
      speech.audio.destroy();
      this.isPlaying = false;
      return void this.playNext();
    }

    try {
      const { speed, volume } = guildSettingsStore.get(this.guild.id);
      const resource = speed === 1
        ? createAudioResource(speech.audio, { inputType: StreamType.Arbitrary, inlineVolume: true })
        : createAudioResource(applySpeed(speech.audio, speed), { inputType: StreamType.Raw, inlineVolume: true });
      resource.volume?.setVolume(volume / 100);
      this.player.play(resource);
      this.currentText = textToSpeak;
      void this.refreshPanel();
    } catch (err) {
      logger.error('VOICE_READ', 'Failed to create/play resource', err);
      this.isPlaying = false;
      return void this.playNext();
    }
  }

  private setupVoiceActivityDetection(): void {
    if (!this.connection) return;
    
    try {
      // Set up voice receiver to detect when users start/stop speaking
      const receiver = this.connection.receiver;
      
      // Listen for speaking start events
      receiver.speaking.on('start', (userId) => {
        const member = this.guild.members.cache.get(userId);
        if (member && !member.user.bot) {
          // Check if user has bypass role
          const hasBypassRole = this.checkBypassRole(member);
          if (hasBypassRole) {
            logger.info('VOICE_READ', `${member.displayName} started speaking but has bypass role - continuing reading`);
            return; // Don't pause for users with bypass role
          }
          
          // Track when user started speaking
          const startTime = Date.now();
          this.speakingUsers.set(userId, startTime);
          
          // Wait a bit to see if it's actual speaking or just a brief sound
          setTimeout(() => {
            // Check if user is still speaking after MIN_SPEAKING_DURATION
            const userStartTime = this.speakingUsers.get(userId);
            if (userStartTime === startTime && this.speakingUsers.has(userId)) {
              // User has been speaking for MIN_SPEAKING_DURATION, pause reading
              logger.info('VOICE_READ', `${member.displayName} is speaking (sustained) - pausing reading`);
              this.voiceActivityPaused = true;
              
              // Pause current playback if playing
              if (this.player && this.isPlaying) {
                this.player.pause();
              }
            }
          }, this.MIN_SPEAKING_DURATION);
        }
      });
      
      // Listen for speaking stop events
      receiver.speaking.on('end', (userId) => {
        const member = this.guild.members.cache.get(userId);
        if (member && !member.user.bot) {
          // Check if user has bypass role - only process if they don't have it
          const hasBypassRole = this.checkBypassRole(member);
          if (hasBypassRole) {
            return; // Don't track users with bypass role
          }
          
          const startTime = this.speakingUsers.get(userId);
          if (startTime) {
            const duration = Date.now() - startTime;
            logger.info('VOICE_READ', `${member.displayName} stopped speaking (duration: ${duration}ms)`);
          }
          
          this.speakingUsers.delete(userId);
          
          // If no one else is speaking, resume after a delay
          if (this.speakingUsers.size === 0) {
            // Clear any existing timer
            if (this.voiceActivityTimer) {
              clearTimeout(this.voiceActivityTimer);
            }
            
            // Wait for natural pause in conversation before resuming
            this.voiceActivityTimer = setTimeout(() => {
              logger.info('VOICE_READ', 'All voice activity stopped - resuming reading');
              this.voiceActivityPaused = false;
              
              // Resume playback if it was paused
              if (this.player && this.isPlaying) {
                this.player.unpause();
              }
              
              // Try to play next item in queue
              if (!this.isPlaying && this.queue.length > 0) {
                void this.playNext();
              }
            }, this.VOICE_ACTIVITY_PAUSE);
          }
        }
      });
      
      logger.info('VOICE_READ', 'Voice activity detection enabled');
    } catch (error) {
      logger.warn('VOICE_READ', 'Failed to set up voice activity detection', error);
    }
  }

  private isVoiceActivityDetected(): boolean {
    return this.voiceActivityPaused && this.speakingUsers.size > 0;
  }

  private checkBypassRole(member: GuildMember): boolean {
    if (!this.options.bypassRole) return false;
    
    // Check if the member has the bypass role by ID
    return member.roles.cache.has(this.options.bypassRole);
  }

  public stop(): void {
    this.destroyed = true;
    this.deletePanel();
    this.clearEmptyChannelTimer();
    this.clearVoiceActivityTimer();
    this.speakingUsers.clear();
    this.voiceActivityPaused = false;
    this.lastSpokenUserTag = null;
    this.currentMessageId = null;
    try { this.player?.stop(true); } catch { /* noop */ }
    try { this.connection?.destroy(); } catch { /* noop */ }
    this.player = null;
    this.connection = null;
    this.queue = [];
  }

  public skipCurrent(): boolean {
    if (!this.player || !this.isPlaying) return false;
    
    // Stopping playback triggers playNext. If the audio is still being prepared
    // there is nothing to stop yet, so clearing the ID makes playNext discard it.
    this.currentMessageId = null;
    try {
      this.player.stop();
      logger.info('VOICE_READ', 'Skipped current message');
      return true;
    } catch (error) {
      logger.error('VOICE_READ', 'Failed to skip current message', error);
      return false;
    }
  }

  /**
   * Remove all queued items (and any currently-playing message) that came from
   * the given Discord message. Used when the source message is deleted.
   */
  public removeById(messageId: string): boolean {
    const before = this.queue.length;
    this.queue = this.queue.filter(item => item.messageId !== messageId);
    const removed = this.queue.length !== before;

    if (this.currentMessageId === messageId) {
      // The message currently being read was deleted — stop it so playNext fires
      this.currentMessageId = null;
      try {
        this.player?.stop();
      } catch { /* noop */ }
      logger.info('VOICE_READ', 'Stopped playback of a deleted message');
      return true;
    }

    if (removed) {
      logger.info('VOICE_READ', 'Removed deleted message from queue');
    }
    return removed;
  }

  /**
   * Re-filter and replace the queued text for a message that was edited.
   * Returns true if a queued item was updated or removed.
   * Messages currently playing (or being synthesized) are left alone.
   */
  public updateById(messageId: string, newContent: string): boolean {
    if (this.currentMessageId === messageId) {
      logger.debug('VOICE_READ', 'Edited message is playing/being synthesized - keeping current audio');
      return false;
    }

    const index = this.queue.findIndex(item => item.messageId === messageId);
    if (index === -1) return false;

    const filtered = this.filterText(newContent);
    if (!filtered) {
      this.queue.splice(index, 1);
      logger.info('VOICE_READ', 'Removed edited message from queue (no readable content)');
      return true;
    }

    this.queue[index].text = filtered;
    logger.info('VOICE_READ', 'Updated queued message after edit');
    return true;
  }

  public renderPanel() {
    return buildPanel({
      voiceChannelId: this.voiceChannel.id,
      currentText: this.currentText,
      queueSize: this.queue.length,
      isPaused: this.isPaused
    });
  }

  /** Post the control panel at the bottom of the channel, replacing any earlier one */
  public async postPanel(): Promise<void> {
    this.deletePanel();
    const message = await this.sourceTextChannel.send(this.renderPanel());
    if (this.destroyed) {
      void message.delete().catch(() => { /* already gone */ });
      return;
    }
    this.panelMessageId = message.id;
  }

  /** Fire-and-forget: playback never waits for the panel */
  private async refreshPanel(): Promise<void> {
    if (this.destroyed || !this.panelMessageId) return;
    try {
      await this.sourceTextChannel.messages.edit(this.panelMessageId, this.renderPanel());
    } catch (error) {
      logger.debug('VOICE_READ', 'Could not update the control panel', error);
    }
  }

  private deletePanel(): void {
    const messageId = this.panelMessageId;
    this.panelMessageId = null;
    if (messageId) void this.sourceTextChannel.messages.delete(messageId).catch(() => { /* already gone */ });
  }

  public clearQueue(): number {
    const clearedCount = this.queue.length;
    this.queue = [];
    logger.info('VOICE_READ', `Cleared ${clearedCount} message(s) from queue`);
    return clearedCount;
  }

  private startEmptyChannelMonitoring(): void {
    // Check if channel is empty every 10 seconds
    const checkInterval = setInterval(() => {
      if (this.destroyed) {
        clearInterval(checkInterval);
        return;
      }
      
      try {
        // Get current members in voice channel (excluding bots)
        const humanMembers = this.voiceChannel.members.filter(member => !member.user.bot);
        
        if (humanMembers.size === 0) {
          // Channel is empty, start countdown if not already started
          if (!this.emptyChannelTimer) {
            logger.info('VOICE_READ', `Voice channel ${this.voiceChannel.name} is empty, starting ${this.EMPTY_CHANNEL_TIMEOUT/1000}s countdown`);
            this.emptyChannelTimer = setTimeout(() => {
              logger.info('VOICE_READ', `Auto-leaving empty voice channel: ${this.voiceChannel.name}`);
              this.notify('🔇 Everyone left the voice channel, so I left too.');
              voiceReadManager.endSession(this);
            }, this.EMPTY_CHANNEL_TIMEOUT);
          }
        } else {
          // Channel has users, cancel any pending disconnect
          this.clearEmptyChannelTimer();
        }
      } catch (error) {
        logger.warn('VOICE_READ', 'Error checking voice channel members', error);
      }
    }, 10000); // Check every 10 seconds
  }

  private clearEmptyChannelTimer(): void {
    if (this.emptyChannelTimer) {
      clearTimeout(this.emptyChannelTimer);
      this.emptyChannelTimer = null;
    }
  }

  private clearVoiceActivityTimer(): void {
    if (this.voiceActivityTimer) {
      clearTimeout(this.voiceActivityTimer);
      this.voiceActivityTimer = null;
    }
  }
}

/** Discord allows a bot in one voice channel per server, so there is one session per server. */
export class VoiceReadManager {
  private sessions = new Map<string, VoiceReadSession>(); // guildId -> session

  public async startSession(guild: Guild, voiceChannel: VoiceBasedChannel, sourceTextChannel: GuildTextBasedChannel): Promise<VoiceReadSession> {
    this.stopSession(guild.id);

    const session = new VoiceReadSession(guild, voiceChannel, sourceTextChannel, {
      maxLength: 3000,
      filterLinks: true,
      pauseOnVoiceActivity: false, // Never pause for voice activity
      processEmojis: true,
      emojiMode: 'replace', // 🔥 -> "fire"
      bypassRole: config.bypassRoleId
    });
    this.sessions.set(guild.id, session);

    try {
      await session.start();
      logger.info('VOICE_READ_MANAGER', `Started reading in ${voiceChannel.name}`);
      return session;
    } catch (error) {
      this.endSession(session);
      throw error;
    }
  }

  public getSession(guildId: string): VoiceReadSession | undefined {
    return this.sessions.get(guildId);
  }

  public findSessionByTextChannel(guildId: string, textChannelId: string): VoiceReadSession | undefined {
    const session = this.sessions.get(guildId);
    return session?.sourceTextChannel.id === textChannelId ? session : undefined;
  }

  /** Stop this exact session, leaving any newer one in the same server alone */
  public endSession(session: VoiceReadSession): void {
    session.stop();
    if (this.sessions.get(session.guild.id) === session) this.sessions.delete(session.guild.id);
  }

  public stopSession(guildId: string): boolean {
    const session = this.sessions.get(guildId);
    if (!session) return false;
    this.endSession(session);
    return true;
  }
}

export const voiceReadManager = new VoiceReadManager();
