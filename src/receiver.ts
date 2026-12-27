// The friend's app. Each song shared with them lands in `folder`, where they can open and change it.
// Their changes go back by themselves.
import { openSync } from './sync.ts';
import type { Arrival, Sync } from './sync.ts';

export type { Arrival } from './sync.ts';
export type Receiver = Pick<Sync, 'stop'>;

export function openReceiver(options: {
  url: string;
  person: string;
  folder: string;
  onArrival: (arrival: Arrival) => void;
}): Receiver {
  return openSync(options);
}
