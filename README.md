# Song sync exercise

Sway makes a song and shares it with Alec. Later he changes the song. Alec gets the change by itself, can build on it, and Sway gets that back.

**Goal:** Sway and Alec's changes sync automatically both ways, so each can build on the latest version.

The story, the songs and the code are made up for this exercise.

## Run it

You need Node 22.18 or newer.

```sh
npm install
npm test
```

`test/song-sync.test.ts` came with the exercise. `test/both-ways.test.ts` covers what else has to hold once changes go both ways.

## Try it by hand

Use three terminals:

```sh
npm run server
npm run sway
npm run alec
```

Then change `play/sway/night-drive.song`, save it, and look at `play/alec`. Once the change is there, build on it in `play/alec/night-drive.song`, save it, and look at `play/sway`. Delete the `play` folder to start again.

## Where things are

- `src/sender.ts`: Sway's app.
- `src/receiver.ts`: Alec's app.
- `src/sync.ts`: what both apps do to keep their folder and the server the same.
- `src/server.ts` and `src/song-store.ts`: the server between them, and its database.

## How it syncs

Once a second, each app compares every shared song's file, the newest version on the server, and the version the two last had in common.

- **Only the file changed:** the app uploads it, once the file has stayed the same for a second.
- **Only the server changed:** the app replaces the file in one step.
- **Both changed:** the first upload wins. The other person gets it too, and their own change stays next to it as `night-drive (my change).song`.

The server refuses an upload that was not built on the newest version, and keeps every version. Deleting a file deletes it only on that computer. Each app keeps its notes next to its folder, for example in `play/.alec.song-sync`.
