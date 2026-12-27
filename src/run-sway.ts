// Sway makes a song and shares it with Alec. Change play/sway/night-drive.song by hand after that.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { openSender } from './sender.ts';

mkdirSync('play/sway', { recursive: true });
// Only the first time: writing it again would undo every change made since, for Alec too.
if (!existsSync('play/sway/night-drive.song')) {
  writeFileSync('play/sway/night-drive.song', 'drums\n');
}
const sway = openSender({
  url: 'http://127.0.0.1:4100',
  person: 'sway',
  folder: 'play/sway',
  onArrival: ({ song, version, file, kept }) => {
    console.log(`${new Date().toLocaleTimeString()}  ${song}, version ${version}, in ${file}`);
    if (kept !== undefined) {
      console.log(`  You both changed it. Your change is in ${kept}`);
    }
  },
});
await sway.share('night-drive.song', 'alec');
console.log('Shared play/sway/night-drive.song with Alec. Change it, save it, and watch Alec.');
