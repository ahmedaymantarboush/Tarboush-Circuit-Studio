// App-owned record of which host devices are live right now. The badge reads this, so the indicator never depends on
// the OS or browser UI and cannot be hidden by project content.
export interface LiveDevice { partId: string; kind: 'video' | 'audio' | 'speaker'; label: string; stop?: () => void }

let live: LiveDevice[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const hostLive = {
  list: (): LiveDevice[] => live,
  add(d: LiveDevice) { live = [...live.filter((x) => !(x.partId === d.partId && x.kind === d.kind)), d]; emit(); },
  remove(partId: string, kind: 'video' | 'audio' | 'speaker') { live = live.filter((x) => !(x.partId === partId && x.kind === kind)); emit(); },
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};
