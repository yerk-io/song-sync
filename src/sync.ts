// Keeps the shared songs in one folder the same as on the server, both ways.
//
// Every look compares three things for each song: the file, the newest version on the server, and
// the version the two last had in common (the "copy"). Only the file changed: upload it. Only the
// server changed: write it. Both changed: keep both. Nothing depends on seeing a change happen, so
// time without internet, or with the app closed, is made up for at the next look.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, parse, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { SharedSong } from './song-store.ts';

/**
 * Also how long a file has to stay the same before it counts as saved, because a music app writes
 * a big file in parts.
 */
const LOOK_EVERY_MS = 1000;

export interface Arrival {
  readonly song: string;
  readonly version: number;
  /** The file it was written to. */
  readonly file: string;
  /** Where this person's own change is now, if they had changed the song at the same time. */
  readonly kept?: string;
}

export interface Sync {
  /** Sends the song as it is now. The first time it also shares it with `friend`. */
  readonly share: (song: string, friend: string) => Promise<void>;
  readonly stop: () => void;
}

/** What this computer and the server last had in common. */
interface Copy {
  /** The file's name in the folder. */
  readonly file: string;
  /** 0 before the first upload. */
  readonly version: number;
  readonly hash: string;
  /** The file's stamp when it held that version. While it is the same, there is no need to read the file. */
  readonly stamp: string;
}

const MISSING = 'missing';

const stampOf = (path: string): string => {
  const stats = statSync(path, { throwIfNoEntry: false });
  return stats === undefined ? MISSING : `${stats.ino} ${stats.size} ${stats.mtimeMs}`;
};

const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Names come from other people, so one like `../../notes` must not lead out of the folder. */
const isFileName = (name: string): boolean =>
  name === basename(name) && !['', '.', '..'].includes(name);

