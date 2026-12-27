import { mkdirSync } from 'node:fs';
import { openReceiver } from './receiver.ts';

mkdirSync('play/alec', { recursive: true });
openReceiver({
  url: 'http://127.0.0.1:4100',
  person: 'alec',
  folder: 'play/alec',
  onArrival: ({ song, version, file, kept }) => {
    console.log(`${new Date().toLocaleTimeString()}  ${song}, version ${version}, in ${file}`);
    if (kept !== undefined) {
      console.log(`  You both changed it. Your change is in ${kept}`);
    }
  },
});
console.log("Alec's app is open");
