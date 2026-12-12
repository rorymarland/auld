<script>
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { LiveMap } from '#lib/map/engine.js';
  import { onVehicles, live } from '#lib/live.svelte.js';
  import { settings, isDark, mapStyleUrl, toggleFavouriteService } from '#lib/settings.svelte.js';
  import { hm, nextGun, weatherWords, minutes } from '#lib/format.js';
  import StopBoard from '#lib/components/StopBoard.svelte';
  import ServiceBadge from '#lib/components/ServiceBadge.svelte';
  import Sparkline from '#lib/components/Sparkline.svelte';

  let el;
  let map;
  let picked = $state(null);
  let city = $state(null);
  let pulse = $state(null);
  let filter = $state('');
  let view = $state({ zoom: 12 });
  let heritage = $state([]);
  let whisperIdx = $state(0);
  let gunIn = $state('');
  let layers = $state({ trails: true, stops: true, heritage: true, ghosts: true });
  let ghostCount = $state(0);
  let toolsOpen = $state(typeof innerWidth === 'undefined' || innerWidth > 860);

  // replay
  let replay = $state(null); // { trips, duration, from }
  let replayHours = $state(3);
  let replayTime = $state(0);
  let playing = $state(false);
  let speed = $state(120);
  let loadingReplay = $state(false);

  onMount(() => {
    map = new LiveMap(el, {
      theme: isDark() ? 'dark' : 'light',
      styleUrl: mapStyleUrl(),
      center: settings.home ? [settings.home.lon, settings.home.lat] : undefined,
      onPick: (p) => (picked = p),
      onViewChange: (v) => {
        view = v;
        loadHeritage(v);
      },
    });
    const off = onVehicles((d) => map.updateVehicles(d));
    api.get('/vehicles').then((d) => d.vehicles?.length && map.updateVehicles(d)).catch(() => {});
    api.get('/stops').then((s) => map.setStops(s)).catch(() => {});
    const loadGhosts = () => api.get('/ghosts').then((g) => { map.setGhosts(g); ghostCount = g.length; }).catch(() => {});
    const loadCity = () => api.get('/city').then((c) => (city = c)).catch(() => {});
    const loadPulse = () => api.get('/pulse?hours=24').then((p) => (pulse = p)).catch(() => {});
    loadGhosts();
    loadCity();
    loadPulse();
    const timers = [setInterval(loadGhosts, 60000), setInterval(loadCity, 600000), setInterval(loadPulse, 300000)];
    const tick = setInterval(() => {
      const g = nextGun();
      if (g) {
        const m = Math.ceil((g - Date.now()) / 60000);
        gunIn = m <= 90 ? `in ${minutes(m)}` : g.toDateString() === new Date().toDateString() ? 'at 13:00' : 'tomorrow 13:00';
      }
      if (playing && replay) {
        replayTime = (replayTime + speed / 30) % replay.duration;
        map.setReplay({ ...replay, time: replayTime, trail: Math.max(300, speed * 6) });
      }
    }, 33);
    const whisper = setInterval(() => (whisperIdx += 1), 12000);
    const gun = () => map.fireGun();
    window.addEventListener('auld:gun', gun);
    const themeObserver = new MutationObserver(() => map.setTheme(isDark() ? 'dark' : 'light', mapStyleUrl()));
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      off();
      timers.forEach(clearInterval);
      clearInterval(tick);
      clearInterval(whisper);
      window.removeEventListener('auld:gun', gun);
      themeObserver.disconnect();
      map.destroy();
    };
  });

  $effect(() => {
    if (!map) return;
    map.setFavourites(settings.favouriteStops, settings.favouriteServices);
    map.setHome(settings.home);
  });
  $effect(() => {
    settings.mapStyle;
    map?.setTheme(isDark() ? 'dark' : 'light', mapStyleUrl());
  });
  $effect(() => map?.setLayers({ ...layers }));
  $effect(() => map?.setFilter(filter.trim().toUpperCase()));

  let heritageTimer;
  function loadHeritage(v) {
    clearTimeout(heritageTimer);
    if (v.zoom < 15) return;
    heritageTimer = setTimeout(async () => {
      try {
        heritage = await api.get(`/heritage?bbox=${v.bbox.map((x) => x.toFixed(4)).join(',')}`);
        map.setHeritage(heritage);
      } catch {
        /* heritage is a nice-to-have */
      }
    }, 400);
  }

  const whisper = $derived.by(() => {
    if (view.zoom < 15 || !heritage.length) return null;
    const [w, s, e, n] = view.bbox;
    const inView = heritage.filter((h) => h.lon > w && h.lon < e && h.lat > s && h.lat < n);
    return inView.length ? inView[whisperIdx % inView.length] : null;
  });

  async function toggleReplay() {
    if (replay) {
      replay = null;
      playing = false;
      map.setReplay(null);
      return;
    }
    loadingReplay = true;
    try {
      const r = await api.get(`/replay?hours=${replayHours}`);
      replay = { trips: r.trips, duration: Math.max(60, r.to - r.from), from: r.from };
      replayTime = 0;
      playing = true;
      map.setReplay({ ...replay, time: 0, trail: 600 });
    } finally {
      loadingReplay = false;
    }
  }

  function scrub(e) {
    replayTime = +e.target.value;
    map.setReplay({ ...replay, time: replayTime, trail: Math.max(300, speed * 6) });
  }

  const replayClock = $derived(replay ? hm((replay.from + replayTime) * 1000) : '');
  const weather = $derived(city?.weather);
  const flags = $derived(weather?.flags || {});
