import { JsonFile } from './JsonFile';

/** Stored in place of a voice ID when a member is using their own private voice */
export const PRIVATE_VOICE = 'private';

interface PrivateVoice {
  voiceId: string;
  /** Who added it: the member, or the admin who set it up for them */
  addedBy: string;
}

interface StoreData {
  /** guildId -> userId -> built-in voice ID, or PRIVATE_VOICE */
  assignments: Record<string, Record<string, string>>;
  /** userId -> their private voice. A voice ID belongs to one member only. */
  privateVoices: Record<string, PrivateVoice>;
}

function parse(raw: unknown): StoreData {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if ('assignments' in value || 'privateVoices' in value) {
    return {
      assignments: (value.assignments ?? {}) as StoreData['assignments'],
      privateVoices: (value.privateVoices ?? {}) as StoreData['privateVoices']
    };
  }
  // Files written before private voices existed hold only the assignments
  return { assignments: value as StoreData['assignments'], privateVoices: {} };
}

class UserVoiceStore {
  private readonly file = new JsonFile<StoreData>('user-voices.json', parse);

  /** The member's choice in this server: a built-in voice ID, PRIVATE_VOICE, or undefined */
  public getChoice(guildId: string, userId: string): string | undefined {
    return this.file.data.assignments[guildId]?.[userId];
  }

  /** The voice ID to speak this member's messages with, if they have chosen one */
  public resolve(guildId: string, userId: string): string | undefined {
    const choice = this.getChoice(guildId, userId);
    return choice === PRIVATE_VOICE ? this.getPrivate(userId)?.voiceId : choice;
  }

  public choose(guildId: string, userId: string, choice: string): void {
    const { assignments } = this.file.data;
    (assignments[guildId] ??= {})[userId] = choice;
    this.file.save();
  }

  public reset(guildId: string, userId: string): void {
    const guildAssignments = this.file.data.assignments[guildId];
    if (!guildAssignments || !(userId in guildAssignments)) return;
    delete guildAssignments[userId];
    if (Object.keys(guildAssignments).length === 0) delete this.file.data.assignments[guildId];
    this.file.save();
  }

  public getPrivate(userId: string): PrivateVoice | undefined {
    return this.file.data.privateVoices[userId];
  }

  public isOwnedByAnother(voiceId: string, userId: string): boolean {
    return Object.entries(this.file.data.privateVoices)
      .some(([ownerId, voice]) => voice.voiceId === voiceId && ownerId !== userId);
  }

  /** Save a private voice and use it in this server. False if the voice belongs to someone else. */
  public addPrivate(guildId: string, userId: string, voiceId: string, addedBy: string): boolean {
    if (this.isOwnedByAnother(voiceId, userId)) return false;
    this.file.data.privateVoices[userId] = { voiceId, addedBy };
    this.choose(guildId, userId, PRIVATE_VOICE);
    return true;
  }

  /** Forget a private voice everywhere; the member goes back to each server's voice */
  public removePrivate(userId: string): void {
    const { assignments, privateVoices } = this.file.data;
    delete privateVoices[userId];
    for (const [guildId, users] of Object.entries(assignments)) {
      if (users[userId] === PRIVATE_VOICE) delete users[userId];
      if (Object.keys(users).length === 0) delete assignments[guildId];
    }
    this.file.save();
  }
}

export const userVoiceStore = new UserVoiceStore();
