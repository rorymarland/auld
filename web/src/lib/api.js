async function request(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      msg = (await res.json()).error || msg;
    } catch {
      /* keep default */
    }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  get: (p) => request('GET', p),
  put: (p, b) => request('PUT', p, b),
  post: (p, b) => request('POST', p, b ?? {}),
  del: (p) => request('DELETE', p),
};
