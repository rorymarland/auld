// One EventSource for the whole app. Components read `live` reactively; the
// map engine also registers a raw listener so it can animate without Svelte.

export const live = $state({
  connected: false,
  demo: false,
  interval: 20,
  count: 0,
  updated: 0,
  error: null,
});

const listeners = new Set();
let es;

export function onVehicles(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function connectLive() {
  if (es) return;
  es = new EventSource('/api/stream');
  es.onopen = () => (live.connected = true);
  es.onerror = () => (live.connected = false);
  es.addEventListener('vehicles', (e) => {
    const data = JSON.parse(e.data);
    live.demo = data.demo;
    live.interval = data.interval;
    live.count = data.vehicles.length;
    live.updated = data.updated;
    live.error = null;
    for (const fn of listeners) fn(data);
  });
  es.addEventListener('vehicles-error', (e) => (live.error = JSON.parse(e.data).error));
}
