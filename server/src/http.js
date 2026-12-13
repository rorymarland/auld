import { config } from './config.js';

export class HttpError extends Error {
  constructor(status, url, body, retryAfterS = null) {
    super(`HTTP ${status} from ${redact(url)}`);
    this.status = status;
    this.body = body;
    this.retryAfterS = retryAfterS;
  }
}

// Strip anything that looks like a credential before a URL reaches a log line.
export function redact(url) {
  return String(url).replace(/([?&](key|token|signature|apikey)=)[^&]+/gi, '$1***');
}

export async function fetchJson(url, { headers = {}, timeoutMs = 15000, method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    body,
    headers: { 'User-Agent': config.userAgent, Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    const ra = res.headers.get('retry-after');
    const retryAfterS = ra ? (/^\d+$/.test(ra) ? +ra : Math.max(0, (Date.parse(ra) - Date.now()) / 1000)) : null;
    throw new HttpError(res.status, url, text.slice(0, 300), retryAfterS);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Bad JSON from ${redact(url)}`);
  }
}

// A tiny time-based cache with in-flight de-duplication.
export function cached(ttlMs, fn) {
  const store = new Map();
  return async (key, ...args) => {
    const hit = store.get(key);
    const now = Date.now();
    if (hit && hit.value !== undefined && now - hit.at < ttlMs) return hit.value;
    if (hit?.pending) return hit.pending;
    const pending = fn(key, ...args)
      .then((value) => {
        store.set(key, { value, at: Date.now() });
        return value;
      })
      .catch((err) => {
        if (hit?.value !== undefined) {
          store.set(key, hit); // serve stale on failure
          return hit.value;
        }
        store.delete(key);
        throw err;
      });
    store.set(key, { ...(hit || {}), pending });
    return pending;
  };
}

const warned = new Map();
// Log a recurring failure at most once every 10 minutes per key.
export function warnOnce(key, msg) {
  const last = warned.get(key) || 0;
  if (Date.now() - last > 600_000) {
    warned.set(key, Date.now());
    console.warn(`[auld] ${msg}`);
  }
}
