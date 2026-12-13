// Diagnostics: a running record of how every data source is doing, for the
// Settings > Diagnostics card and /api/diagnostics. No secrets are stored.

const started = Date.now();
const sources = new Map();

export function record(name, ok, info = {}) {
  const s = sources.get(name) || { name, ok: null, calls: 0, errors: 0, lastOk: null, lastError: null, lastErrorAt: null };
  s.calls += 1;
  s.ok = ok;
  if (ok) s.lastOk = Date.now();
  else {
    s.errors += 1;
    s.lastError = String(info.error || 'failed').slice(0, 200);
    s.lastErrorAt = Date.now();
  }
  if (info.detail !== undefined) s.detail = info.detail;
  sources.set(name, s);
}

export function note(name, detail) {
  const s = sources.get(name) || { name, ok: null, calls: 0, errors: 0, lastOk: null, lastError: null };
  s.detail = { ...(s.detail || {}), ...detail };
  sources.set(name, s);
}

export function diagnostics() {
  return { started, uptimeS: Math.round((Date.now() - started) / 1000), sources: [...sources.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

// Wrap an async function so its successes and failures are recorded.
export const tracked = (name, fn) => async (...args) => {
  try {
    const r = await fn(...args);
    record(name, true);
    return r;
  } catch (e) {
    record(name, false, { error: e.message });
    throw e;
  }
};
