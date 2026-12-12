// Leave-time maths: when do you need to walk out of the door?

import { walkMinutes } from './geo.js';

export function leaveInfo(departure, stop, settings, now = Date.now()) {
  const walk = stop?.lat != null && settings.home ? walkMinutes(settings.home, stop, settings.walkSpeedKmh) : null;
  if (walk == null || !departure.expected) return { walkMin: walk, leaveAt: null, leaveInMin: null, state: 'unknown' };
  const leaveAt = Date.parse(departure.expected) - (walk + (settings.bufferMin || 0)) * 60000;
  const leaveInMin = Math.floor((leaveAt - now) / 60000);
  const state = leaveInMin < 0 ? 'missed' : leaveInMin <= 1 ? 'go' : leaveInMin <= 5 ? 'soon' : 'later';
  return { walkMin: walk, leaveAt: new Date(leaveAt).toISOString(), leaveInMin, state };
}

export function annotateBoard(board, stop, settings, now = Date.now()) {
  return {
    ...board,
    walkMin: stop?.lat != null && settings.home ? walkMinutes(settings.home, stop, settings.walkSpeedKmh) : null,
    departures: (board.departures || []).map((d) => ({ ...d, leave: leaveInfo(d, stop, settings, now) })),
  };
}
