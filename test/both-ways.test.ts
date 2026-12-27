// What else has to hold once changes go both ways?
// Each test has its own server and folders, so they all run at the same time.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openReceiver } from '../src/receiver.ts';
import type { Arrival } from '../src/receiver.ts';
import { openSender } from '../src/sender.ts';
import { startServer } from '../src/server.ts';

const SONG = 'night-drive.song';

async function within(ms: number, what: string, isSo: () => boolean): Promise<void> {
  const end = Date.now() + ms;
  while (!isSo()) {
    assert.ok(Date.now() < end, `Not within ${ms / 1000} seconds: ${what}`);
    await pause(50);
  }
}

/** A server, and a folder each for Sway and Alec. Everything is closed and removed after the test. */
async function setUp(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'song-sync-'));
  mkdirSync(join(home, 'sway'));
  mkdirSync(join(home, 'alec'));
  const server = await startServer({ port: 0, file: join(home, 'server.db') });
  const apps: { stop: () => void }[] = [];
  const arrivals: Arrival[] = [];
  t.after(async () => {
    apps.forEach((app) => app.stop());
    await server.close();
    await pause(100);
    rmSync(home, { recursive: true, force: true });
  });

  const open = <App extends { stop: () => void }>(
    app: (options: { url: string; person: string; folder: string; onArrival: (a: Arrival) => void }) => App,
    person: string,
  ): App => {
    const opened = app({
      url: server.url,
      person,
      folder: join(home, person),
      onArrival: (arrival) => arrivals.push(arrival),
    });
    apps.push(opened);
    return opened;
  };
  const pathOf = (person: string, song = SONG): string => join(home, person, song);
  const text = (person: string, song = SONG): string =>
    existsSync(pathOf(person, song)) ? readFileSync(pathOf(person, song), 'utf8') : '';

  return {
    home,
    server,
    arrivals,
    openSway: () => open(openSender, 'sway'),
    openAlec: () => open(openReceiver, 'alec'),
    pathOf,
    text,
    songs: (person: string): string[] => readdirSync(join(home, person)).sort(),
    save: (person: string, words: string, song = SONG) => writeFile(pathOf(person, song), words),
    has: (person: string, words: string, song = SONG) =>
      within(5000, `${person} has "${words}"`, () => text(person, song) === words),
    /** Talks to the server the way an app would. */
    ask: (person: string, path: string, body?: string) =>
      fetch(`${server.url}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'X-Person': person },
        body,
      }),
  };
}

/** Sway has shared a song that says 'drums', and Alec has it. */
async function setUpShared(t: TestContext) {
  const world = await setUp(t);
  await world.save('sway', 'drums');
  const sway = world.openSway();
  await sway.share(SONG, 'alec');
  const alec = world.openAlec();
  await world.has('alec', 'drums');
  const [{ id }] = (await (await world.ask('alec', '/songs')).json()) as [{ id: string }];
  return { ...world, sway, alec, id };
}

describe('both ways', { concurrency: true }, () => {
  it('both change the song at once: they end up with the same song, and no change is lost', async (t) => {
    const { save, text, songs, arrivals } = await setUpShared(t);
    await Promise.all([save('sway', 'drums and bass'), save('alec', 'drums and piano')]);
    await within(8000, 'one of them is told their change was kept', () =>
      arrivals.some((a) => a.kept !== undefined),
    );
    assert.equal(text('sway'), text('alec'));
    const all = ['sway', 'alec'].flatMap((person) => songs(person).map((song) => text(person, song)));
    assert.ok(all.includes('drums and bass'), all.join(' | '));
    assert.ok(all.includes('drums and piano'), all.join(' | '));
    const kept = arrivals.find((a) => a.kept !== undefined)?.kept ?? '';
    assert.notEqual(readFileSync(kept, 'utf8'), text('sway'));
  });

  it('a change Alec saves with their app closed reaches Sway when they open it again', async (t) => {
    const { alec, openAlec, save, has } = await setUpShared(t);
    alec.stop();
    await save('alec', 'drums and piano');
    openAlec();
    await has('sway', 'drums and piano');
  });

  it('a change Sway saves after opening his app again reaches Alec', async (t) => {
    const { sway, openSway, save, has, songs } = await setUpShared(t);
    sway.stop();
    openSway();
    await save('sway', 'drums and bass');
    await has('alec', 'drums and bass');
    assert.deepEqual(songs('alec'), [SONG]);
  });

  it('a change is sent once, and does not come back', async (t) => {
    const { server, save, has } = await setUpShared(t);
    const before = server.uploads();
    await save('alec', 'drums and piano');
    await has('sway', 'drums and piano');
    await pause(3500);
    assert.equal(server.uploads() - before, 1);
  });

  it("Alec's own song of the same name is left alone and stays on their computer", async (t) => {
    const { server, openSway, openAlec, save, text, songs, home } = await setUp(t);
    await save('alec', 'my own song');
    openAlec();
    await save('sway', 'drums');
    await openSway().share(SONG, 'alec');
    await within(5000, 'Alec has both', () => songs('alec').length === 2);
    assert.equal(text('alec'), 'my own song');
    assert.ok(songs('alec').some((song) => text('alec', song) === 'drums'));
    await pause(2500);
    assert.equal(server.uploads(), 1);
    assert.deepEqual(readdirSync(join(home, 'sway')), [SONG]);
  });

  it('Alec deletes their copy: Sway keeps his, and Alec gets the next change', async (t) => {
    const { server, save, has, text, pathOf } = await setUpShared(t);
    rmSync(pathOf('alec'));
    await pause(2500);
    assert.equal(text('sway'), 'drums');
    assert.equal(server.uploads(), 1);
    await save('sway', 'drums and bass');
    await has('alec', 'drums and bass');
  });

  it('an upload whose answer got lost is not taken for a change by someone else', async (t) => {
    const { sway, openSway, save, has, songs, ask, id } = await setUpShared(t);
    sway.stop();
    await save('sway', 'drums and bass');
    assert.equal((await ask('sway', `/songs/${id}/versions?base=1`, 'drums and bass')).status, 201);
    openSway();
    await has('alec', 'drums and bass');
    await pause(2500);
    await save('sway', 'drums and bass and choir');
    await has('alec', 'drums and bass and choir');
    assert.deepEqual(songs('sway'), [SONG]);
  });

  it('the server refuses a change built on an old version', async (t) => {
    const { sway, alec, ask, id } = await setUpShared(t);
    sway.stop();
    alec.stop();
    assert.equal((await ask('alec', `/songs/${id}/versions?base=1`, 'piano')).status, 201);
    assert.equal((await ask('sway', `/songs/${id}/versions?base=1`, 'bass')).status, 409);
    assert.equal((await ask('sway', `/songs/${id}/versions`, 'bass')).status, 400);
    assert.equal(await (await ask('sway', `/songs/${id}/versions/2`)).text(), 'piano');
  });

  it('someone the song is not shared with can neither read nor change it', async (t) => {
    const { ask, id } = await setUpShared(t);
    assert.deepEqual(await (await ask('eve', '/songs')).json(), []);
    assert.equal((await ask('eve', `/songs/${id}/versions/1`)).status, 404);
    assert.equal((await ask('eve', `/songs/${id}/versions?base=1`, 'noise')).status, 404);
  });

  it('a song whose name points outside the folder is not written there', async (t) => {
    const { home, ask, openAlec, openSway, save, has } = await setUp(t);
    const answer = await ask('eve', '/songs', JSON.stringify({ name: '../outside.song', friend: 'alec' }));
    const { id } = (await answer.json()) as { id: string };
    await ask('eve', `/songs/${id}/versions?base=0`, 'gotcha');
    await save('sway', 'drums');
    await openSway().share(SONG, 'alec');
    openAlec();
    await has('alec', 'drums');
    assert.ok(!existsSync(join(home, 'outside.song')));
  });
});
