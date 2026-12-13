<script>
  // The soundscape's home in the menu bar: on/off, style and volume, on every page.
  import { music, toggleMusic, setMusicStyle, setMusicVolume, startMusic } from '#lib/music.svelte.js';
  import { STYLES } from '#lib/sound.js';
  import { settings } from '#lib/settings.svelte.js';

  let open = $state(false);
  let el;

  $effect(() => {
    if (!open) return;
    const close = (e) => !el?.contains(e.target) && (open = false);
    const esc = (e) => e.key === 'Escape' && (open = false);
    setTimeout(() => window.addEventListener('pointerdown', close), 0);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  });

  async function pick(k) {
    setMusicStyle(k);
    if (!music.on) await startMusic();
  }
</script>

<div class="player" bind:this={el} data-music>
  <button class="ear" class:on={music.on} class:waiting={music.resumable && !music.on} onclick={() => (open = !open)}
    aria-expanded={open} aria-label="City soundscape" title={music.resumable && !music.on ? 'Tap to resume the soundscape' : 'City soundscape'}>
    {#if music.on}
      <span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
    {:else}
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 18V5l11-2v13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" /><circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="1.8" /><circle cx="17" cy="16" r="3" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
    {/if}
  </button>
  {#if open}
    <div class="pop glass fade-in" role="dialog" aria-label="Soundscape">
      <div class="top">
        <div>
          <strong>Listen to the city</strong>
          <div class="muted small">Every moving bus and tram plays a note.</div>
        </div>
        <button class="btn" class:primary={music.on} onclick={toggleMusic}>{music.on ? '❚❚ Pause' : '▶ Play'}</button>
      </div>
      <div class="styles">
        {#each Object.entries(STYLES) as [k, s]}
          <button class="style" class:on={(settings.music?.style || 'drift') === k} onclick={() => pick(k)}>
            <span>{s.label}</span><small>{s.blurb}</small>
          </button>
        {/each}
      </div>
      <label class="vol"><span class="small muted">Volume</span>
        <input type="range" min="0" max="1" step="0.05" value={settings.music?.volume ?? 0.6} oninput={(e) => setMusicVolume(+e.currentTarget.value)} aria-label="Volume" />
      </label>
    </div>
  {/if}
</div>

<style>
  .player { position: relative; }
  .ear { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; border: 1px solid var(--line); background: var(--bg-2); color: var(--ink-2); cursor: pointer; }
  .ear:hover { color: var(--accent); border-color: var(--accent); }
  .ear.on { background: var(--accent); color: #fff; border-color: var(--accent); }
  .ear.waiting { animation: nudge 1.8s ease-in-out infinite; color: var(--accent); }
  @keyframes nudge { 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--accent) 25%, transparent); } }
  .eq { display: flex; gap: 2px; align-items: end; height: 14px; }
  .eq i { width: 3px; background: currentColor; border-radius: 2px; animation: bar 0.9s ease-in-out infinite alternate; }
  .eq i:nth-child(2) { animation-delay: -0.3s; }
  .eq i:nth-child(3) { animation-delay: -0.6s; }
  @keyframes bar { from { height: 3px; } to { height: 14px; } }
  .pop { position: absolute; right: 0; top: calc(100% + 10px); width: 330px; padding: 14px; border-radius: 16px; z-index: 50; }
  .top { display: flex; gap: 10px; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  .styles { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .style { text-align: left; border: 1px solid var(--line); background: var(--bg); border-radius: 12px; padding: 8px 10px; cursor: pointer; color: var(--ink); display: flex; flex-direction: column; gap: 2px; }
  .style small { color: var(--ink-3); font-size: 0.72rem; line-height: 1.25; }
  .style.on { border-color: var(--accent); background: var(--accent-soft); }
  .vol { display: flex; align-items: center; gap: 10px; margin-top: 12px; }
  .vol input { flex: 1; accent-color: var(--accent); }
  @media (max-width: 860px) {
    .pop { top: auto; bottom: calc(100% + 12px); right: -60px; width: min(330px, calc(100vw - 20px)); }
  }
  @media (prefers-reduced-motion: reduce) { .eq i, .ear.waiting { animation: none; } }
</style>
