<script>
  import Skyline from '#lib/components/Skyline.svelte';
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { settings, toggleFavouriteStop, toggleFavouriteService, isFavouriteStop } from '#lib/settings.svelte.js';
  import StopBoard from '#lib/components/StopBoard.svelte';
  import ServiceBadge from '#lib/components/ServiceBadge.svelte';

  let allStops = $state([]);
  let nearby = $state([]);
  let search = $state('');
  let open = $state(null);
  let trips = $state([]);
  let status = $state(null);
  let newService = $state('');
  let editing = $state(null);
  let message = $state('');

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  onMount(async () => {
    [allStops, trips, status] = await Promise.all([api.get('/stops'), api.get('/trips'), api.get('/status')]).catch(() => [[], [], null]);
    if (settings.home) nearby = await api.get('/stops/near?r=700').catch(() => []);
  });

  $effect(() => {
    if (settings.home && !nearby.length) api.get('/stops/near?r=700').then((n) => (nearby = n)).catch(() => {});
  });

  const results = $derived(
    search.trim().length < 2 ? [] : allStops.filter((s) => s.name.toLowerCase().includes(search.toLowerCase()) || s.code === search.trim()).slice(0, 12),
  );

  function newTrip() {
    const fav = settings.favouriteStops[0];
    editing = {
      name: 'Morning commute',
      stopCode: fav?.code || '',
      services: [],
      days: [1, 2, 3, 4, 5],
      windowStart: '07:00',
      windowEnd: '09:00',
      notifyBefore: 3,
      enabled: true,
    };
  }

  async function saveTrip() {
    const stop = settings.favouriteStops.find((s) => s.code === editing.stopCode) || allStops.find((s) => s.code === editing.stopCode);
    const body = { ...editing, stopName: stop?.name, stopLat: stop?.lat, stopLon: stop?.lon, services: String(editing.servicesText ?? editing.services.join(', ')).split(/[ ,]+/).filter(Boolean) };
    const saved = editing.id ? await api.put(`/trips/${editing.id}`, body) : await api.post('/trips', body);
    trips = [...trips.filter((t) => t.id !== saved.id), saved].sort((a, b) => a.id - b.id);
    editing = null;
  }

  async function removeTrip(t) {
    await api.del(`/trips/${t.id}`);
    trips = trips.filter((x) => x.id !== t.id);
  }

  async function testTrip(t) {
    message = 'Sending…';
    const r = await api.post(`/trips/${t.id}/test`).catch((e) => ({ message: e.message }));
    message = r.message || (r.leave ? `Sent: leave in ${r.leave.leaveInMin} min for the ${r.departure.service}.` : 'Sent.');
    setTimeout(() => (message = ''), 6000);
  }

  async function addService() {
    if (newService.trim()) await toggleFavouriteService(newService.trim());
    newService = '';
  }

  const toggleDay = (d) => (editing.days = editing.days.includes(d) ? editing.days.filter((x) => x !== d) : [...editing.days, d].sort());
  const channelsOn = $derived(status && (status.channels.ntfy || status.channels.homeAssistant));
</script>

