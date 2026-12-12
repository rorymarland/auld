const TZ = 'Europe/London';

export const hm = (d) => (d ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '');

export function dayLabel(d) {
  if (!d) return '';
  const date = new Date(d);
  const key = (x) => x.toLocaleDateString('en-GB', { timeZone: TZ });
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400e3);
  if (key(date) === key(today)) return 'Today';
  if (key(date) === key(tomorrow)) return 'Tomorrow';
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
}

export const when = (d) => (d ? `${dayLabel(d)} · ${hm(d)}` : '');

export function minutes(m) {
  if (m == null) return '';
  if (m <= 0) return 'Due';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function greeting(name) {
  const h = Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ }));
  const part = h < 5 ? 'Up late' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
  return name ? `${part}, ${name}` : part;
}

export function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

// Weather codes (WMO) to words.
export function weatherWords(code) {
  if (code == null) return '';
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 48) return 'Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  if (code <= 86) return 'Snow showers';
  return 'Thunder';
}

// One O'Clock Gun: fires at 13:00 from the Castle, every day except Sunday,
// Christmas Day and Good Friday.
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}

export function gunFiresOn(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  if (parts.weekday === 'Sun') return false;
  if (+parts.month === 12 && +parts.day === 25) return false;
  const gf = easter(+parts.year);
  gf.setUTCDate(gf.getUTCDate() - 2);
  return !(gf.getUTCMonth() + 1 === +parts.month && gf.getUTCDate() === +parts.day);
}

export function nextGun(now = new Date()) {
  for (let i = 0; i < 9; i++) {
    const day = new Date(now.getTime() + i * 86400e3);
    const ymd = day.toLocaleDateString('en-CA', { timeZone: TZ });
    // 13:00 local: try both offsets, keep the one that reads 13 in London
    for (const off of ['+00:00', '+01:00']) {
      const t = new Date(`${ymd}T13:00:00${off}`);
      const h = t.toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ });
      if (Number(h) === 13 && t > now && gunFiresOn(t)) return t;
    }
  }
  return null;
}
