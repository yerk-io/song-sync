# Song sync exercise

Sway makes a song and shares it with Alec. Later he changes the song. Today Alec gets the change only when Sway shares the song again.

**Goal:** Sway and Alec's changes sync automatically both ways, so each can build on the latest version.

The story, the songs and the code are made up for this exercise.

## Run it

You need Node 22.18 or newer.

```sh
npm install
npm test
```

One test passes and four fail. The tests in `test/song-sync.test.ts` cover some of the behaviors.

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
- `src/server.ts` and `src/song-store.ts`: the server between them, and its database.
