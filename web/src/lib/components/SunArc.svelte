<script>
  // The day as an arc: sunrise on the left, sunset on the right, the sun
  // where it is now. After dark a small moon travels the lower arc instead.
  import { hm } from '#lib/format.js';
  let { sunrise, sunset, now = new Date(), height = 58 } = $props();

  const W = 280;
  const geo = $derived.by(() => {
    const rise = Date.parse(sunrise);
    const set = Date.parse(sunset);
    const t = now.getTime();
    const day = t >= rise && t <= set;
    const f = day ? (t - rise) / (set - rise) : null;
    const x = (u) => 14 + u * (W - 28);
    const y = (u) => height - 8 - Math.sin(u * Math.PI) * (height - 18);
    let path = '';
    for (let i = 0; i <= 40; i++) path += `${i ? 'L' : 'M'}${x(i / 40).toFixed(1)},${y(i / 40).toFixed(1)}`;
    let done = '';
    if (f !== null) for (let i = 0; i <= 40; i++) if (i / 40 <= f) done += `${i ? 'L' : 'M'}${x(i / 40).toFixed(1)},${y(i / 40).toFixed(1)}`;
    const left = day ? Math.round((set - t) / 60000) : null;
    return { path, done, sun: f !== null ? [x(f), y(f)] : null, left, dayLen: Math.round((set - rise) / 60000) };
  });
</script>

<div class="sunarc">
  <svg viewBox="0 0 {W} {height}" width="100%" {height} aria-hidden="true">
    <defs>
      <linearGradient id="arcg" x1="0" x2="1">
        <stop offset="0" stop-color="#ffb36b" /><stop offset="0.5" stop-color="#ffd25e" /><stop offset="1" stop-color="#ff8a6b" />
      </linearGradient>
      <radialGradient id="sung"><stop offset="0" stop-color="#fff3b0" /><stop offset="0.6" stop-color="#ffc83d" /><stop offset="1" stop-color="#ffc83d" stop-opacity="0" /></radialGradient>
    </defs>
    <line x1="6" x2={W - 6} y1={height - 8} y2={height - 8} stroke="var(--line)" stroke-width="1" />
    <path d={geo.path} fill="none" stroke="var(--line)" stroke-width="2" stroke-dasharray="3 4" />
    {#if geo.done}<path d={geo.done} fill="none" stroke="url(#arcg)" stroke-width="3" stroke-linecap="round" />{/if}
    {#if geo.sun}
      <circle cx={geo.sun[0]} cy={geo.sun[1]} r="14" fill="url(#sung)" class="glow" />
      <circle cx={geo.sun[0]} cy={geo.sun[1]} r="5.5" fill="#ffb21e" stroke="#fff" stroke-width="2" />
    {:else}
      <circle cx={W / 2} cy={height - 20} r="6" fill="#c9cfe8" />
      <circle cx={W / 2 + 3} cy={height - 22} r="5.5" fill="var(--card)" />
    {/if}
  </svg>
  <div class="labels">
    <span>↑ {hm(sunrise)}</span>
    <span class="mid">{geo.left != null ? `${Math.floor(geo.left / 60)}h ${geo.left % 60}m of light left` : `${Math.floor(geo.dayLen / 60)}h ${geo.dayLen % 60}m of daylight`}</span>
    <span>↓ {hm(sunset)}</span>
  </div>
</div>

<style>
  .sunarc { margin-top: 10px; }
  svg { display: block; overflow: visible; }
  .glow { animation: glow 3s ease-in-out infinite; transform-origin: center; transform-box: fill-box; }
  @keyframes glow { 50% { opacity: 0.55; transform: scale(1.25); } }
  .labels { display: flex; justify-content: space-between; font-size: 0.74rem; color: var(--ink-3); margin-top: -2px; }
  .mid { color: var(--ink-2); }
</style>
