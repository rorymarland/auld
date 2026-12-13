<script>
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { api } from '#lib/api.js';
  import { LiveMap, COLOUR_MODES } from '#lib/map/engine.js';
  import { onVehicles, live } from '#lib/live.svelte.js';
  import { settings, isDark, mapStyleUrl, toggleFavouriteService } from '#lib/settings.svelte.js';
  import Atmosphere from '#lib/components/Atmosphere.svelte';
  import { hogmanay, weatherMode } from '#lib/season.js';
  import { hm, nextGun, weatherWords, minutes, when } from '#lib/format.js';
  import { sunAltitude, skyPhase, phaseLabel } from '#lib/sky.js';
  import { soundscape } from '#lib/sound.js';
  import { css } from '#lib/map/colours.js';
  import StopBoard from '#lib/components/StopBoard.svelte';
  import ServiceBadge from '#lib/components/ServiceBadge.svelte';
  import Sparkline from '#lib/components/Sparkline.svelte';
  import SunArc from '#lib/components/SunArc.svelte';
  import Ticker from '#lib/components/Ticker.svelte';

  let el;
  let map;
  let mapGl = $state(null); // the MapLibre map, for overlays
  let themeDark = $state(false);
  let picked = $state(null);
  let city = $state(null);
  let pulse = $state(null);
  let filter = $state('');
  let view = $state({ zoom: 12, pitch: 0 });
  let heritage = $state([]);
  let todaysEvents = $state([]);
  let whisperIdx = $state(0);
  let now = $state(new Date());
  let layers = $state({ trails: true, stops: true, heritage: true, ghosts: true, events: true, rings: true, bunching: true });
  let ghostCount = $state(0);
  let bunchCount = $state(0);
  let colourMode = $state('service');
  let skyOn = $state(true);
  let threeD = $state(false);
  let orbit = $state(false);
  let following = $state(null);
  let radarOn = $state(false);
  let radarTime = $state(null);
  let radarData = null;
  let listening = $state(false);
  let volume = $state(0.6);
  let toolsOpen = $state(typeof innerWidth === 'undefined' || innerWidth > 860);
  let lastVehicles = null;

  // replay
  let replay = $state(null);
  let replayHours = $state(3);
  let replayTime = $state(0);
  let playing = $state(false);
  let speed = $state(120);
  let loadingReplay = $state(false);

  const home = () => settings.home || { lat: 55.9533, lon: -3.1883 };
  // ?sky=night (or dusk, twilight, golden, day) previews the lighting
  const SKY_PREVIEW = { night: -15, dusk: -8, twilight: -3, golden: 3, day: 30 };
  const sky = $derived(skyPhase(SKY_PREVIEW[page.url.searchParams.get('sky')] ?? sunAltitude(now, home().lat, home().lon)));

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
      onFollowEnd: () => (following = null),
    });
    view = map.view();
    window.auldMap = map; // handy for poking from the console
    const off = onVehicles((d) => {
      map.updateVehicles(d);
      lastVehicles = d;
      bunchCount = d.bunches?.length || 0;
      soundscape.play(d, map.view());
    });
    // trails straight away, from the server's last few minutes
    api.get('/recent').then((r) => map.seedTrails(r)).catch(() => {}).finally(() =>
      api.get('/vehicles').then((d) => {
        if (d.vehicles?.length) {
          map.updateVehicles(d);
          lastVehicles = d;
          bunchCount = d.bunches?.length || 0;
        }
      }).catch(() => {}),
    );
    api.get('/stops').then((s) => map.setStops(s)).catch(() => {});
    api.get('/routes').then((r) => r?.services && map.setRoutes(r)).catch(() => {});
    const loadGhosts = () => api.get('/ghosts').then((g) => { map.setGhosts(g); ghostCount = g.length; }).catch(() => {});
    const loadCity = () => api.get('/city').then((c) => (city = c)).catch(() => {});
    const loadPulse = () => api.get('/pulse?hours=24').then((p) => (pulse = p)).catch(() => {});
    const loadEvents = () => api.get('/events?when=today&limit=150').then((r) => { todaysEvents = r.events; map.setEvents(r.events); }).catch(() => {});
    loadGhosts();
    loadCity();
    loadPulse();
    loadEvents();
    const timers = [setInterval(loadGhosts, 60000), setInterval(loadCity, 600000), setInterval(loadPulse, 300000), setInterval(loadEvents, 1800000)];
    const tick = setInterval(() => {
      if (playing && replay) {
        replayTime = (replayTime + speed / 30) % replay.duration;
        map.setReplay({ ...replay, time: replayTime, trail: Math.max(300, speed * 6) });
      }
      radarTime = map.radarFrame;
    }, 33);
    const clock = setInterval(() => (now = new Date()), 1000);
    const whisper = setInterval(() => (whisperIdx += 1), 12000);
    const gun = () => map.fireGun();
    window.addEventListener('auld:gun', gun);
    mapGl = map.map;
    themeDark = isDark();
    const themeObserver = new MutationObserver(() => {
      themeDark = isDark();
      map.setTheme(isDark() ? 'dark' : 'light', mapStyleUrl());
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      off();
      timers.forEach(clearInterval);
      clearInterval(tick);
      clearInterval(clock);
      clearInterval(whisper);
      window.removeEventListener('auld:gun', gun);
      themeObserver.disconnect();
      soundscape.stop();
      map.destroy();
    };
  });

  $effect(() => {
    if (!map) return;
    map.setFavourites(settings.favouriteStops, settings.favouriteServices);
    map.setHome(settings.home, settings.walkSpeedKmh);
  });
  $effect(() => {
    settings.mapStyle;
    map?.setTheme(isDark() ? 'dark' : 'light', mapStyleUrl());
  });
  $effect(() => map?.setLayers({ ...layers }));
  $effect(() => map?.setFilter(filter.trim().toUpperCase()));
  $effect(() => map?.setColourMode(colourMode));
  $effect(() => map?.setNight(skyOn ? sky.night : 0));
  $effect(() => map?.setTint(skyOn ? sky.tint : null));
  $effect(() => {
    soundscape.setWeather({ raining: (city?.weather?.current?.precipitation || 0) > 0.05, night: sky.night });
  });

  // deep links from the command palette and elsewhere
  $effect(() => {
    const q = page.url.searchParams;
    if (!map) return;
    const go = async () => {
      if (q.get('service')) filter = q.get('service');
      if (q.get('focus')) {
        const [lat, lon] = q.get('focus').split(',').map(Number);
        if (Number.isFinite(lat)) map.flyTo(lon, lat, 15.6);
      }
      if (q.get('stop')) {
        const stops = await api.get('/stops').catch(() => []);
        const s = stops.find((x) => x.code === q.get('stop'));
        if (s) {
          map.flyTo(s.lon, s.lat, 16);
          picked = { type: 'stop', stop: s };
        }
      }
      if (q.get('event')) {
        const key = q.get('event');
        let ev = todaysEvents.find((e) => e.key === key);
        if (!ev) ev = (await api.get('/events?when=month&limit=500').catch(() => ({ events: [] }))).events.find((e) => e.key === key);
        if (ev) {
          if (ev.lat != null) map.flyTo(ev.lon, ev.lat, 15.8);
          picked = { type: 'event', event: ev };
        }
      }
      if (q.has('radar')) toggleRadar(true);
      if (q.has('3d')) toggle3D(true);
      if (q.get('follow')) setTimeout(() => followSomething(q.get('follow')), 1500);
    };
    go();
  });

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

  function toggle3D(force) {
    threeD = typeof force === 'boolean' ? force : !threeD;
    if (!threeD) orbit = false;
    map.setOrbit(false);
    map.set3D(threeD);
  }
  function toggleOrbit() {
    orbit = !orbit;
    if (orbit) threeD = true;
    map.setOrbit(orbit);
  }

  async function toggleRadar(force) {
    radarOn = typeof force === 'boolean' ? force : !radarOn;
    if (radarOn && !radarData) {
      radarData = await api.get('/radar').catch(() => null);
      if (!radarData?.frames?.length) {
        radarOn = false;
        return;
      }
      map.setRadar(radarData, true);
    } else map.setRadar(null, radarOn);
  }

  async function toggleListen() {
    listening = !listening;
    if (listening) {
      await soundscape.start();
      if (lastVehicles) soundscape.play(lastVehicles, map.view());
    } else soundscape.stop();
  }
  $effect(() => soundscape.setVolume(volume));

  function startFollow(id, v) {
    following = { id, service: v.service, mode: v.mode };
    picked = null;
    threeD = true;
    map.follow(id);
  }
  function stopFollow() {
    following = null;
    map.follow(null);
    map.set3D(false);
    threeD = false;
  }
  function followSomething(kind) {
    const list = lastVehicles?.vehicles || [];
    const pool = kind === 'tram' ? list.filter((v) => v.mode === 'tram') : list.filter((v) => !kind || kind === 'any' || v.service === kind);
    const v = pool[Math.floor(Math.random() * pool.length)];
    if (v) startFollow(v.id, v);
  }

  const replayClock = $derived(replay ? hm((replay.from + replayTime) * 1000) : '');
  const weather = $derived(city?.weather);
  const flags = $derived(weather?.flags || {});
  // ?weather=snow|rain|haar|clear and ?fireworks preview the flourishes
  const weatherPreview = $derived(page.url.searchParams.get('weather'));
  const atmo = $derived(weatherPreview ? (weatherPreview === 'clear' ? null : weatherPreview) : weatherMode(weather, flags));
  const hog = $derived(hogmanay(now));
  const fireworksOn = $derived(page.url.searchParams.has('fireworks') || hog.fireworks);
  const countdownText = $derived.by(() => {
    const c = hog.countdown;
    if (c == null) return '';
    const hh = Math.floor(c / 3600), mm = Math.floor((c % 3600) / 60), ss = c % 60;
    return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
  });
  const legend = $derived(COLOUR_MODES[colourMode].legend);
  const dateText = $derived(now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/London' }));
  const clockText = $derived(now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }));
  const secText = $derived(String(now.getSeconds()).padStart(2, '0'));
  const gunIn = $derived.by(() => {
    const g = nextGun(now);
    if (!g) return '';
    const m = Math.ceil((g - now) / 60000);
    return m <= 90 ? `in ${minutes(m)}` : g.toDateString() === now.toDateString() ? 'at 13:00' : 'tomorrow 13:00';
  });
  const tickerItems = $derived(
    todaysEvents
      .filter((e) => Date.parse(e.start) > Date.now() - 3600e3)
      .slice(0, 14)
      .map((e) => ({ text: `${hm(e.start)} ${e.title}${e.venue ? ` · ${e.venue}` : ''}`, key: e.key })),
  );