export function openSync(options: {
  url: string;
  person: string;
  folder: string;
  onArrival?: (arrival: Arrival) => void;
}): Sync {
  const { url, person, onArrival } = options;
  const folder = resolve(options.folder);
  const stopped = new AbortController();

  // Next to the folder, not in it: the folder holds only songs.
  const ownFolder = join(dirname(folder), `.${basename(folder)}.song-sync`);
  const copiesFile = join(ownFolder, 'copies.json');
  mkdirSync(ownFolder, { recursive: true });
  /** By the song's id. */
  const copies = new Map<string, Copy>(
    existsSync(copiesFile) ? Object.entries(JSON.parse(readFileSync(copiesFile, 'utf8'))) : [],
  );
  /** Each song's stamp at the look before this one. */
  const lastStamps = new Map<string, string>();

  const remember = (id: string, copy: Copy): void => {
    copies.set(id, copy);
    writeFileSync(`${copiesFile}.new`, JSON.stringify(Object.fromEntries(copies)), { flush: true });
    renameSync(`${copiesFile}.new`, copiesFile);
  };

  const isTracked = (file: string): boolean => [...copies.values()].some((copy) => copy.file === file);

  /** `name`, or `name (2)` and so on if there is a file of that name already. */
  const freeName = (name: string): string => {
    const { name: stem, ext } = parse(name);
    let free = name;
    for (let n = 2; isTracked(free) || existsSync(join(folder, free)); n += 1) {
      free = `${stem} (${n})${ext}`;
    }
    return free;
  };

  const ask = async (path: string, body?: string | Uint8Array<ArrayBuffer>): Promise<Response> => {
    const answer = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-Person': person },
      body,
      signal: stopped.signal,
    });
    if (!answer.ok && answer.status !== 409) {
      throw new Error(`${path} answered ${answer.status}`);
    }
    return answer;
  };

  const list = async (): Promise<SharedSong[]> => (await (await ask('/songs')).json()) as SharedSong[];

  const download = async ({ id, latest }: SharedSong): Promise<Uint8Array> =>
    new Uint8Array(await (await ask(`/songs/${id}/versions/${latest}`)).arrayBuffer());

  /**
   * Puts the newest version in `file` in one step, so nobody opens half a song. Does nothing if the
   * file no longer has `stamp`: it was saved a moment ago, and the next look deals with that.
   */
  const write = async (
    { id, name, latest }: SharedSong,
    bytes: Uint8Array,
    { file, stamp, keep }: { file: string; stamp: string; keep: boolean },
  ): Promise<void> => {
    const incoming = join(ownFolder, 'incoming');
    await writeFile(incoming, bytes, { flush: true });
    stopped.signal.throwIfAborted();
    // No `await` from here on, to leave the music app no time to save in between.
    const path = join(folder, file);
    if (stampOf(path) !== stamp) {
      return;
    }
    let kept: string | undefined;
    if (keep) {
      const { name: stem, ext } = parse(file);
      kept = join(folder, freeName(`${stem} (my change)${ext}`));
      renameSync(path, kept);
    }
    const copy = { file, version: latest, hash: hashOf(bytes), stamp: stampOf(incoming) };
    renameSync(incoming, path);
    remember(id, copy);
    onArrival?.({ song: name, version: latest, file: path, kept });
  };

  /** A song this computer does not have yet. */
  const receive = async (song: SharedSong): Promise<void> => {
    const { id, name, latest } = song;
    if (latest === 0 || !isFileName(name)) {
      return;
    }
    const bytes = await download(song);
    const path = join(folder, name);
    const stamp = stampOf(path);
    if (stamp !== MISSING && !isTracked(name)) {
      const hash = hashOf(await readFile(path));
      if (hash === hashOf(bytes)) {
        // It was here all along, for example because `copies.json` got lost.
        remember(id, { file: name, version: latest, hash, stamp });
        return;
      }
    }
    await write(song, bytes, { file: freeName(name), stamp: MISSING, keep: false });
  };

  /** With `asItIsNow`, does not wait to see whether the file is still being saved. */
  const syncSong = async (song: SharedSong, asItIsNow = false): Promise<void> => {
    const { id, latest } = song;
    const copy = copies.get(id);
    if (copy === undefined) {
      await receive(song);
      return;
    }
    const path = join(folder, copy.file);
    const stamp = stampOf(path);
    const isSaved = asItIsNow || stamp === copy.stamp || stamp === lastStamps.get(id);
    lastStamps.set(id, stamp);
    if (!isSaved) {
      return;
    }

    /** What the file holds, if it was changed here. A deleted file is not a change to send. */
    let change: { bytes: Uint8Array<ArrayBuffer>; hash: string } | undefined;
    if (stamp !== copy.stamp && stamp !== MISSING) {
      const bytes = new Uint8Array(await readFile(path));
      if (stampOf(path) !== stamp) {
        return;
      }
      const hash = hashOf(bytes);
      if (hash === copy.hash) {
        remember(id, { ...copy, stamp });
      } else {
        change = { bytes, hash };
      }
    }

    if (latest > copy.version) {
      const bytes = await download(song);
      if (change !== undefined && change.hash === hashOf(bytes)) {
        // The server has this change already: the answer to its upload got lost.
        remember(id, { ...copy, version: latest, hash: change.hash, stamp });
        return;
      }
      await write(song, bytes, { file: copy.file, stamp, keep: change !== undefined });
    } else if (change !== undefined) {
      const answer = await ask(`/songs/${id}/versions?base=${copy.version}`, change.bytes);
      // 409: someone else was first. The next look sees their version.
      if (answer.status !== 409) {
        const { number } = (await answer.json()) as { number: number };
        remember(id, { ...copy, version: number, hash: change.hash, stamp });
      }
    }
  };

  const look = async (): Promise<void> => {
    for (const song of await list()) {
      // One song that fails does not hold up the others.
      await syncSong(song).catch(() => undefined);
    }
  };

  let last: Promise<unknown> = Promise.resolve();
  /** `share` and `look` work on the same files, so they take turns. */
  const inTurn = (job: () => Promise<void>): Promise<void> => {
    const done = last.then(job);
    last = done.catch(() => undefined);
    return done;
  };

  const run = async (): Promise<void> => {
    while (!stopped.signal.aborted) {
      await inTurn(look).catch(() => undefined);
      await pause(LOOK_EVERY_MS, undefined, { signal: stopped.signal }).catch(() => undefined);
    }
  };
  void run();

  return {
    share: (file, friend) =>
      inTurn(async () => {
        if (!isFileName(file) || !existsSync(join(folder, file))) {
          throw new Error(`There is no song ${file} in ${folder}`);
        }
        let song = (await list()).find(({ id }) => copies.get(id)?.file === file);
        if (song === undefined) {
          const answer = await ask('/songs', JSON.stringify({ name: file, friend }));
          const { id } = (await answer.json()) as { id: string };
          song = { id, name: file, owner: person, latest: 0 };
          remember(id, { file, version: 0, hash: '', stamp: '' });
        }
        await syncSong(song, true);
      }),
    stop: () => stopped.abort(),
  };
}
