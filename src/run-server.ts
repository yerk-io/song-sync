import { mkdirSync } from 'node:fs';
import { startServer } from './server.ts';

mkdirSync('play', { recursive: true });
const { url } = await startServer({ port: 4100, file: 'play/server.db' });
console.log(`Server on ${url}`);
