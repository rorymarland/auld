// Push notifications via ntfy (phone + watch) and Home Assistant
// (mobile app notify and/or spoken on a speaker). All optional, all in .env.

import { config } from './config.js';
import { warnOnce } from './http.js';

const N = config.notify;

export const channels = () => ({
  ntfy: !!N.ntfyTopic,
  homeAssistant: !!(N.haUrl && N.haToken && (N.haNotifyService || (N.haTtsEntity && N.haMediaPlayer))),
});

export async function notify({ title, message, tags = [], priority = 3, speak, clickUrl }) {
  const results = {};
  if (N.ntfyTopic) {
    try {
      const res = await fetch(`${N.ntfyUrl}/${encodeURIComponent(N.ntfyTopic)}`, {
        method: 'POST',
        body: message,
        headers: {
          Title: encodeHeader(title),
          Tags: tags.join(','),
          Priority: String(priority),
          ...(clickUrl ? { Click: clickUrl } : {}),
          ...(N.ntfyToken ? { Authorization: `Bearer ${N.ntfyToken}` } : {}),
        },
        signal: AbortSignal.timeout(10000),
      });
      results.ntfy = res.ok ? 'sent' : `HTTP ${res.status}`;
    } catch (e) {
      results.ntfy = 'failed';
      warnOnce('ntfy', `ntfy failed: ${e.message}`);
    }
  }
  if (N.haUrl && N.haToken) {
    const ha = (service, body) =>
      fetch(`${N.haUrl}/api/services/${service.replace('.', '/')}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${N.haToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
    try {
      if (N.haNotifyService) {
        const r = await ha(N.haNotifyService, { title, message });
        results.haNotify = r.ok ? 'sent' : `HTTP ${r.status}`;
      }
      if (speak !== false && N.haTtsEntity && N.haMediaPlayer) {
        const r = await ha('tts.speak', { entity_id: N.haTtsEntity, media_player_entity_id: N.haMediaPlayer, message: speak || message });
        results.haSpeak = r.ok ? 'sent' : `HTTP ${r.status}`;
      }
    } catch (e) {
      results.ha = 'failed';
      warnOnce('ha', `Home Assistant failed: ${e.message}`);
    }
  }
  return results;
}

// HTTP headers must be Latin-1; ntfy accepts RFC 2047 encoded titles.
function encodeHeader(s) {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
}
