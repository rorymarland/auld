<script>
  import '../app.css';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { settings, loadSettings, applyTheme } from '#lib/settings.svelte.js';
  import { live, connectLive } from '#lib/live.svelte.js';
  import GunWatch from '#lib/components/GunWatch.svelte';
  import Palette from '#lib/components/Palette.svelte';
  import Bunting from '#lib/components/Bunting.svelte';
  import MusicPlayer from '#lib/components/MusicPlayer.svelte';
  import { initMusic } from '#lib/music.svelte.js';
  import { isFestival } from '#lib/season.js';

  let { children } = $props();
  let failed = $state(false);
  let paletteOpen = $state(false);
  const kiosk = $derived(page.url.pathname.startsWith('/board'));
  // August is festival month: bunting and a brighter accent. ?season=festival previews it.
  const festival = $derived(page.url.searchParams.get('season') === 'festival' || (page.url.searchParams.get('season') !== 'off' && isFestival()));
  $effect(() => {
    if (festival) document.documentElement.dataset.season = 'festival';
    else delete document.documentElement.dataset.season;
  });

  const tabs = [
    { href: '/', label: 'Live', icon: 'M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z' },
    { href: '/events', label: 'Events', icon: 'M8 2v3M16 2v3M3.5 9h17M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z' },
    { href: '/for-you', label: 'For You', icon: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z' },
    { href: '/city', label: 'City', icon: 'M3 21h18M5 21V10l4-3 4 3v11M13 21V6l3-3 3 3v15M8 13h2M8 17h2M15 9h2M15 13h2M15 17h2' },
    { href: '/settings', label: 'Settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' },
  ];

  onMount(() => {
    loadSettings().catch(() => (failed = true));
    connectLive();
    const offMusic = initMusic();
    api.get('/status').then((s) => { live.demo = s.demo; if (!live.count) live.count = s.vehicles; }).catch(() => {});
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => {
      mq.removeEventListener('change', applyTheme);
      offMusic();
    };
  });

  const isActive = (href) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
</script>

{#if festival && !kiosk}<Bunting />{/if}

{#if !kiosk}
<nav class="nav glass" aria-label="Main">
  <a class="brand" href="/" aria-label="Auld home">
    <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M3 27h26v2H3zM5 27V15h3v-3h2v3h2v-5h2V7h4v3h2v5h2v-3h2v3h3v12h-6v-5a3 3 0 0 0-6 0v5z" /></svg>
    <span>Auld</span>
  </a>
  <div class="tabs">
    {#each tabs as t}
      <a href={t.href} class:active={isActive(t.href)} aria-current={isActive(t.href) ? 'page' : undefined}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={t.icon} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg>
        <span>{t.label === 'For You' && settings.name ? `For ${settings.name}` : t.label}</span>
      </a>
    {/each}
  </div>
  <button class="search" onclick={() => (paletteOpen = true)} aria-label="Search (⌘K)" title="Search (⌘K)">
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M20 20l-3.5-3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
    <kbd>⌘K</kbd>
  </button>
  <MusicPlayer />
  <div class="status">
    {#if live.demo}
      <span class="pill demo" title="Add TRACKER_API_KEY to see real buses"><span class="dot"></span>Demo buses</span>
    {:else if live.count}
      <span class="pill live"><span class="dot beat"></span>{live.count} live</span>
    {/if}
  </div>
</nav>
{/if}

{#if !kiosk && page.url.pathname !== '/'}<div class="veil" aria-hidden="true"></div>{/if}

<Palette bind:open={paletteOpen} />

{#if failed}
  <div class="offline">Can’t reach the Auld server. Is the container running?</div>
{/if}

<main class:full={page.url.pathname === '/' || kiosk}>
  {@render children()}
</main>

<GunWatch />

<style>
  .nav { position: fixed; z-index: 30; left: 50%; transform: translateX(-50%); top: 12px; display: flex; align-items: center; gap: 10px; padding: 6px 8px 6px 14px; width: max-content; max-width: calc(100vw - 20px); border-radius: 999px; }
  .brand { display: flex; align-items: center; gap: 8px; color: var(--ink); font-family: var(--display); font-weight: 700; font-size: 1.2rem; text-decoration: none; padding-right: 6px; }
  .brand svg { color: var(--accent); }
  .tabs { display: flex; gap: 2px; }
  .tabs a { display: flex; align-items: center; gap: 7px; padding: 8px 13px; border-radius: 999px; color: var(--ink-2); font-size: 0.92rem; text-decoration: none; transition: background 0.25s var(--ease), color 0.25s; }
  .tabs a:hover { background: var(--bg-2); color: var(--ink); }
  .tabs a.active { background: var(--accent); color: #fff; }
  .status { padding: 0 6px; }
  .search { display: flex; align-items: center; gap: 6px; border: 1px solid var(--line); background: var(--bg-2); color: var(--ink-2); padding: 6px 10px; border-radius: 999px; cursor: pointer; }
  .search:hover { border-color: var(--accent); color: var(--accent); }
  .search kbd { font-family: inherit; font-size: 0.72rem; color: var(--ink-3); }
  .nav { border: 1px solid transparent; background: linear-gradient(var(--glass), var(--glass)) padding-box, linear-gradient(120deg, rgba(109, 63, 166, 0.45), rgba(219, 39, 119, 0.3), rgba(15, 124, 134, 0.4)) border-box; }
  main { padding-top: 70px; }
  /* scrolled content fades out behind the floating menu instead of showing through */
  .veil { position: fixed; z-index: 25; left: 0; right: 0; top: 0; height: 74px; pointer-events: none;
    background: linear-gradient(var(--bg) 0, var(--bg) 62px, color-mix(in srgb, var(--bg) 0%, transparent)); }
  main.full { padding-top: 0; }
  .offline { position: fixed; top: 70px; left: 50%; transform: translateX(-50%); z-index: 40; background: var(--bad); color: #fff; padding: 8px 14px; border-radius: 999px; font-size: 0.9rem; }

  @media (max-width: 860px) {
    .nav { top: auto; bottom: calc(10px + env(safe-area-inset-bottom)); padding: 6px; }
    .brand, .status, .search kbd { display: none; }
    .search { padding: 6px 9px; }
    .tabs a { flex-direction: column; gap: 2px; padding: 6px 10px; font-size: 0.68rem; }
    main { padding-top: 0; }
    .veil { top: auto; bottom: 0; height: calc(84px + env(safe-area-inset-bottom)); background: linear-gradient(to top, var(--bg) 0, var(--bg) 70%, color-mix(in srgb, var(--bg) 0%, transparent)); }
  }
</style>
