<script>
  // Festival bunting strung across the top of the screen in August.
  import { onMount } from 'svelte';

  const COLOURS = ['#e4007c', '#ffb703', '#00a6a6', '#7b2cbf', '#ff5d2e', '#2a9d8f', '#f72585'];
  let width = $state(1200);
  const sag = 26;
  const yAt = (x) => 4 + sag * 4 * (x / width) * (1 - x / width);
  const flags = $derived.by(() => {
    const out = [];
    const step = width < 600 ? 34 : 44;
    for (let x = step / 2, i = 0; x < width; x += step, i++) {
      // tilt each pennant to follow the string
      const slope = (yAt(x + 1) - yAt(x - 1)) / 2;
      out.push({ x, y: yAt(x), rot: (Math.atan(slope) * 180) / Math.PI, c: COLOURS[i % COLOURS.length], d: (i % 5) * 0.35 });
    }
    return out;
  });
  const string = $derived(`M0 ${yAt(0)} Q ${width / 2} ${4 + sag * 2} ${width} ${yAt(width)}`);

  onMount(() => {
    const r = () => (width = innerWidth);
    r();
    addEventListener('resize', r);
    return () => removeEventListener('resize', r);
  });
</script>

<svg class="bunting" viewBox="0 0 {width} 70" width={width} height="70" aria-hidden="true">
  <path d={string} fill="none" stroke="rgba(60,40,70,0.45)" stroke-width="1.2" />
  {#each flags as f}
    <g transform="translate({f.x} {f.y}) rotate({f.rot})">
      <polygon class="flag" style="animation-delay:-{f.d}s" points="-12,0 12,0 0,22" fill={f.c} />
    </g>
  {/each}
</svg>

<style>
  .bunting {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 29;
    pointer-events: none;
    filter: drop-shadow(0 2px 2px rgba(0, 0, 0, 0.12));
  }
  .flag {
    transform-origin: 0 0;
    animation: sway 3.2s ease-in-out infinite alternate;
  }
  @keyframes sway {
    from { transform: rotate(-6deg); }
    to { transform: rotate(6deg); }
  }
  @media (prefers-reduced-motion: reduce) {
    .flag { animation: none; }
  }
</style>
