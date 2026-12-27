// The app of the person who makes the song. `folder` holds all their songs.
// Today a song goes to a friend only when `share` is called, each time.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Sender {
  /** Sends the song as it is now. The first time it also shares it with `friend`. */
  readonly share: (song: string, friend: string) => Promise<void>;
  readonly stop: () => void;
}

export function openSender(options: { url: string; person: string; folder: string }): Sender {
  const { url, person, folder } = options;
  /** The server's id of each song shared so far, by file name. */
  const shared = new Map<string, string>();

  const post = async (path: string, body: string | Uint8Array<ArrayBuffer>): Promise<unknown> => {
    const answer = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'X-Person': person },
      body,
    });
    if (!answer.ok) {
      throw new Error(`${path} answered ${answer.status}`);
    }
    return answer.json();
  };

  const upload = async (song: string, id: string): Promise<void> => {
    await post(`/songs/${id}/versions`, new Uint8Array(await readFile(join(folder, song))));
  };

  return {
    share: async (song, friend) => {
      let id = shared.get(song);
      if (id === undefined) {
        ({ id } = (await post('/songs', JSON.stringify({ name: song, friend }))) as { id: string });
        shared.set(song, id);
      }
      await upload(song, id);
    },
    stop: () => undefined,
  };
}
