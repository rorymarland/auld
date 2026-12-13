<script>
  import Skyline from '#lib/components/Skyline.svelte';
  import { onMount } from 'svelte';
  import maplibregl from '#lib/map/maplibre.js';
  import { api } from '#lib/api.js';
  import { settings, saveSettings, mapStyleUrl, MAP_STYLES, tiles } from '#lib/settings.svelte.js';

  let status = $state(null);
  let suggestions = $state([]);
  let newInterest = $state('');
  let saved = $state('');
  let mapEl;
  let map;
  let marker;
  let notifyResult = $state('');
  let diag = $state(null);
  // tucked away once it's filled in
  let youOpen = $state(false);
  let youDecided = false;
  $effect(() => {
    if (settings.loaded && !youDecided) {
      youDecided = true;
      youOpen = !(settings.name && settings.home);
    }
  });
  const loadDiag = () => api.get('/diagnostics').then((d) => (diag = d)).catch(() => {});
  const ago = (t) => {
    if (!t) return 'never';
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
  };

  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  async function rebuildTiles() {
    await api.post('/tiles/rebuild', {}).catch(() => {});
    tiles.building = true;
    const t = setInterval(async () => {
      const s = await api.get('/tiles').catch(() => null);
      if (s) Object.assign(tiles, s);
      if (s && !s.building) clearInterval(t);
    }, 3000);
  }

  onMount(() => {
    api.get('/status').then((s) => (status = s)).catch(() => {});
    api.get('/interest-suggestions').then((s) => (suggestions = s)).catch(() => {});
    loadDiag();
    const diagTimer = setInterval(loadDiag, 15000);
    map = new maplibregl.Map({
      container: mapEl,
      style: mapStyleUrl(),
      center: settings.home ? [settings.home.lon, settings.home.lat] : [-3.1883, 55.9533],
      zoom: settings.home ? 14 : 11.5,
      attributionControl: { compact: true },
    });
    map.on('click', (e) => setHome(e.lngLat.lat, e.lngLat.lng));
    return () => (map.remove(), clearInterval(diagTimer));
  });

  $effect(() => {
    if (!map) return;
    const h = settings.home;
    if (h) {
      if (!marker) marker = new maplibregl.Marker({ color: '#2563eb' }).setLngLat([h.lon, h.lat]).addTo(map);
      else marker.setLngLat([h.lon, h.lat]);
    } else if (marker) {
      marker.remove();
      marker = null;
    }
  });

  async function save(patch, note = 'Saved') {
    await saveSettings(patch);
    saved = note;
    setTimeout(() => (saved = ''), 1800);
  }

  function setHome(lat, lon) {
    save({ home: { lat, lon } }, 'Home saved');
  }

  function useLocation() {
    if (!navigator.geolocation) return (saved = 'Location isn’t available in this browser');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHome(p.coords.latitude, p.coords.longitude);
        map.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 15 });
      },
      () => (saved = 'Location blocked. Browsers only share it over HTTPS; tap the map instead.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function addInterest(i) {
    const v = (i ?? newInterest).trim();
    if (!v || settings.interests.some((x) => x.toLowerCase() === v.toLowerCase())) return;
    save({ interests: [...settings.interests, v] });
    newInterest = '';
  }
  const removeInterest = (i) => save({ interests: settings.interests.filter((x) => x !== i) });

  async function testNotify() {
    notifyResult = 'Sending…';
    const r = await api.post('/notify/test').catch((e) => ({ error: e.message }));
    notifyResult = Object.keys(r).length ? Object.entries(r).map(([k, v]) => `${k}: ${v}`).join(' · ') : 'No notification channels configured.';
  }
  async function testDigest() {
    notifyResult = 'Sending digest…';
    const r = await api.post('/digest/test').catch((e) => ({ error: e.message }));
    notifyResult = Object.entries(r).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'No notification channels configured.';
  }

  const label = { live: 'Live', demo: 'Demo', on: 'On', off: 'Off' };
</script>

