// Calendar flourishes, worked out in Edinburgh time whatever the browser's
// own time zone is.

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
});

export function londonParts(d = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, +x.value || x.value]));
  return { y: p.year, mo: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}

// Seconds until midnight on Hogmanay (or null when it isn't the evening of
// 31 December), and whether the fireworks are on (midnight to quarter past).
export function hogmanay(d = new Date()) {
  const t = londonParts(d);
  const secsToMidnight = (23 - t.h) * 3600 + (59 - t.mi) * 60 + (60 - t.s);
  const countdown = t.mo === 12 && t.d === 31 && t.h >= 18 ? secsToMidnight : null;
  const fireworks = (t.mo === 1 && t.d === 1 && t.h === 0 && t.mi < 15) || (countdown !== null && countdown <= 10);
  return { countdown, fireworks };
}

// The Fringe, the International Festival, the Book Festival and the Tattoo
// all land in August.
export const isFestival = (d = new Date()) => londonParts(d).mo === 8;

// Weather codes from Open-Meteo (WMO).
export function weatherMode(weather, flags = {}) {
  const c = weather?.current?.weather_code ?? -1;
  if ([71, 73, 75, 77, 85, 86].includes(c)) return 'snow';
  if (flags.haar || c === 45 || c === 48) return 'haar';
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95) return 'rain';
  return null;
}