</script>

<div class="wrap">
  <div class="map" bind:this={el}></div>
  <Atmosphere map={mapGl} mode={atmo} windKmh={weather?.current?.wind_speed_10m ?? 10} windFrom={weather?.current?.wind_direction_10m ?? 70} fireworks={fireworksOn} dark={themeDark} />
  {#if fireworksOn && (hog.fireworks || page.url.searchParams.has('fireworks'))}
    <div class="bliadhna" aria-live="polite"><span>Bliadhna Mhath Ùr</span><small>Happy New Year from Auld</small></div>
  {/if}
  {#if flags.frost}<div class="frost-edge" aria-hidden="true"></div>{/if}

  {#if !following}
    <section class="hud glass fade-in">
      <div class="time-row">
        <div class="clock"><span>{clockText}</span><small>{secText}</small></div>
        <div class="right">
          {#if live.demo}<span class="pill demo" title="Add TRACKER_API_KEY to your .env for real buses">Demo</span>{/if}
          {#if countdownText}<span class="pill hogmanay" title="Midnight on Hogmanay">Bells in {countdownText}</span>{/if}
          <span class="pill sky-pill {sky.name}">{phaseLabel[sky.name]}</span>
        </div>
      </div>
      <div class="date muted">{dateText}</div>
      <div class="stats">
        <div class="stat"><strong class="num">{live.count || '…'}</strong><span>{replay ? 'recorded' : 'moving'}</span></div>
        {#if weather?.current}
          <div class="stat" title="Feels like {Math.round(weather.current.apparent_temperature)}°C">
            <strong class="num">{Math.round(weather.current.temperature_2m)}°</strong>
            <span>{weatherWords(weather.current.weather_code)}{flags.haar ? ' · haar' : ''}</span>
          </div>
        {/if}
        {#if bunchCount}<div class="stat warn" title="Same service, same direction, close together"><strong class="num">{bunchCount}</strong><span>bunched</span></div>{/if}
      </div>
      {#if weather?.daily?.sunrise}
        <SunArc sunrise={weather.daily.sunrise[0]} sunset={weather.daily.sunset[0]} {now} />
      {/if}
      {#if pulse?.series?.length > 3}
        <div class="pulse" title="Vehicles in service over the last 24 hours"><Sparkline values={pulse.series.map((p) => p.count)} height={30} colour="var(--accent)" /></div>
      {/if}
      <div class="notes">
        {#if gunIn}<span title="One O’Clock Gun">💥 Gun {gunIn}</span>{/if}
        {#if flags.rainSoon}<span>☂ Rain due {flags.firstRain ? `around ${hm(flags.firstRain)}` : 'soon'}</span>{/if}
        {#if flags.frost}<span>❄ Icy pavements</span>{/if}
        {#if radarOn && radarTime}<span>📡 Radar {hm(radarTime)}</span>{/if}
        {#if live.error}<span class="err">{live.error}</span>{/if}
      </div>
    </section>
  {:else}
    <section class="follow glass fade-in">
      <ServiceBadge service={following.service} mode={following.mode} size="lg" />
      <div>
        <strong>Riding along</strong>
        <div class="muted small">Camera follows this {following.mode === 'tram' ? 'tram' : 'bus'}. Drag the map to stop.</div>
      </div>
      <button class="btn" onclick={stopFollow}>Stop</button>
    </section>
  {/if}

  <button class="tools-toggle glass" onclick={() => (toolsOpen = !toolsOpen)} aria-expanded={toolsOpen}>{toolsOpen ? '✕' : '☰ Layers'}</button>
  {#if toolsOpen && !following}
    <section class="tools glass fade-in">
      <input type="search" placeholder="Spotlight a service, e.g. 23" bind:value={filter} aria-label="Spotlight a service" />

      <div class="group">
        <span class="label">Colour by</span>
        <div class="seg">
          {#each Object.entries(COLOUR_MODES) as [k, m]}
            <button class:on={colourMode === k} onclick={() => (colourMode = k)}>{m.label}</button>
          {/each}
        </div>
        {#if legend}
          <div class="legend">{#each legend as [l, c]}<span><i style:background={css(c)}></i>{l}</span>{/each}</div>
        {/if}
      </div>

      <div class="group">
        <span class="label">Layers</span>
        <div class="chips">
          <button class="chip" class:on={layers.trails} onclick={() => (layers.trails = !layers.trails)}>Trails</button>
          <button class="chip" class:on={layers.stops} onclick={() => (layers.stops = !layers.stops)}>Stops</button>
          <button class="chip" class:on={layers.events} onclick={() => (layers.events = !layers.events)}>Today{todaysEvents.length ? ` · ${todaysEvents.length}` : ''}</button>
          <button class="chip" class:on={layers.bunching} onclick={() => (layers.bunching = !layers.bunching)} title="Same-service buses running together">Bunching</button>
          <button class="chip" class:on={layers.ghosts} onclick={() => (layers.ghosts = !layers.ghosts)} title="Buses that should be running but aren’t reporting">Ghosts{ghostCount ? ` · ${ghostCount}` : ''}</button>
          <button class="chip" class:on={radarOn} onclick={() => toggleRadar()}>Rain radar</button>
          {#if settings.home}<button class="chip" class:on={layers.rings} onclick={() => (layers.rings = !layers.rings)}>Walk rings</button>{/if}
          <button class="chip" class:on={layers.heritage} onclick={() => (layers.heritage = !layers.heritage)} title="Category A listed buildings (zoom in)">Heritage</button>
          <button class="chip" class:on={skyOn} onclick={() => (skyOn = !skyOn)} title="Tint the map with the light outside">Sky light</button>
        </div>
      </div>

      <div class="group">
        <span class="label">Camera &amp; sound</span>
        <div class="chips">
          <button class="chip" class:on={threeD} onclick={() => toggle3D()}>3D</button>
          <button class="chip" class:on={orbit} onclick={toggleOrbit}>Orbit</button>
          <button class="chip" onclick={() => followSomething('tram')}>Ride a tram</button>
          {#if settings.home}<button class="chip" onclick={() => map.flyTo(settings.home.lon, settings.home.lat, 15.5)}>⌂ Home</button>{/if}
          <button class="chip" class:on={listening} onclick={toggleListen} title="Hear the network as music">♪ Listen</button>
        </div>
        {#if listening}
          <div class="vol"><span class="small muted">Volume</span><input type="range" min="0" max="1" step="0.05" bind:value={volume} aria-label="Volume" /></div>
        {/if}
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
      <strong class="clock-sm">{replayClock}</strong>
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
          <dt>Speed</dt><dd>{v.speedKmh == null ? '—' : `${v.speedKmh} km/h`}</dd>
          <dt>Running</dt><dd>{v.delayS == null ? '—' : Math.abs(v.delayS) < 60 ? 'On time' : v.delayS > 0 ? `${Math.round(v.delayS / 60)} min late` : `${Math.round(-v.delayS / 60)} min early`}</dd>
          <dt>Last fix</dt><dd>{hm(v.updated)}</dd>
        </dl>
        <div class="row">
          <button class="btn primary" onclick={() => startFollow(picked.id, v)}>🎥 Ride along</button>
          <button class="btn" onclick={() => toggleFavouriteService(v.service)}>
            {settings.favouriteServices.includes(v.service.toUpperCase()) ? '★ Favourite' : '☆ Favourite'}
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
      {:else if picked.type === 'event'}
        {@const ev = picked.event}
        <header><span class="pill event-pill">{when(ev.start)}</span><button class="btn icon ghost" onclick={() => (picked = null)}>✕</button></header>
        <h3>{ev.title}</h3>
        <p class="muted small">{ev.venue || ''}{ev.walkMin != null ? ` · ${ev.walkMin} min walk` : ''}{ev.free ? ' · Free' : ''}</p>
        {#if ev.description}<p class="small clamp">{ev.description}</p>{/if}
        <a href={ev.url} target="_blank" rel="noopener">Details on {ev.source} →</a>
      {/if}
    </aside>
  {/if}

  {#if whisper && !picked && !following}
    {#key whisper.ref}
      <button class="whisper glass fade-in" onclick={() => (picked = { type: 'heritage', item: whisper })}>
        <span class="muted small">Did you know?</span>
        <span><strong>{whisper.name}</strong> is Category A listed{whisper.designated ? `, since ${whisper.designated}` : ''}.</span>
      </button>
    {/key}
  {/if}

  {#if tickerItems.length && !replay && !following}
    <Ticker items={tickerItems} onPick={(k) => { const ev = todaysEvents.find((e) => e.key === k); if (ev) { picked = { type: 'event', event: ev }; if (ev.lat != null) map.flyTo(ev.lon, ev.lat, 15.6); } }} />
  {/if}
</div>

<style>
  .wrap { position: fixed; inset: 0; }
  .map { position: absolute; inset: 0; z-index: 0; }
  .hud, .tools, .side, .scrubber, .whisper, .tools-toggle, .follow { z-index: 3; }
  .frost-edge { z-index: 1; position: absolute; inset: 0; pointer-events: none; }
  .pill.hogmanay { background: linear-gradient(120deg, #2b1a4a, #6d3fa6); color: #ffe7a3; font-variant-numeric: tabular-nums; }
  .bliadhna { position: absolute; z-index: 4; left: 50%; top: 22%; transform: translateX(-50%); text-align: center; pointer-events: none; animation: bliadhna 1.6s var(--ease) both; }
  .bliadhna span { display: block; font-family: var(--display); font-size: clamp(2rem, 5vw, 3.6rem); font-weight: 700; color: #fff; text-shadow: 0 2px 18px rgba(80, 30, 140, 0.7), 0 0 2px rgba(0, 0, 0, 0.5); }
  .bliadhna small { display: block; margin-top: 4px; color: #fff; opacity: 0.85; text-shadow: 0 1px 8px rgba(0, 0, 0, 0.6); letter-spacing: 0.04em; }
  @keyframes bliadhna { from { opacity: 0; transform: translateX(-50%) scale(0.92); } to { opacity: 1; transform: translateX(-50%) scale(1); } }

  .hud { position: absolute; top: 76px; left: 16px; width: 316px; padding: 14px 16px 12px; }
  .time-row { display: flex; justify-content: space-between; align-items: center; }
  .clock { font-family: var(--display); font-size: 2.5rem; font-weight: 600; line-height: 1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .clock small { font-family: var(--font); font-size: 0.95rem; color: var(--ink-3); margin-left: 4px; font-weight: 500; }
  .right { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .date { margin-top: 2px; font-size: 0.88rem; }
  .sky-pill { background: var(--bg-2); color: var(--ink-2); }
  .sky-pill.golden { background: linear-gradient(90deg, #ffd38a, #ff9f6b); color: #5b2d00; }
  .sky-pill.twilight { background: linear-gradient(90deg, #b9a7ff, #ff9fc6); color: #2b1660; }
  .sky-pill.dusk, .sky-pill.night { background: linear-gradient(90deg, #1e2b5e, #3a2a6b); color: #e7e3ff; }
  .stats { display: flex; gap: 18px; margin-top: 12px; }
  .stat { display: flex; flex-direction: column; }
  .stat .num { font-size: 1.45rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .stat span { font-size: 0.78rem; color: var(--ink-3); }
  .stat.warn .num { color: var(--bad); }
  .pulse { margin-top: 6px; }
  .notes { display: flex; flex-wrap: wrap; gap: 6px 12px; margin-top: 8px; font-size: 0.82rem; color: var(--ink-2); }
  .notes .err { color: var(--bad); }

  .tools { position: absolute; top: 76px; right: 16px; width: 316px; padding: 12px; display: flex; flex-direction: column; gap: 12px; max-height: calc(100vh - 100px); overflow: auto; }
  .tools input[type='search'] { width: 100%; }
  .group { display: flex; flex-direction: column; gap: 6px; }
  .label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); font-weight: 600; }
  .seg { display: flex; background: var(--bg-2); border-radius: 999px; padding: 3px; border: 1px solid var(--line); }
  .seg button { flex: 1; border: 0; background: none; padding: 6px 8px; border-radius: 999px; cursor: pointer; font-size: 0.85rem; color: var(--ink-2); transition: all 0.25s var(--ease); }
  .seg button.on { background: var(--card); color: var(--accent); box-shadow: var(--shadow); font-weight: 600; }
  .legend { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 0.75rem; color: var(--ink-2); }
  .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 4px; vertical-align: -1px; }
  .vol { display: flex; align-items: center; gap: 8px; }
  .vol input { flex: 1; accent-color: var(--accent); }
  .replay-row { display: flex; gap: 8px; align-items: center; }
  .tools-toggle { display: none; position: absolute; padding: 8px 14px; border-radius: 999px; cursor: pointer; color: var(--ink); }

  .follow { position: absolute; top: 76px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 14px; padding: 10px 12px 10px 14px; }

  .scrubber { position: absolute; left: 0; right: 0; margin: 0 auto; bottom: 24px; width: min(720px, calc(100vw - 32px)); display: flex; align-items: center; gap: 12px; padding: 10px 14px; flex-wrap: wrap; }
  .scrubber input[type='range'] { flex: 1; accent-color: var(--accent); min-width: 160px; }
  .clock-sm { font-variant-numeric: tabular-nums; min-width: 48px; }
  .side { position: absolute; left: 16px; bottom: 64px; width: 360px; max-height: 58vh; overflow: auto; padding: 16px; }
  .side header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 0 0 12px; }
  dt { color: var(--ink-3); font-size: 0.85rem; }
  dd { margin: 0; font-weight: 550; text-transform: capitalize; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .event-pill { background: #fce7f3; color: #be185d; }
  .clamp { display: -webkit-box; -webkit-line-clamp: 5; line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }
  .whisper { position: absolute; right: 16px; bottom: 64px; max-width: 320px; padding: 10px 14px; text-align: left; display: flex; flex-direction: column; gap: 2px; cursor: pointer; color: var(--ink); }

  .frost-edge { box-shadow: inset 0 0 120px rgba(170, 210, 255, 0.55); }

  @media (max-width: 860px) {
    .hud { top: 12px; left: 12px; right: 12px; width: auto; padding: 10px 14px; }
    .clock { font-size: 1.9rem; }
    .hud .pulse, .hud :global(.sunarc) { display: none; }
    .tools { top: auto; bottom: 146px; left: 12px; right: 12px; width: auto; max-height: 55vh; }
    .tools-toggle { display: block; right: 12px; bottom: 96px; }
    .side { left: 12px; right: 12px; width: auto; bottom: 96px; z-index: 5; }
    .whisper { display: none; }
    .scrubber { bottom: 96px; }
    .follow { top: 12px; width: calc(100vw - 24px); }
  }
</style>
