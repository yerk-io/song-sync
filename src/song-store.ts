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

  ownerOf(id: string): string | undefined {
    return this.#db.prepare('SELECT owner FROM songs WHERE id = ?').get(id)?.['owner'] as
      | string
      | undefined;
  }

  /** Keeps `bytes` as the song's newest version and answers its number. */
  addVersion(id: string, bytes: Uint8Array): number {
    const { latest } = this.#db
      .prepare('SELECT coalesce(max(number), 0) AS latest FROM versions WHERE song_id = ?')
      .get(id) as { latest: number };
    this.#db.prepare('INSERT INTO versions VALUES (?, ?, ?)').run(id, latest + 1, bytes);
    return latest + 1;
  }

  sharedWith(person: string): SharedSong[] {
    const rows = this.#db
      .prepare(
        `SELECT id, name, owner,
           (SELECT coalesce(max(number), 0) FROM versions WHERE song_id = id) AS latest
         FROM songs JOIN friends ON song_id = id WHERE person = ?`,
      )
      .all(person);
    return rows.map((row) => ({ ...row }) as unknown as SharedSong);
  }

  /** The version's bytes, only for a friend the song is shared with. */
  versionFor(person: string, id: string, number: number): Uint8Array | undefined {
    return this.#db
      .prepare(
        `SELECT bytes FROM versions JOIN friends USING (song_id)
         WHERE song_id = ? AND number = ? AND person = ?`,
      )
      .get(id, number, person)?.['bytes'] as Uint8Array | undefined;
  }

  close(): void {
    this.#db.close();
  }
}
