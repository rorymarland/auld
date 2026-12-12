<script>
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { hm, weatherWords, nextGun, ago } from '#lib/format.js';
  import Sparkline from '#lib/components/Sparkline.svelte';

  let city = $state(null);
  let error = $state(null);
  let now = $state(Date.now());

  async function load() {
    try {
      city = await api.get('/city');
      error = null;
    } catch (e) {
      error = e.message;
    }
  }

  onMount(() => {
    load();
    const a = setInterval(load, 5 * 60e3);
    const b = setInterval(() => (now = Date.now()), 1000);
    return () => (clearInterval(a), clearInterval(b));
  });

  const w = $derived(city?.weather);
  const gun = $derived.by(() => {
    now;
    return nextGun();
  });
  const gunCountdown = $derived.by(() => {
    if (!gun) return '';
    const s = Math.max(0, Math.round((gun - now) / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return `${h ? `${h}h ` : ''}${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
  });
  const riverState = (g) => {
    if (g.level == null) return { text: 'No reading', cls: '' };
    if (g.monthMax != null && g.level > g.monthMax * 0.8) return { text: 'High', cls: 'bad' };
    if (g.monthMean != null && g.level > g.monthMean * 1.5) return { text: 'Above normal', cls: 'warn' };
    return { text: 'Normal', cls: 'good' };
  };
  const pollutantName = { pm2_5: 'PM2.5', pm10: 'PM10', nitrogen_dioxide: 'NO₂', ozone: 'Ozone' };
</script>

<div class="page">
  <div class="page-head">
    <div>
      <h1>The city</h1>
      <p class="sub">Weather, rivers, air and the rhythm of the network.</p>
    </div>
  </div>

  {#if error}<div class="empty">{error}</div>{/if}

  <div class="grid">
    <section class="card weather fade-in">
      <h3>Weather</h3>
      {#if w?.current}
        <div class="big">{Math.round(w.current.temperature_2m)}°</div>
        <div>{weatherWords(w.current.weather_code)} · feels like <strong>{Math.round(w.current.apparent_temperature)}°</strong></div>
        <div class="muted small">Wind {Math.round(w.current.wind_speed_10m)} km/h, gusting {Math.round(w.current.wind_gusts_10m)} · visibility {(w.current.visibility / 1000).toFixed(1)} km</div>
        <div class="flags">
          {#if w.flags.haar}<span class="chip static on">Haar rolling in</span>{/if}
          {#if w.flags.frost}<span class="chip static on">Frost</span>{/if}
          {#if w.flags.rainSoon}<span class="chip static on">Rain within the hour</span>{/if}
        </div>
        <Sparkline values={w.hourly.feelsLike} colour="var(--accent)" height={48} />
        <div class="muted small">Feels-like, next 24 hours · sunrise {hm(w.daily?.sunrise?.[0])} · sunset {hm(w.daily?.sunset?.[0])}</div>
      {:else}<div class="skeleton" style="height: 160px"></div>{/if}
    </section>

    <section class="card fade-in">
      <h3>Air</h3>
      {#if city?.air}
        <div class="big {city.air.index <= 3 ? 'good' : city.air.index <= 6 ? 'warn' : 'bad'}">{city.air.index ?? '–'}<span class="of">/10</span></div>
        <div><strong>{city.air.band}</strong> <span class="muted small">· led by {pollutantName[city.air.main] || city.air.main}</span></div>
        <ul class="parts">
          {#each city.air.parts as p}<li><span>{pollutantName[p.pollutant]}</span><span class="muted">{p.value != null ? `${Math.round(p.value)} µg/m³` : '–'}</span><span class="bar"><i style:width="{(p.index || 0) * 10}%"></i></span></li>{/each}
        </ul>
        <div class="muted small">Modelled (CAMS via Open-Meteo), scored on UK DAQI bands. Indicative, not official.</div>
        {#if city.air.stations?.length}<div class="muted small">{city.air.stations.length} monitoring stations nearby.</div>{/if}
      {:else}<div class="skeleton" style="height: 160px"></div>{/if}
    </section>

    <section class="card gun fade-in">
      <h3>One O’Clock Gun</h3>
      {#if gun}
        <div class="big mono">{gunCountdown}</div>
        <div class="muted small">Fires from Edinburgh Castle {gun.toDateString() === new Date().toDateString() ? 'today' : gun.toLocaleDateString('en-GB', { weekday: 'long' })} at 13:00. Not on Sundays, Christmas Day or Good Friday.</div>
        <a class="small" href="/?gun">Preview the shot on the map →</a>
      {/if}
    </section>

    {#each city?.rivers?.gauges || [] as g (g.station)}
      {@const st = riverState(g)}
      <section class="card fade-in">
        <h3>{g.name}</h3>
        <div class="river-head">
          <div class="big">{g.level != null ? g.level.toFixed(2) : '–'}<span class="of"> m</span></div>
          <span class="chip static {st.cls}">{st.text}</span>
        </div>
        <div class="muted small">
          {#if g.trend != null}{g.trend > 0.005 ? '▲ Rising' : g.trend < -0.005 ? '▼ Falling' : '● Steady'} over the last hour{/if}
          {#if g.monthMean != null} · typical this month {g.monthMean.toFixed(2)} m{/if}
        </div>
        <Sparkline values={g.series.map((r) => r[1])} band={g.monthMean != null ? [0, g.monthMean] : null} height={56} />
        <div class="muted small">Last 24 hours{g.updated ? ` · updated ${ago(Date.parse(g.updated))}` : ''}</div>
      </section>
    {/each}

    {#each city?.rivers?.rain || [] as r (r.station)}
      <section class="card fade-in">
        <h3>Rain at {r.name}</h3>
        <div class="big">{r.last24h ?? '–'}<span class="of"> mm</span></div>
        <div class="muted small">in 24 hours · {r.lastHour ?? '–'} mm in the last hour</div>
        <Sparkline values={r.series.map((x) => x[1])} colour="var(--accent)" height={48} />
      </section>
    {/each}

    {#if city?.pulse?.series?.length}
      <section class="card fade-in">
        <h3>Network pulse</h3>
        <div class="big">{city.pulse.now}<span class="of"> vehicles</span></div>
        <div class="muted small">In service now · the last 24 hours below. Rush hour looks like a heartbeat.</div>
        <Sparkline values={city.pulse.series.map((p) => p.count)} colour="var(--accent)" height={56} />
      </section>
    {/if}
  </div>

  <p class="muted small credit">Weather and air: Open-Meteo. Rivers and rain: SEPA (OGL). Buses: Edinburgh Travel Tracker. Heritage: Historic Environment Scotland.</p>
</div>

<style>
  .big { font-family: var(--display); font-size: 2.6rem; font-weight: 600; line-height: 1.1; margin: 8px 0 4px; }
  .big.mono { font-family: var(--font); font-variant-numeric: tabular-nums; font-size: 2rem; }
  .of { font-size: 1rem; color: var(--ink-3); font-family: var(--font); }
  .good { color: var(--good); }
  .warn { color: var(--warn); }
  .bad { color: var(--bad); }
  .chip.good { color: var(--good); }
  .chip.warn { color: var(--warn); }
  .chip.bad { color: var(--bad); }
  .flags { display: flex; gap: 6px; margin: 8px 0; flex-wrap: wrap; }
  .parts { list-style: none; padding: 0; margin: 10px 0; display: grid; gap: 6px; }
  .parts li { display: grid; grid-template-columns: 60px 90px 1fr; align-items: center; gap: 8px; font-size: 0.88rem; }
  .bar { height: 6px; background: var(--bg-2); border-radius: 3px; overflow: hidden; }
  .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--good), var(--warn), var(--bad)); background-size: 1000% 100%; border-radius: 3px; }
  .river-head { display: flex; align-items: center; justify-content: space-between; }
  section :global(.spark) { margin: 10px 0 4px; }
  .credit { text-align: center; margin-top: 30px; }
</style>
