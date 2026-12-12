// A calm, legible palette for service numbers. Deterministic per service so
// the 23 is always the same colour. Trams get their own signature colour.

const PALETTE = [
  [124, 58, 237], [219, 39, 119], [234, 88, 12], [22, 163, 74], [8, 145, 178], [37, 99, 235],
  [202, 138, 4], [190, 18, 60], [13, 148, 136], [147, 51, 234], [101, 163, 13], [79, 70, 229],
  [225, 29, 72], [3, 105, 161], [180, 83, 9], [5, 150, 105],
];

export const TRAM = [190, 30, 45];

export function serviceColour(service, mode) {
  if (mode === 'tram') return TRAM;
  let h = 0;
  for (const ch of String(service)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export const css = (rgb, a = 1) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
