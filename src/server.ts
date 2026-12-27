// The server between the two apps. The X-Person header stands in for a real sign-in.
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SongStore } from './song-store.ts';

export interface RunningServer {
  readonly url: string;
  /** How many versions were uploaded since it started. */
  readonly uploads: () => number;
  readonly close: () => Promise<void>;
}

export async function startServer(options: { port: number; file: string }): Promise<RunningServer> {
  const store = new SongStore(options.file);
  let uploads = 0;
  const app = new Hono<{ Variables: { person: string } }>();

  app.use(async (c, next) => {
    const person = c.req.header('X-Person');
    if (person === undefined) {
      return c.json({ problem: 'Sign in first.' }, 401);
    }
    c.set('person', person);
    await next();
  });

  app.post('/songs', async (c) => {
    const { name, friend } = await c.req.json<{ name: string; friend: string }>();
    return c.json({ id: store.share(name, c.var.person, friend) }, 201);
  });

  app.use('/songs/:id/*', async (c, next) => {
    if (!store.canOpen(c.var.person, c.req.param('id'))) {
      return c.json({ problem: 'No such song.' }, 404);
    }
    await next();
  });

  // `base` is the version the change was built on.
  app.post('/songs/:id/versions', async (c) => {
    const base = Number(c.req.query('base') ?? NaN);
    if (!Number.isInteger(base)) {
      return c.json({ problem: 'Say which version this was built on.' }, 400);
    }
    uploads += 1;
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const number = store.addVersion(c.req.param('id'), base, bytes);
    return number === undefined
      ? c.json({ problem: 'There is a newer version.' }, 409)
      : c.json({ number }, 201);
  });

  app.get('/songs', (c) => c.json(store.songsOf(c.var.person)));

  app.get('/songs/:id/versions/:number', (c) => {
    const { id, number } = c.req.param();
    const bytes = store.version(id, Number(number));
    return bytes === undefined
      ? c.json({ problem: 'No such version.' }, 404)
      : c.body(new Uint8Array(bytes));
  });

  const server = await new Promise<Server>((resolve) => {
    const started = serve({ fetch: app.fetch, port: options.port, hostname: '127.0.0.1' }, () =>
      resolve(started as Server),
    );
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    uploads: () => uploads,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      store.close();
    },
  };
}
