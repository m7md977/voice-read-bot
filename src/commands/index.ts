import { Command } from '../types/Command';
import * as read from './read';
import * as stop from './stop';
import * as skip from './skip';
import * as voice from './voice';
import * as settings from './settings';
import * as help from './help';
import * as servers from './servers';

/** Available in every server */
export const publicCommands: Command[] = [read, stop, skip, voice, settings, help];

/** Only registered in the dev server */
export const devCommands: Command[] = [servers];

export const commands = new Map<string, Command>(
  [...publicCommands, ...devCommands].map(command => [command.data.name, command])
);