<div class="page">
  <div class="page-head hero">
    <Skyline />
    <div>
      <h1>Plan</h1>
      <p class="sub">
        {#if settings.home}When to leave, worked out from your walk to each stop ({settings.walkSpeedKmh} km/h, {settings.bufferMin} min spare).
        {:else}Set your home in <a href="/settings">Settings</a> to see when to leave.{/if}
      </p>
    </div>
    <div class="finder">
      <input type="search" placeholder="Find a stop by name" bind:value={search} aria-label="Find a stop" />
      {#if results.length}
        <ul class="results glass">
          {#each results as s}
            <li>
              <button onclick={() => { open = s; search = ''; }}>{s.name} <span class="muted small">{s.code}</span></button>
              <button class="btn icon ghost" title="Favourite" onclick={() => toggleFavouriteStop(s)}>{isFavouriteStop(s.code) ? '★' : '☆'}</button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>

  {#if open}
    <div class="card spotlight fade-in">{#key open.code}<StopBoard stop={open} onClose={() => (open = null)} />{/key}</div>
  {/if}

  <h2 class="section">Your stops</h2>
  {#if settings.favouriteStops.length}
    <div class="grid">
      {#each settings.favouriteStops as s (s.code)}<div class="card">{#key s.code}<StopBoard stop={s} />{/key}</div>{/each}
    </div>
  {:else}
    <p class="muted">Star a stop (here, or by tapping one on the Live map) and its live board appears here.</p>
  {/if}

  {#if nearby.length}
    <h2 class="section">Near home</h2>
    <div class="chips">
      {#each nearby as s}
        <button class="chip" class:on={isFavouriteStop(s.code)} onclick={() => (open = s)}>{s.name} <span class="muted">{s.distance} m</span></button>
      {/each}
    </div>
  {/if}

  <h2 class="section">Favourite services</h2>
  <div class="chips services">
    {#each settings.favouriteServices as svc}
      <button class="chip on" onclick={() => toggleFavouriteService(svc)} title="Remove"><ServiceBadge service={svc} size="sm" /> ✕</button>
    {/each}
    <form onsubmit={(e) => { e.preventDefault(); addService(); }}>
      <input type="text" placeholder="Add, e.g. 23" bind:value={newService} size="10" aria-label="Add a favourite service" />
    </form>
  </div>
  <p class="muted small">Favourite services glow on the map, and their missing buses show up as ghosts.</p>

  <h2 class="section">Leave Now nudges</h2>
  {#if status && !channelsOn}
    <p class="muted small">To get nudges on your phone, watch or speakers, set <code>NTFY_TOPIC</code> and/or the Home Assistant variables in your <code>.env</code>. See the README.</p>
  {/if}
  <div class="trips">
    {#each trips as t (t.id)}
      <div class="card trip">
        <div>
          <strong>{t.name}</strong> {#if !t.enabled}<span class="muted small">(paused)</span>{/if}
          <div class="muted small">
            {t.stopName || t.stopCode} · {t.services.length ? t.services.join(', ') : 'any service'} · {t.days.map((d) => DAYS[d - 1]).join(' ')} · {t.windowStart}–{t.windowEnd} · nudge {t.notifyBefore} min before leaving
          </div>
        </div>
        <div class="row">
          <button class="btn" onclick={() => testTrip(t)} disabled={!channelsOn}>Test</button>
          <button class="btn ghost" onclick={() => (editing = { ...t, servicesText: t.services.join(', ') })}>Edit</button>
          <button class="btn ghost" onclick={() => removeTrip(t)}>Delete</button>
        </div>
      </div>
    {/each}
    {#if message}<p class="muted small">{message}</p>{/if}
    {#if !editing}<button class="btn" onclick={newTrip} disabled={!settings.favouriteStops.length} title={settings.favouriteStops.length ? '' : 'Favourite a stop first'}>+ New nudge</button>{/if}
  </div>

  {#if editing}
    <form class="card editor fade-in" onsubmit={(e) => { e.preventDefault(); saveTrip(); }}>
      <div class="cols">
        <div><label for="tn">Name</label><input id="tn" type="text" bind:value={editing.name} /></div>
        <div>
          <label for="ts">Stop</label>
          <select id="ts" bind:value={editing.stopCode}>{#each settings.favouriteStops as s}<option value={s.code}>{s.name}</option>{/each}</select>
        </div>
        <div><label for="tv">Services (blank for any)</label><input id="tv" type="text" placeholder="23, 27" bind:value={editing.servicesText} /></div>
        <div><label for="tf">From</label><input id="tf" type="time" bind:value={editing.windowStart} /></div>
        <div><label for="tt">Until</label><input id="tt" type="time" bind:value={editing.windowEnd} /></div>
        <div><label for="tb">Nudge (minutes before leaving)</label><input id="tb" type="number" min="0" max="30" bind:value={editing.notifyBefore} /></div>
      </div>
      <div class="chips days">{#each DAYS as d, i}<button type="button" class="chip" class:on={editing.days.includes(i + 1)} onclick={() => toggleDay(i + 1)}>{d}</button>{/each}</div>
      <label class="check"><input type="checkbox" bind:checked={editing.enabled} /> Active</label>
      <div class="row"><button class="btn primary" type="submit">Save</button><button class="btn ghost" type="button" onclick={() => (editing = null)}>Cancel</button></div>
    </form>
  {/if}
</div>

<style>
  .section { margin: 30px 0 12px; }
  .finder { position: relative; width: min(360px, 100%); }
  .finder input { width: 100%; }
  .results { position: absolute; top: 46px; left: 0; right: 0; list-style: none; margin: 0; padding: 6px; z-index: 10; max-height: 340px; overflow: auto; }
  .results li { display: flex; justify-content: space-between; align-items: center; }
  .results li > button:first-child { flex: 1; text-align: left; background: none; border: 0; padding: 8px; border-radius: 8px; cursor: pointer; }
  .results li > button:first-child:hover { background: var(--bg-2); }
  .spotlight { margin-bottom: 10px; max-width: 520px; }
  .services { align-items: center; }
  .services input { width: 130px; padding: 5px 10px; border-radius: 999px; }
  .trips { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  .trip { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; flex-wrap: wrap; }
  .row { display: flex; gap: 8px; }
  .editor { margin-top: 12px; display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
  .cols { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
  .cols input, .cols select { width: 100%; }
  .check { display: flex; gap: 8px; align-items: center; color: var(--ink); }
  code { background: var(--bg-2); padding: 1px 5px; border-radius: 5px; }
</style>
