// The app of the person who makes the song. `folder` holds all their songs.
// A song goes to a friend when `share` is called. After that, changes go both ways by themselves.
import { openSync } from './sync.ts';
import type { Arrival, Sync } from './sync.ts';

export type Sender = Sync;

export function openSender(options: {
  url: string;
  person: string;
  folder: string;
  onArrival?: (arrival: Arrival) => void;
}): Sender {
  return openSync(options);
}
