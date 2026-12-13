// Notifications via ntfy (phone + watch), Home Assistant (mobile app notify
// and/or spoken on a speaker) and email through SMTP2GO. All optional, all in .env.

import { config } from './config.js';
import { warnOnce } from './http.js';

const N = config.notify;

export const channels = () => ({
  ntfy: !!N.ntfyTopic,
  homeAssistant: !!(N.haUrl && N.haToken && (N.haNotifyService || (N.haTtsEntity && N.haMediaPlayer))),
  email: !!(N.smtp2goKey && N.smtp2goSender && N.smtp2goTo.length),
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
  if (N.smtp2goKey && N.smtp2goSender && N.smtp2goTo.length) {
    results.email = await sendEmail({ subject: title, text: message, clickUrl });
  }
  return results;
}

// SMTP2GO's /email/send API. The key goes in a header, never the URL.
export async function sendEmail({ subject, text, clickUrl }) {
  try {
    const res = await fetch('https://api.smtp2go.com/v3/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Smtp2go-Api-Key': N.smtp2goKey },
      body: JSON.stringify({
        sender: N.smtp2goSender,
        to: N.smtp2goTo,
        subject,
        text_body: text + (clickUrl ? `\n\n${clickUrl}` : ''),
        html_body: emailHtml(subject, text, clickUrl),
      }),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body?.data?.succeeded > 0) return 'sent';
    const why = body?.data?.error || body?.data?.failures?.[0] || `HTTP ${res.status}`;
    warnOnce('smtp2go', `SMTP2GO email failed: ${why}`);
    return `failed: ${why}`;
  } catch (e) {
    warnOnce('smtp2go', `SMTP2GO email failed: ${e.message}`);
    return 'failed';
  }
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function emailHtml(subject, text, clickUrl) {
  const lines = esc(text).split('\n').map((l) => (l.startsWith('• ') ? `<li>${l.slice(2)}</li>` : `<p style="margin:0 0 10px">${l}</p>`));
  const body = lines.join('').replace(/(<li>.*?<\/li>)+/g, (m) => `<ul style="padding-left:18px;margin:0 0 12px">${m}</ul>`);
  return `<!doctype html><html><body style="margin:0;background:#f6f3ee;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1b20">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="font:700 20px Georgia,serif;color:#6d3fa6;margin-bottom:14px">Auld</div>
<div style="background:#fff;border-radius:14px;padding:20px 22px;box-shadow:0 1px 3px rgba(0,0,0,.08)">
<h1 style="font:600 18px -apple-system,Segoe UI,Helvetica,Arial,sans-serif;margin:0 0 12px">${esc(subject)}</h1>${body}
${clickUrl ? `<p style="margin:16px 0 0"><a href="${esc(clickUrl)}" style="color:#6d3fa6">Open Auld</a></p>` : ''}
</div></div></body></html>`;
}

// HTTP headers must be Latin-1; ntfy accepts RFC 2047 encoded titles.
function encodeHeader(s) {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
}
