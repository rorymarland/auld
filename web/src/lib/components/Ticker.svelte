<script>
  // A slow marquee of what's on today along the foot of the map.
  let { items = [], onPick = () => {} } = $props();
  const dur = $derived(Math.max(40, items.length * 9));
</script>

<div class="ticker glass" aria-label="What's on today">
  <span class="tag">Today</span>
  <div class="viewport">
    <div class="track" style:animation-duration="{dur}s">
      {#each [0, 1] as copy}
        {#each items as it}
          <button tabindex={copy ? -1 : 0} onclick={() => onPick(it.key)}>{it.text}</button><span class="sep" aria-hidden="true">✦</span>
        {/each}
      {/each}
    </div>
  </div>
</div>

<style>
  .ticker { position: absolute; z-index: 3; left: 16px; right: 72px; bottom: 16px; display: flex; align-items: center; gap: 10px; padding: 6px 6px 6px 8px; border-radius: 999px; overflow: hidden; }
  .tag { background: #db2777; color: #fff; font-weight: 700; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; padding: 4px 10px; border-radius: 999px; flex: none; }
  .viewport { overflow: hidden; flex: 1; mask-image: linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent); }
  .track { display: flex; align-items: center; width: max-content; animation: scroll linear infinite; }
  .track:hover { animation-play-state: paused; }
  button { background: none; border: 0; padding: 2px 4px; cursor: pointer; color: var(--ink); font-size: 0.88rem; white-space: nowrap; }
  button:hover { color: var(--accent); }
  .sep { color: #db2777; margin: 0 10px; font-size: 0.7rem; }
  @keyframes scroll { to { transform: translateX(-50%); } }
  @media (max-width: 860px) { .ticker { display: none; } }
  @media (prefers-reduced-motion: reduce) { .track { animation: none; } }
</style>
