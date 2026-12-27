// Sway makes a song and shares it with Alec. Change play/sway/night-drive.song by hand after that.
import { mkdirSync, writeFileSync } from 'node:fs';
import { openSender } from './sender.ts';

mkdirSync('play/sway', { recursive: true });
writeFileSync('play/sway/night-drive.song', 'drums\n');
const sway = openSender({ url: 'http://127.0.0.1:4100', person: 'sway', folder: 'play/sway' });
await sway.share('night-drive.song', 'alec');
console.log('Shared play/sway/night-drive.song with Alec. Change it, save it, and watch Alec.');
setInterval(() => undefined, 60_000);
