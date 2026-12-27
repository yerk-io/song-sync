// The friend's app. Each song shared with them lands in `folder`, where they can open and change it.
// Today it looks for new versions once a minute and writes each over the last one.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { SharedSong } from './song-store.ts';

const LOOK_EVERY_MS = 60_000;

export interface Arrival {
  readonly song: string;
  readonly version: number;
  /** The file it was written to. */
  readonly file: string;
}

export interface Receiver {
  readonly stop: () => void;
}

export function openReceiver(options: {
  url: string;
  person: string;
  folder: string;
  onArrival: (arrival: Arrival) => void;
}): Receiver {
  const { url, person, folder, onArrival } = options;
  const stopped = new AbortController();
  /** The version of each song this computer has, by the song's id. */
  const have = new Map<string, number>();

  const get = async (path: string): Promise<Response> => {
    const answer = await fetch(`${url}${path}`, {
      headers: { 'X-Person': person },
      signal: stopped.signal,
    });
    if (!answer.ok) {
      throw new Error(`${path} answered ${answer.status}`);
    }
    return answer;
  };

  const look = async (): Promise<void> => {
    for (const { id, name, latest } of (await (await get('/songs')).json()) as SharedSong[]) {
      if (latest > (have.get(id) ?? 0)) {
        const file = join(folder, name);
        const answer = await get(`/songs/${id}/versions/${latest}`);
        await writeFile(file, new Uint8Array(await answer.arrayBuffer()));
        have.set(id, latest);
        onArrival({ song: name, version: latest, file });
      }
    }
  };

  const run = async (): Promise<void> => {
    while (!stopped.signal.aborted) {
      await look().catch(() => undefined);
      await pause(LOOK_EVERY_MS, undefined, { signal: stopped.signal }).catch(() => undefined);
    }
  };
  void run();
  return { stop: () => stopped.abort() };
}
