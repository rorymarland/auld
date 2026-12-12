<script>
  // values: number[]; band: optional [low, high] shaded as "normal"
  let { values = [], width = 240, height = 54, colour = 'var(--teal)', band = null, fill = true } = $props();

  const geom = $derived.by(() => {
    const v = values.filter((x) => Number.isFinite(x));
    if (v.length < 2) return null;
    const lo = Math.min(...v, ...(band ? [band[0]] : []));
    const hi = Math.max(...v, ...(band ? [band[1]] : []));
    const pad = (hi - lo) * 0.12 || 1;
    const y = (x) => height - 3 - ((x - (lo - pad)) / (hi - lo + 2 * pad)) * (height - 6);
    const step = width / (v.length - 1);
    const pts = v.map((x, i) => [i * step, y(x)]);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    return { line, area: `${line}L${width},${height}L0,${height}Z`, last: pts.at(-1), band: band ? [y(band[1]), y(band[0])] : null };
  });
</script>

{#if geom}
  <svg viewBox="0 0 {width} {height}" {width} {height} class="spark" preserveAspectRatio="none" aria-hidden="true">
    {#if geom.band}
      <rect x="0" y={geom.band[0]} {width} height={Math.max(1, geom.band[1] - geom.band[0])} fill={colour} opacity="0.08" />
    {/if}
    {#if fill}<path d={geom.area} fill={colour} opacity="0.12" />{/if}
    <path d={geom.line} fill="none" stroke={colour} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
    <circle cx={geom.last[0]} cy={geom.last[1]} r="3.5" fill={colour} />
  </svg>
{:else}
  <div class="muted small" style:height="{height}px" style:display="grid" style:place-items="center">No readings yet</div>
{/if}

<style>
  .spark { display: block; width: 100%; height: auto; overflow: visible; }
</style>
