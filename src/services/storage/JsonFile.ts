import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import path from 'path';
import { logger } from '../logging';

const DATA_DIR = path.join(process.cwd(), 'data');

/** A small JSON file in data/ that is loaded on first use and rewritten on save. */
export class JsonFile<T> {
  private readonly filePath: string;
  private cached: T | null = null;

  constructor(fileName: string, private readonly parse: (raw: unknown) => T) {
    this.filePath = path.join(DATA_DIR, fileName);
  }

  public get data(): T {
    if (this.cached === null) this.cached = this.load();
    return this.cached;
  }

  private load(): T {
    if (!existsSync(this.filePath)) return this.parse({});
    try {
      return this.parse(JSON.parse(readFileSync(this.filePath, 'utf8')));
    } catch (error) {
      // Keep the unreadable file: the next save would otherwise overwrite it
      logger.error('STORAGE', `Could not read ${this.filePath}, keeping a copy and starting empty`, error);
      try { renameSync(this.filePath, `${this.filePath}.corrupt`); } catch { /* noop */ }
      return this.parse({});
    }
  }

  public save(): void {
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      // Write then rename, so a crash mid-write can't leave a half-written file
      const temporaryPath = `${this.filePath}.tmp`;
      writeFileSync(temporaryPath, JSON.stringify(this.data, null, 2), { encoding: 'utf8', mode: 0o600 });
      renameSync(temporaryPath, this.filePath);
    } catch (error) {
      logger.error('STORAGE', `Failed to save ${this.filePath}`, error);
    }
  }
}
