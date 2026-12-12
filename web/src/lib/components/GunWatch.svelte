<script>
  // The One O'Clock Gun fires from Edinburgh Castle at 13:00 (not on Sundays,
  // Christmas Day or Good Friday). Auld fires with it. Add ?gun to any URL to
  // see it now.
  import { onMount } from 'svelte';
  import { nextGun } from '#lib/format.js';

  let show = $state(false);

  function fire() {
    show = true;
    window.dispatchEvent(new CustomEvent('auld:gun'));
    setTimeout(() => (show = false), 5200);
  }

  onMount(() => {
    if (new URLSearchParams(location.search).has('gun')) setTimeout(fire, 1200);
    let target = nextGun();
    const id = setInterval(() => {
      if (target && Date.now() >= target.getTime()) {
        if (Date.now() - target.getTime() < 60000) fire();
        target = nextGun(new Date(Date.now() + 1000));
      }
    }, 1000);
    return () => clearInterval(id);
  });
</script>

{#if show}
  <div class="gun glass" role="status">
    <svg viewBox="0 0 64 32" width="64" height="32" aria-hidden="true">
      <g class="cannon"><rect x="14" y="10" width="34" height="9" rx="4" fill="currentColor" /><circle cx="22" cy="22" r="7" fill="none" stroke="currentColor" stroke-width="3" /></g>
      <circle class="puff p1" cx="52" cy="14" r="5" /><circle class="puff p2" cx="56" cy="11" r="4" /><circle class="puff p3" cx="58" cy="17" r="3" />
    </svg>
    <div><strong>BOOM.</strong> <span class="muted">One O’Clock Gun, Edinburgh Castle</span></div>
  </div>
{/if}

<style>
  .gun { position: fixed; z-index: 50; left: 50%; top: 84px; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 10px 18px 10px 12px; animation: drop 0.6s var(--ease) both, leave 0.5s 4.7s var(--ease) both; color: var(--ink); }
  .cannon { color: var(--ink-2); animation: recoil 0.5s 0.15s var(--ease); transform-origin: 30px 16px; }
  .puff { fill: var(--ink-3); opacity: 0; animation: puff 2.2s 0.2s var(--ease) both; }
  .p2 { animation-delay: 0.3s; }
  .p3 { animation-delay: 0.4s; }
  @keyframes drop { from { opacity: 0; transform: translate(-50%, -16px) scale(0.96); } to { opacity: 1; transform: translate(-50%, 0); } }
  @keyframes leave { to { opacity: 0; transform: translate(-50%, -10px); } }
  @keyframes recoil { 30% { transform: translateX(-5px); } }
  @keyframes puff { 0% { opacity: 0.9; transform: scale(0.4); } 100% { opacity: 0; transform: scale(2.4) translate(6px, -4px); } }
  @media (max-width: 860px) { .gun { top: 16px; } }
</style>
