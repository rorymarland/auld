// The city soundscape lives at app level, so it keeps playing as you move
// between pages. The Live map lends it the current view (notes follow what's
// on screen); elsewhere it listens to the whole city.

import { soundscape } from './sound.js';
import { onVehicles } from './live.svelte.js';
import { settings, saveSoon } from './settings.svelte.js';

export const music = $state({ on: false, resumable: false });

const CITY = { bbox: [-3.34, 55.885, -3.04, 55.995] };
let viewFn = null;
let last = null;
const KEY = 'auld.music.on';

export function setMusicView(fn) {
  viewFn = fn;
}

const remember = (on) => {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* storage can be unavailable */
  }
};

export async function startMusic() {
  soundscape.setStyle(settings.music?.style || 'drift');
  soundscape.setVolume(settings.music?.volume ?? 0.6);
  await soundscape.start();
  music.on = true;
  music.resumable = false;
  remember(true);
  if (last) soundscape.play(last, viewFn?.() || CITY);
}

export function stopMusic() {
  soundscape.stop();
  music.on = false;
  remember(false);
}

export const toggleMusic = () => (music.on ? stopMusic() : startMusic());

export function setMusicStyle(style) {
  saveSoon('music', { style });
  soundscape.setStyle(style);
  if (music.on && last) soundscape.play(last, viewFn?.() || CITY);
}

export function setMusicVolume(volume) {
  saveSoon('music', { volume });
  soundscape.setVolume(volume);
}

// Called once from the layout.
export function initMusic() {
  window.auldSound = soundscape; // handy for poking from the console
  const off = onVehicles((d) => {
    last = d;
    if (music.on) soundscape.play(d, viewFn?.() || CITY);
  });
  // Browsers won't start audio by themselves after a reload, so if it was
  // playing last time, pick it back up on the first tap or key press.
  let wanted = false;
  try {
    wanted = localStorage.getItem(KEY) === '1';
  } catch {
    /* ignore */
  }
  const resume = (e) => {
    window.removeEventListener('pointerdown', resume, true);
    window.removeEventListener('keydown', resume, true);
    // a tap on the player itself is handled by the player
    if (e?.target?.closest?.('[data-music]')) return;
    if (music.resumable && !music.on) startMusic();
  };
  if (wanted) {
    music.resumable = true;
    window.addEventListener('pointerdown', resume, true);
    window.addEventListener('keydown', resume, true);
  }
  return () => {
    off();
    window.removeEventListener('pointerdown', resume, true);
    window.removeEventListener('keydown', resume, true);
  };
}
