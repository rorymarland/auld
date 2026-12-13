<script>
  // One split-flap character. When the target changes, it clatters through
  // the drum in order until it lands, like the real boards at Waverley.
  import { onDestroy } from 'svelte';

  const DRUM = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:.-&/\'()+';
  let { char = ' ', delay = 0, speed = 38 } = $props();

  let shown = $state(' ');
  let prev = $state(' ');
  let flipping = $state(0);
  let timer;

  const norm = (c) => {
    const u = String(c || ' ').toUpperCase();
    return DRUM.includes(u) ? u : ' ';
  };

  function step() {
    const target = norm(char);
    if (shown === target) return;
    const i = DRUM.indexOf(shown);
    prev = shown;
    shown = DRUM[(i + 1) % DRUM.length];
    flipping += 1;
    timer = setTimeout(step, speed);
  }

  $effect(() => {
    norm(char);
    clearTimeout(timer);
    timer = setTimeout(step, delay);
  });

  onDestroy(() => clearTimeout(timer));
</script>

<span class="flap" aria-hidden="true">
  <span class="half top"><span>{shown}</span></span>
  <span class="half bottom"><span>{shown}</span></span>
  {#key flipping}
    <span class="half top falling"><span>{prev}</span></span>
  {/key}
</span>

<style>
  .flap { position: relative; display: inline-block; width: 0.78em; height: 1.18em; margin: 0 0.035em; perspective: 300px; font-family: 'SF Mono', ui-monospace, Menlo, Consolas, monospace; font-weight: 700; line-height: 1.18em; text-align: center; color: #f6f1e3; }
  .half { position: absolute; left: 0; right: 0; height: 50%; overflow: hidden; background: linear-gradient(#27272b, #1c1c20); }
  .half span { display: block; height: 200%; }
  .top { top: 0; border-radius: 0.12em 0.12em 0 0; border-bottom: 1px solid #0c0c0e; }
  .bottom { bottom: 0; border-radius: 0 0 0.12em 0.12em; background: linear-gradient(#1f1f23, #26262b); }
  .bottom span { transform: translateY(-50%); }
  .falling { transform-origin: bottom; animation: fall 0.09s ease-in forwards; z-index: 2; backface-visibility: hidden; }
  @keyframes fall { from { transform: rotateX(0); } to { transform: rotateX(-90deg); filter: brightness(0.6); } }
  @media (prefers-reduced-motion: reduce) { .falling { display: none; } }
</style>
