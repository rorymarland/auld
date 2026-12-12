// Server-Sent Events hub: every open page gets pushed updates.

const clients = new Set();
const last = new Map(); // latest payload per type, replayed to new clients

export function subscribe(send) {
  clients.add(send);
  for (const [type, data] of last) send(type, data);
  return () => clients.delete(send);
}

export function publish(type, data, { remember = true } = {}) {
  if (remember) last.set(type, data);
  for (const send of clients) {
    try {
      send(type, data);
    } catch {
      clients.delete(send);
    }
  }
}

export function clientCount() {
  return clients.size;
}