<div class="page">
  <div class="page-head hero">
    <Skyline />
    <div>
      <h1>Settings</h1>
      <p class="sub">Your name, home and interests stay on your own server (in the data volume), never in the code or the repo.</p>
    </div>
    {#if saved}<span class="pill live fade-in">{saved}</span>{/if}
  </div>

  <div class="layout">
    <details class="card wide you" bind:open={youOpen} ontoggle={() => youOpen && setTimeout(() => map?.resize(), 30)}>
      <summary>
        <h2>You and home</h2>
        <span class="muted small">{settings.name || 'No name yet'} · {settings.home ? 'home set' : 'no home yet'}</span>
        <span class="chev" aria-hidden="true">⌄</span>
      </summary>
      <div class="you-grid">
        <div>
          <label for="name">What should Auld call you?</label>
          <input id="name" type="text" placeholder="Your first name" value={settings.name} onchange={(e) => save({ name: e.currentTarget.value })} />
          <p class="muted small">Used for the greeting and the “For You” tab.</p>
        </div>
        <div>
          <p class="muted small">Tap the map where home is (a nearby corner is fine), or use your location. It’s used for walking times and walk rings.</p>
          <div class="picker" bind:this={mapEl}></div>
          <div class="row">
            <button class="btn" onclick={useLocation}>◎ Use my location</button>
            {#if settings.home}
              <span class="muted small">{settings.home.lat.toFixed(4)}, {settings.home.lon.toFixed(4)}</span>
              <button class="btn ghost" onclick={() => save({ home: null }, 'Home cleared')}>Clear</button>
            {/if}
          </div>
        </div>
      </div>
    </details>

    <section class="card wide">
      <h2>Interests</h2>
      <p class="muted small">These drive your For You picks. Anything works. Common ones also match related words (space finds planetarium, cycling finds bikepacking).</p>
      <div class="chips">
        {#each settings.interests as i}<button class="chip on" onclick={() => removeInterest(i)} title="Remove">{i} ✕</button>{/each}
        <form onsubmit={(e) => { e.preventDefault(); addInterest(); }}>
          <input type="text" placeholder="Add an interest" bind:value={newInterest} aria-label="Add an interest" />
        </form>
      </div>
      <div class="chips suggest">
        {#each suggestions.filter((s) => !settings.interests.map((x) => x.toLowerCase()).includes(s)) as s}
          <button class="chip" onclick={() => addInterest(s)}>+ {s}</button>
        {/each}
      </div>
      <label class="check"><input type="checkbox" checked={settings.kidsFriendly} onchange={(e) => save({ kidsFriendly: e.currentTarget.checked })} /> Include kids’ and family events in picks</label>
    </section>

    <section class="card">
      <h2>Walking</h2>
      <label for="speed">Walking pace: <strong>{settings.walkSpeedKmh} km/h</strong></label>
      <input id="speed" type="range" min="3" max="7" step="0.1" value={settings.walkSpeedKmh} onchange={(e) => save({ walkSpeedKmh: +e.currentTarget.value })} />
      <label for="buffer">Spare time at the stop: <strong>{settings.bufferMin} min</strong></label>
      <input id="buffer" type="range" min="0" max="8" step="1" value={settings.bufferMin} onchange={(e) => save({ bufferMin: +e.currentTarget.value })} />
    </section>

    <section class="card">
      <h2>Appearance</h2>
      <div class="chips">
        {#each [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Match system']] as [v, l]}
          <button class="chip" class:on={settings.theme === v} onclick={() => save({ theme: v })}>{l}</button>
        {/each}
      </div>
      <label for="mapstyle" class="spaced">Map (in light mode)</label>
      <div class="chips" id="mapstyle">
        {#each Object.entries(MAP_STYLES) as [v, l]}
          <button class="chip" class:on={settings.mapStyle === v} onclick={async () => { await save({ mapStyle: v }); map?.setStyle(mapStyleUrl()); }}>{l}</button>
        {/each}
      </div>
      <p class="muted small">
        {#if tiles.ready}
          Auld's own Edinburgh map is built ({(tiles.size / 1e6).toFixed(1)} MB, {new Date(tiles.updated).toLocaleDateString('en-GB')}) and served from this box.
        {:else if tiles.building}
          Building the Edinburgh map from OpenStreetMap… {tiles.progress ?? ''}
        {:else if tiles.error}
          Couldn't build the Edinburgh map ({tiles.error}). Auto falls back to OpenFreeMap.
        {:else}
          Auld's own map isn't built yet. Auto uses OpenFreeMap until it is.
        {/if}
        {#if !tiles.building}
          <button class="linkish" onclick={rebuildTiles}>{tiles.ready ? 'Rebuild' : 'Build now'}</button>
        {/if}
      </p>
      <label for="skylight" class="spaced">Map lighting</label>
      <div class="chips" id="skylight">
        {#each [['sun', 'Follow the sun'], ['notwilight', 'No twilight'], ['off', 'Off']] as [v, l]}
          <button class="chip" class:on={settings.skyLight === v} onclick={() => save({ skyLight: v })}>{l}</button>
        {/each}
      </div>
      <p class="muted small">{settings.skyLight === 'sun' ? 'Golden hour, the violet twilight wash and glowing vehicles after dark.' : settings.skyLight === 'notwilight' ? 'Golden hour and night glow, but no violet twilight or dusk wash.' : 'A plain map all day and night.'}</p>
    </section>

    <section class="card">
      <h2>Weekly digest</h2>
      <label class="check"><input type="checkbox" checked={settings.digest.enabled} onchange={(e) => save({ digest: { ...settings.digest, enabled: e.currentTarget.checked } })} /> Send me five picks for the week ahead</label>
      <div class="row">
        <select value={settings.digest.dow} onchange={(e) => save({ digest: { ...settings.digest, dow: +e.currentTarget.value } })} aria-label="Day">
          {#each DAYS as d, i}<option value={i + 1}>{d}</option>{/each}
        </select>
        <input type="time" value={settings.digest.time} onchange={(e) => save({ digest: { ...settings.digest, time: e.currentTarget.value } })} aria-label="Time" />
        <button class="btn ghost" onclick={testDigest}>Send one now</button>
      </div>
    </section>

    <section class="card">
      <h2>Notifications</h2>
      {#if status}
        <ul class="status">
          <li><span>ntfy (phone and watch)</span><span class="pill {status.channels.ntfy ? 'live' : ''}">{status.channels.ntfy ? 'On' : 'Off'}</span></li>
          <li><span>Home Assistant</span><span class="pill {status.channels.homeAssistant ? 'live' : ''}">{status.channels.homeAssistant ? 'On' : 'Off'}</span></li>
          <li><span>Email (SMTP2GO)</span><span class="pill {status.channels.email ? 'live' : ''}">{status.channels.email ? 'On' : 'Off'}</span></li>
        </ul>
      {/if}
      <button class="btn" onclick={testNotify}>Send a test</button>
      {#if notifyResult}<p class="muted small">{notifyResult}</p>{/if}
      <p class="muted small">Configured in <code>.env</code>, because topics, tokens and API keys are secrets. For email set <code>SMTP2GO_API_KEY</code>, <code>SMTP2GO_SENDER</code> (a verified sender) and <code>SMTP2GO_TO</code>.</p>
    </section>

    <section class="card">
      <h2>Data sources</h2>
      {#if status}
        <ul class="status">
          <li><span>Buses and trams</span><span class="pill {status.sources.tracker === 'live' ? 'live' : 'demo'}">{label[status.sources.tracker]}</span></li>
          <li><span>TownSpot events</span><span class="pill {status.sources.townspot === 'on' ? 'live' : ''}">{status.events.townspot.count} events</span></li>
          <li><span>Edinburgh Festivals</span><span class="pill {status.sources.festivals === 'on' ? 'live' : ''}">{label[status.sources.festivals]}</span></li>
          <li><span>Local AI matching</span><span class="pill {status.sources.llm === 'on' ? 'live' : ''}">{label[status.sources.llm]}</span></li>
          <li><span>Air quality stations (WAQI)</span><span class="pill {status.sources.waqi === 'on' ? 'live' : ''}">{label[status.sources.waqi]}</span></li>
          <li><span>Password</span><span class="pill {status.sources.auth === 'on' ? 'live' : ''}">{label[status.sources.auth]}</span></li>
        </ul>
        {#if status.demo}<p class="muted small">Buses are simulated. Request a free key at edinburghtraveltracker.com (API Keys) and set <code>TRACKER_API_KEY</code>.</p>{/if}
      {/if}
    </section>

    <section class="card wide">
      <h2>Diagnostics</h2>
      {#if diag}
        <div class="diag-top">
          <span><strong>{diag.vehicles.count}</strong> vehicles · polled {ago(diag.vehicles.lastPoll)} (every {diag.vehicles.pollEveryS}s){diag.vehicles.demo ? ' · demo' : ''}</span>
          {#if diag.vehicles.rateLimitedUntil}<span class="pill demo">Rate limited until {new Date(diag.vehicles.rateLimitedUntil).toLocaleTimeString('en-GB')}</span>{/if}
          {#if diag.vehicles.error}<span class="bad small">{diag.vehicles.error}</span>{/if}
        </div>
        <table class="diag">
          <thead><tr><th>Source</th><th>Status</th><th>Last success</th><th>Calls</th><th>Errors</th><th>Detail</th></tr></thead>
          <tbody>
            {#each diag.sources as src}
              <tr>
                <td>{src.name}</td>
                <td><span class="dotc" class:ok={src.ok === true} class:err={src.ok === false}></span>{src.ok === true ? 'OK' : src.ok === false ? 'Failing' : '–'}</td>
                <td>{ago(src.lastOk)}</td>
                <td>{src.calls}</td>
                <td>{src.errors}{#if src.lastError}<span class="muted small" title={src.lastError}> · {src.lastError.slice(0, 40)}</span>{/if}</td>
                <td class="muted small">{src.detail ? Object.entries(src.detail).map(([k, v]) => `${k}: ${v}`).join(' · ') : ''}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="muted small">Up {Math.floor(diag.uptimeS / 3600)}h {Math.floor((diag.uptimeS % 3600) / 60)}m · {diag.memoryMb} MB · Node {diag.node} · {diag.clients} open {diag.clients === 1 ? 'page' : 'pages'} · replay {diag.storage.replayPositions.toLocaleString()} positions · {diag.storage.feedback} votes</p>
      {:else}<div class="skeleton" style="height: 120px"></div>{/if}
    </section>
  </div>
</div>

<style>
  .layout { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px; align-items: start; }
  .wide { grid-column: 1 / -1; }
  section h2 { margin-bottom: 10px; }
  section input[type='text'] { width: 100%; }
  .picker { height: 220px; border-radius: 12px; overflow: hidden; margin: 10px 0; border: 1px solid var(--line); cursor: crosshair; }
  .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .chips form input { padding: 5px 12px; border-radius: 999px; width: 180px; }
  .suggest { margin-top: 10px; }
  .spaced { margin-top: 16px; }
  .suggest .chip { font-size: 0.8rem; }
  .check { display: flex; gap: 8px; align-items: center; color: var(--ink); margin-top: 12px; }
  input[type='range'] { width: 100%; accent-color: var(--accent); margin-bottom: 14px; }
  .status { list-style: none; padding: 0; margin: 0 0 12px; }
  .status li { display: flex; justify-content: space-between; padding: 7px 0; border-top: 1px solid var(--line); }
  .status .pill:not(.live):not(.demo) { background: var(--bg-2); color: var(--ink-3); }
  code { background: var(--bg-2); padding: 1px 5px; border-radius: 5px; }
  .diag-top { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
  .diag { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
  .diag th { text-align: left; font-weight: 600; color: var(--ink-3); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; padding: 6px 8px; border-bottom: 1px solid var(--line); }
  .diag td { padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .dotc { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--ink-3); margin-right: 6px; }
  .dotc.ok { background: var(--good); }
  .dotc.err { background: var(--bad); }
  .bad { color: var(--bad); }
  .wide.card:not(.you) { overflow-x: auto; }
  .you summary { display: flex; align-items: baseline; gap: 12px; cursor: pointer; list-style: none; }
  .you summary::-webkit-details-marker { display: none; }
  .you summary h2 { margin: 0; }
  .you .chev { margin-left: auto; transition: transform 0.25s var(--ease); color: var(--ink-3); }
  .you[open] .chev { transform: rotate(180deg); }
  .you-grid { display: grid; grid-template-columns: minmax(220px, 1fr) 2fr; gap: 20px; margin-top: 14px; }
  @media (max-width: 760px) { .you-grid { grid-template-columns: 1fr; } }
</style>
