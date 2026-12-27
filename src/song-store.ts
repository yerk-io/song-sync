// Shared songs and every version of them, in one SQLite file.
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface SharedSong {
  readonly id: string;
  readonly name: string;
  readonly owner: string;
  /** The number of the newest version, 0 before the first one is uploaded. */
  readonly latest: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS songs (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS friends (
    song_id TEXT NOT NULL, person TEXT NOT NULL, PRIMARY KEY (song_id, person)) STRICT;
  CREATE TABLE IF NOT EXISTS versions (
    song_id TEXT NOT NULL, number INTEGER NOT NULL, bytes BLOB NOT NULL,
    PRIMARY KEY (song_id, number)) STRICT;
`;

export class SongStore {
  readonly #db: DatabaseSync;

  constructor(file: string) {
    this.#db = new DatabaseSync(file);
    this.#db.exec(SCHEMA);
  }

  share(name: string, owner: string, friend: string): string {
    const id = randomUUID();
    this.#db.prepare('INSERT INTO songs VALUES (?, ?, ?)').run(id, name, owner);
    this.#db.prepare('INSERT INTO friends VALUES (?, ?)').run(id, friend);
    return id;
  }

  /** Whether the song is this person's, or shared with them. Either way they can read and change it. */
  canOpen(person: string, id: string): boolean {
    return this.songsOf(person).some((song) => song.id === id);
  }

  /**
   * Keeps `bytes` as the song's newest version and answers its number. Answers undefined if version
   * `base`, which the change was built on, is no longer the newest: it would undo the newer one.
   */
  addVersion(id: string, base: number, bytes: Uint8Array): number | undefined {
    const { latest } = this.#db
      .prepare('SELECT coalesce(max(number), 0) AS latest FROM versions WHERE song_id = ?')
      .get(id) as { latest: number };
    if (base !== latest) {
      return undefined;
    }
    this.#db.prepare('INSERT INTO versions VALUES (?, ?, ?)').run(id, latest + 1, bytes);
    return latest + 1;
  }

  /** The person's own songs and those shared with them. */
  songsOf(person: string): SharedSong[] {
    const rows = this.#db
      .prepare(
        `SELECT id, name, owner,
           (SELECT coalesce(max(number), 0) FROM versions WHERE song_id = id) AS latest
         FROM songs
         WHERE owner = ? OR id IN (SELECT song_id FROM friends WHERE person = ?)`,
      )
      .all(person, person);
    return rows.map((row) => ({ ...row }) as unknown as SharedSong);
  }

  version(id: string, number: number): Uint8Array | undefined {
    return this.#db
      .prepare('SELECT bytes FROM versions WHERE song_id = ? AND number = ?')
      .get(id, number)?.['bytes'] as Uint8Array | undefined;
  }

  close(): void {
    this.#db.close();
  }
}
