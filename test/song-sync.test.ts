// Sway made a song and shared it with Alec once. What should happen next?
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { appendFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, it } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openReceiver } from '../src/receiver.ts';
import type { Receiver } from '../src/receiver.ts';
import { openSender } from '../src/sender.ts';
import type { Sender } from '../src/sender.ts';
import { startServer } from '../src/server.ts';
import type { RunningServer } from '../src/server.ts';

const SONG = 'night-drive.song';

let home: string;
let server: RunningServer;
let sway: Sender;
let alec: Receiver;
/** What each version held as it arrived at Alec. */
let arrived: string[];

const ofSway = (song: string): string => join(home, 'sway', song);
const ofAlec = (song: string): string => join(home, 'alec', song);

/** Every text in Alec's folder. */
const alecHas = (): string[] => readdirSync(join(home, 'alec')).map((f) => readFileSync(ofAlec(f), 'utf8'));
/** Every text in Sway's folder. */
const swayHas = (): string[] => readdirSync(join(home, 'sway')).map((f) => readFileSync(ofSway(f), 'utf8'));

async function within(ms: number, what: string, isSo: () => boolean): Promise<void> {
  const end = Date.now() + ms;
  while (!isSo()) {
    assert.ok(Date.now() < end, `Not within ${ms / 1000} seconds: ${what}`);
    await pause(50);
  }
}

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'song-sync-'));
  mkdirSync(join(home, 'sway'));
  mkdirSync(join(home, 'alec'));
  arrived = [];
  server = await startServer({ port: 0, file: join(home, 'server.db') });
  sway = openSender({ url: server.url, person: 'sway', folder: join(home, 'sway') });
  await writeFile(ofSway(SONG), 'drums');
  await sway.share(SONG, 'alec');
  alec = openReceiver({
    url: server.url,
    person: 'alec',
    folder: join(home, 'alec'),
    onArrival: ({ file }) => arrived.push(readFileSync(file, 'utf8')),
  });
  await within(5000, 'Alec has the song Sway shared', () => arrived.length === 1);
});

afterEach(async () => {
  sway.stop();
  alec.stop();
  await server.close();
  await pause(100);
  rmSync(home, { recursive: true, force: true });
});

it('1. Alec gets a change Sway saves, and Sway does not share again', async () => {
  await writeFile(ofSway(SONG), 'drums and bass');
  await within(5000, 'Alec has the bass', () => alecHas().includes('drums and bass'));
});

it('2. Sway saves 10 times fast: Alec gets the last save, never half a file', async () => {
  const before = server.uploads();
  for (let take = 1; take <= 10; take += 1) {
    // A music app writes a big file in parts.
    await writeFile(ofSway(SONG), `take ${take} start,`);
    await pause(50);
    await appendFile(ofSway(SONG), ` take ${take} end`);
    await pause(100);
  }
  await within(5000, 'Alec has take 10', () => alecHas().includes('take 10 start, take 10 end'));
  for (const text of arrived.slice(1)) {
    assert.match(text, /^take (\d+) start, take \1 end$/);
  }
  assert.ok(server.uploads() - before <= 3, `${server.uploads() - before} uploads for 10 saves`);
});

it('3. a song Sway did not share stays on his computer', async () => {
  const before = server.uploads();
  await writeFile(ofSway('secret.song'), 'do not send');
  await pause(3000);
  assert.equal(server.uploads(), before);
  assert.deepEqual(readdirSync(join(home, 'alec')), [SONG]);
});

it('4. Alec builds on the version from Sway, and Sway gets the new version back', async () => {
  await writeFile(ofSway(SONG), 'drums and bass');
  await within(5000, 'Alec has the bass', () => alecHas().includes('drums and bass'));
  await writeFile(ofAlec(SONG), 'drums and bass and piano');
  await within(5000, 'Sway has the piano', () => swayHas().includes('drums and bass and piano'));
});

it('5. Sway saves with no internet: Alec gets it once Sway is back', async () => {
  const port = Number(new URL(server.url).port);
  await server.close();
  await writeFile(ofSway(SONG), 'made on a plane');
  await pause(1500);
  server = await startServer({ port, file: join(home, 'server.db') });
  await within(8000, 'Alec has the song from the plane', () => alecHas().includes('made on a plane'));
});