</script>

<div class="wrap" class:haar={flags.haar} class:frost={flags.frost}>
  <div class="map" bind:this={el}></div>
  {#if flags.haar}<div class="fog" aria-hidden="true"></div>{/if}
  {#if flags.frost}<div class="frost-edge" aria-hidden="true"></div>{/if}

  <section class="hud glass fade-in">
    <div class="title">
      <h2>Auld Reekie, live</h2>
      {#if live.demo}<span class="pill demo" title="Add TRACKER_API_KEY to your .env for real buses">Demo</span>{/if}
    </div>
    <div class="stats">
      <div><strong>{live.count || '…'}</strong> <span class="muted small">{replay ? 'recorded' : 'moving now'}</span></div>
      {#if weather?.current}
        <div title="Feels like {Math.round(weather.current.apparent_temperature)}°C">
          <strong>{Math.round(weather.current.temperature_2m)}°</strong>
          <span class="muted small">{weatherWords(weather.current.weather_code)}{flags.haar ? ' · haar' : ''}</span>
        </div>
      {/if}
      {#if gunIn}<div title="One O’Clock Gun"><strong>💥</strong> <span class="muted small">Gun {gunIn}</span></div>{/if}
    </div>
    {#if pulse?.series?.length > 3}
      <div class="pulse" title="Vehicles in service over the last 24 hours">
        <Sparkline values={pulse.series.map((p) => p.count)} height={34} colour="var(--accent)" />
      </div>
    {/if}
    {#if flags.rainSoon}<div class="note">☂ Rain due {flags.firstRain ? `around ${hm(flags.firstRain)}` : 'soon'}</div>{/if}
    {#if flags.frost}<div class="note frosty">❄ Frosty. Pavements may be icy.</div>{/if}
    {#if live.error}<div class="note">{live.error}</div>{/if}
  </section>

  <button class="tools-toggle glass" onclick={() => (toolsOpen = !toolsOpen)} aria-expanded={toolsOpen}>{toolsOpen ? '✕' : '☰ Layers'}</button>
  {#if toolsOpen}
  <section class="tools glass fade-in">
    <input type="search" placeholder="Spotlight a service, e.g. 23" bind:value={filter} aria-label="Spotlight a service" />
    <div class="chips">
      <button class="chip" class:on={layers.trails} onclick={() => (layers.trails = !layers.trails)}>Trails</button>
      <button class="chip" class:on={layers.stops} onclick={() => (layers.stops = !layers.stops)}>Stops</button>
      <button class="chip" class:on={layers.ghosts} onclick={() => (layers.ghosts = !layers.ghosts)} title="Buses that should be running but aren’t reporting">Ghosts{ghostCount ? ` · ${ghostCount}` : ''}</button>
      <button class="chip" class:on={layers.heritage} onclick={() => (layers.heritage = !layers.heritage)} title="Category A listed buildings (zoom in)">Heritage</button>
      {#if settings.home}<button class="chip" onclick={() => map.flyTo(settings.home.lon, settings.home.lat, 15.5)}>⌂ Home</button>{/if}
    </div>
    <div class="replay-row">
      <button class="btn" class:primary={replay} onclick={toggleReplay} disabled={loadingReplay}>
        {loadingReplay ? 'Loading…' : replay ? 'Back to live' : '⟲ Replay'}
      </button>
      {#if !replay}
        <select bind:value={replayHours} aria-label="Replay window">
          <option value={1}>Last hour</option><option value={3}>Last 3 hours</option><option value={6}>Last 6 hours</option><option value={24}>Last 24 hours</option>
        </select>
      {/if}
    </div>
  </section>
  {/if}

  {#if replay}
    <section class="scrubber glass fade-in">
      <button class="btn icon" onclick={() => (playing = !playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
      <strong class="clock">{replayClock}</strong>
      <input type="range" min="0" max={replay.duration} step="1" value={replayTime} oninput={scrub} aria-label="Replay time" />
      <select bind:value={speed} aria-label="Replay speed">
        <option value={60}>60×</option><option value={120}>120×</option><option value={300}>300×</option><option value={900}>900×</option>
      </select>
      {#if !replay.trips.length}<span class="muted small">Nothing recorded yet. History builds up while Auld runs.</span>{/if}
    </section>
  {/if}

  {#if picked}
    <aside class="side glass fade-in">
      {#if picked.type === 'stop'}
        {#key picked.stop.code}
          <StopBoard stop={picked.stop} onClose={() => (picked = null)} />
        {/key}
      {:else if picked.type === 'vehicle'}
        {@const v = picked.vehicle}
        <header>
          <ServiceBadge service={v.service} mode={v.mode} size="lg" />
          <button class="btn icon ghost" onclick={() => (picked = null)} aria-label="Close">✕</button>
        </header>
        <dl>
          <dt>Fleet</dt><dd>{v.fleet || '—'}</dd>
          <dt>Heading</dt><dd>{v.direction || '—'}</dd>
          <dt>Running</dt><dd>{v.delayS == null ? '—' : Math.abs(v.delayS) < 60 ? 'On time' : v.delayS > 0 ? `${Math.round(v.delayS / 60)} min late` : `${Math.round(-v.delayS / 60)} min early`}</dd>
          <dt>Last fix</dt><dd>{hm(v.updated)}</dd>
        </dl>
        <div class="row">
          <button class="btn" onclick={() => toggleFavouriteService(v.service)}>
            {settings.favouriteServices.includes(v.service.toUpperCase()) ? '★ Favourite' : '☆ Favourite service'}
          </button>
          <button class="btn ghost" onclick={() => (filter = v.service)}>Spotlight</button>
        </div>
      {:else if picked.type === 'ghost'}
        <header><ServiceBadge service={picked.ghost.service} mode={picked.ghost.mode} size="lg" /><button class="btn icon ghost" onclick={() => (picked = null)}>✕</button></header>
        <p><strong>Ghost bus.</strong> A {picked.ghost.service} should be about here by the timetable, but no vehicle is reporting for it. It may be cancelled, or its tracker may be off.</p>
      {:else if picked.type === 'heritage'}
        {@const h = picked.item}
        <header><span class="pill demo">Category A listed</span><button class="btn icon ghost" onclick={() => (picked = null)}>✕</button></header>
        <h3>{h.name}</h3>
        <p class="muted small">{h.title}{h.designated ? ` · listed ${h.designated}` : ''}</p>
        <a href={h.link} target="_blank" rel="noopener">Read the listing at Historic Environment Scotland →</a>
      {/if}
    </aside>
  {/if}

  {#if whisper && !picked}
    {#key whisper.ref}
      <button class="whisper glass fade-in" onclick={() => (picked = { type: 'heritage', item: whisper })}>
        <span class="muted small">Did you know?</span>
        <span><strong>{whisper.name}</strong> is Category A listed{whisper.designated ? `, since ${whisper.designated}` : ''}.</span>
      </button>
    {/key}
  {/if}
</div>

<style>
  .wrap { position: fixed; inset: 0; }
  .map { position: absolute; inset: 0; z-index: 0; }
  .hud, .tools, .side, .scrubber, .whisper, .tools-toggle, .fog, .frost-edge { z-index: 2; }
  .tools-toggle { display: none; position: absolute; padding: 8px 14px; border-radius: 999px; cursor: pointer; color: var(--ink); }
  .hud { position: absolute; top: 76px; left: 16px; width: 300px; padding: 14px 16px; }
  .title { display: flex; align-items: center; justify-content: space-between; }
  .title h2 { font-size: 1.2rem; }
  .stats { display: flex; gap: 16px; margin-top: 10px; flex-wrap: wrap; }
  .stats strong { font-size: 1.25rem; }
  .pulse { margin-top: 10px; }
  .note { margin-top: 8px; font-size: 0.85rem; color: var(--teal); }
  .frosty { color: var(--accent); }
  .tools { position: absolute; top: 76px; right: 16px; width: 290px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
  .tools input { width: 100%; }
  .replay-row { display: flex; gap: 8px; align-items: center; }
  .scrubber { position: absolute; left: 0; right: 0; margin: 0 auto; bottom: 24px; width: min(720px, calc(100vw - 32px)); display: flex; align-items: center; gap: 12px; padding: 10px 14px; flex-wrap: wrap; }
  .scrubber input[type='range'] { flex: 1; accent-color: var(--accent); min-width: 160px; }
  .clock { font-variant-numeric: tabular-nums; min-width: 48px; }
  .side { position: absolute; left: 16px; bottom: 24px; width: 340px; max-height: 60vh; overflow: auto; padding: 16px; }
  .side header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 0 0 12px; }
  dt { color: var(--ink-3); font-size: 0.85rem; }
  dd { margin: 0; font-weight: 550; text-transform: capitalize; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .whisper { position: absolute; right: 16px; bottom: 120px; max-width: 320px; padding: 10px 14px; text-align: left; display: flex; flex-direction: column; gap: 2px; cursor: pointer; color: var(--ink); }

  .fog { position: absolute; inset: 0; pointer-events: none; background:
      radial-gradient(ellipse 60% 40% at 20% 30%, rgba(255,255,255,0.55), transparent 70%),
      radial-gradient(ellipse 50% 35% at 75% 60%, rgba(255,255,255,0.45), transparent 70%),
      radial-gradient(ellipse 70% 30% at 50% 85%, rgba(255,255,255,0.4), transparent 70%);
    animation: drift 40s ease-in-out infinite alternate; mix-blend-mode: screen; }
  :global([data-theme='dark']) .fog { opacity: 0.25; }
  @keyframes drift { from { transform: translateX(-4%) scale(1.05); } to { transform: translateX(4%) scale(1.12); } }
  .frost-edge { position: absolute; inset: 0; pointer-events: none; box-shadow: inset 0 0 120px rgba(170, 210, 255, 0.55); }

  @media (max-width: 860px) {
    .hud { top: 12px; left: 12px; right: 12px; width: auto; }
    .tools { top: auto; bottom: 146px; left: 12px; right: 12px; width: auto; }
    .tools-toggle { display: block; right: 12px; bottom: 96px; }
    .hud .pulse { display: none; }
    .side { left: 12px; right: 12px; width: auto; bottom: 96px; z-index: 5; }
    .whisper { display: none; }
    .scrubber { bottom: 96px; }
  }
</style>
