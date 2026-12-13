<script>
  // Kiosk mode for an iPad on the hall table or the Apple TV: your stops as a
  // split-flap departure board, the time, the weather and tonight's picks.
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { settings } from '#lib/settings.svelte.js';
  import { weatherWords, nextGun } from '#lib/format.js';
  import SplitFlap from '#lib/components/SplitFlap.svelte';
  import Skyline from '#lib/components/Skyline.svelte';

  const ROWS = 7;
  const DEST = 17;
  let stops = $state([]);
  let boards = $state({});
  let city = $state(null);
  let picks = $state([]);
  let now = $state(new Date());
  let page = $state(0);
  let chrome = $state(true);
  let wake = null;
  let chromeTimer;

  const wide = typeof innerWidth !== 'undefined' && innerWidth > 1100;
  const tall = typeof innerWidth !== 'undefined' && innerHeight > innerWidth * 1.15;
  const perPage = wide || tall ? 2 : 1;
  const visible = $derived(stops.length ? Array.from({ length: Math.min(perPage, stops.length) }, (_, i) => stops[(page * perPage + i) % stops.length]) : []);

  async function pickStops() {
    if (settings.favouriteStops.length) return settings.favouriteStops;
    const near = await api.get('/stops/near?r=500').catch(() => []);
    if (near.length) return near.slice(0, 2);
    const all = await api.get('/stops').catch(() => []);
    return all.slice(0, 2);
  }

  async function loadBoards() {
    for (const s of visible) {
      try {
        boards[s.code] = await api.get(`/stops/${encodeURIComponent(s.code)}/departures`);
      } catch {
        /* keep what we had */
      }
    }
  }

  onMount(() => {
    let alive = true;
    (async () => {
      const wait = () => new Promise((r) => setTimeout(r, 150));
      for (let i = 0; i < 20 && !settings.loaded; i++) await wait();
      stops = await pickStops();
      if (alive) loadBoards();
    })();
    api.get('/city').then((c) => (city = c)).catch(() => {});
    api.get('/foryou?when=week').then((f) => (picks = f.picks.slice(0, 4))).catch(() => {});
    const t1 = setInterval(() => (now = new Date()), 1000);
    const t2 = setInterval(loadBoards, 20000);
    const t3 = setInterval(() => {
      if (stops.length > perPage) {
        page += 1;
        loadBoards();
      }
    }, 15000);
    const t4 = setInterval(() => api.get('/city').then((c) => (city = c)).catch(() => {}), 600000);
    poke();
    return () => {
      alive = false;
      [t1, t2, t3, t4].forEach(clearInterval);
      wake?.release?.();
    };
  });

  function poke() {
    chrome = true;
    clearTimeout(chromeTimer);
    chromeTimer = setTimeout(() => (chrome = false), 4000);
  }

  async function fullscreen() {
    try {
      await document.documentElement.requestFullscreen?.();
      wake = await navigator.wakeLock?.request('screen');
    } catch {
      /* not supported here */
    }
  }

  const pad = (s, n) => String(s ?? '').toUpperCase().slice(0, n).padEnd(n, ' ');
  // boards abbreviate: drop bracketed bits like "(Scott Mon.)"
  const clean = (s) => String(s || '').replace(/\s*\([^)]*\)?/g, '').trim();
  const due = (d) => (d.cancelled ? 'CANC' : d.minutes <= 0 ? 'DUE' : d.minutes < 60 ? `${d.minutes} MIN` : new Date(d.expected).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }));
  const rows = (code) => {
    const deps = boards[code]?.departures || [];
    return Array.from({ length: ROWS }, (_, i) => deps[i] || null);
  };
  const clock = $derived(now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }));
  const gun = $derived.by(() => {
    const g = nextGun(now);
    if (!g) return '';
    const m = Math.round((g - now) / 60000);
    return m < 120 ? `Gun in ${m} min` : '';
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="kiosk" onmousemove={poke} ontouchstart={poke}>
  <header>
    <div class="brand">Auld<span>Departures</span></div>
    <div class="clock">{#each clock.split('') as c, i}<SplitFlap char={c} delay={i * 40} />{/each}</div>
    <div class="wx">
      {#if city?.weather?.current}
        <strong>{Math.round(city.weather.current.temperature_2m)}°</strong>
        <span>{weatherWords(city.weather.current.weather_code)} · feels {Math.round(city.weather.current.apparent_temperature)}°</span>
      {/if}
      {#if gun}<span class="gun">💥 {gun}</span>{/if}
    </div>
  </header>

  <section class="boards" class:two={visible.length > 1 && wide}>
    {#each visible as s (s.code)}
      <div class="board">
        <div class="stop">
          {#each clean(boards[s.code]?.name || s.name).toUpperCase().slice(0, 22).split('') as c, i}<SplitFlap char={c} delay={i * 22} />{/each}
          {#if boards[s.code]?.walkMin != null}<span class="walk">{boards[s.code].walkMin} min walk</span>{/if}
        </div>
        <div class="head"><span>Service</span><span>Destination</span><span>Due</span></div>
        {#each rows(s.code) as d, r}
          <div class="row" class:dim={!d}>
            <span class="svc">{#each pad(d ? (d.mode === 'tram' ? 'TRAM' : d.service) : '', 4).split('') as c, i}<SplitFlap char={c} delay={r * 90 + i * 30} />{/each}</span>
            <span class="dest">{#each pad(clean(d?.destination), DEST).split('') as c, i}<SplitFlap char={c} delay={r * 90 + 120 + i * 18} />{/each}</span>
            <span class="due" class:now={d && d.minutes <= 1}>{#each pad(d ? due(d) : '', 6).split('') as c, i}<SplitFlap char={c} delay={r * 90 + 420 + i * 30} />{/each}</span>
            {#if d?.leave?.state === 'go'}<span class="go">Leave now</span>{/if}
          </div>
        {/each}
        {#if boards[s.code]?.notices?.length}<div class="notice">⚠ {boards[s.code].notices[0]}</div>{/if}
      </div>
    {:else}
      <div class="empty">Star a stop on the Live map, or set your home in Settings, to fill the board.</div>
    {/each}
  </section>

  {#if picks.length}
    <footer>
      <span class="tag">{settings.name ? `For ${settings.name}` : 'For you'}</span>
      {#each picks as p}<span class="pick">{p.title}<em>{new Date(p.start).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Europe/London' })}</em></span>{/each}
    </footer>
  {/if}

  <div class="chrome" class:show={chrome}>
    <a class="btn" href="/">← Back</a>
    <button class="btn" onclick={fullscreen}>⛶ Full screen</button>
  </div>
  <Skyline height={120} />
</div>

<style>
  .kiosk { position: fixed; inset: 0; background: radial-gradient(ellipse at 50% 0%, var(--card), var(--bg) 70%); padding: clamp(14px, 3vw, 36px); display: flex; flex-direction: column; gap: clamp(12px, 2vw, 24px); overflow: hidden; font-size: clamp(14px, max(1.6vw, 1.9vh), 28px); }
  header { display: flex; align-items: center; justify-content: space-between; gap: 20px; position: relative; z-index: 1; }
  .brand { font-family: var(--display); font-size: 2em; font-weight: 700; color: var(--accent); }
  .brand span { display: block; font-family: var(--font); font-size: 0.4em; letter-spacing: 0.3em; text-transform: uppercase; color: var(--ink-3); font-weight: 600; }
  .clock { font-size: 2.6em; background: #111114; padding: 0.12em 0.2em; border-radius: 0.18em; box-shadow: 0 12px 30px rgba(0, 0, 0, 0.25); }
  .wx { display: flex; flex-direction: column; align-items: flex-end; color: var(--ink-2); }
  .wx strong { font-family: var(--display); font-size: 2.2em; color: var(--ink); line-height: 1; }
  .gun { color: var(--warn); font-weight: 600; }
  .boards { display: grid; gap: clamp(12px, 2vw, 28px); flex: 1; position: relative; z-index: 1; align-content: start; }
  .boards.two { grid-template-columns: 1fr 1fr; }
  .board { background: linear-gradient(#18181c, #0f0f12); border-radius: 0.6em; padding: 0.8em; box-shadow: 0 20px 50px rgba(20, 10, 40, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.06); color: #f6f1e3; }
  .stop { font-size: 1.15em; display: flex; align-items: center; gap: 0; flex-wrap: nowrap; margin-bottom: 0.5em; overflow: hidden; }
  .stop .walk { margin-left: auto; flex: none; }
  .walk { font-size: 0.6em; background: #f4c542; color: #1a1300; padding: 0.15em 0.6em; border-radius: 99px; font-weight: 700; }
  .head { display: grid; grid-template-columns: 4.2em 1fr 5.6em; color: #8d8a80; padding: 0 0.2em 0.3em; border-bottom: 1px solid #2c2c31; margin-bottom: 0.3em; }
  .head span { font-size: 0.6em; letter-spacing: 0.18em; text-transform: uppercase; }
  .head span:last-child { text-align: right; }
  .row { display: grid; grid-template-columns: 4.2em 1fr 5.6em; align-items: center; padding: 0.18em 0; position: relative; }
  .row.dim { opacity: 0.35; }
  .svc :global(.flap) { color: #f4c542; }
  .due { text-align: right; }
  .due.now :global(.flap) { color: #7ee2a8; }
  .go { position: absolute; right: -0.2em; top: -0.55em; font-size: 0.55em; background: #7ee2a8; color: #062; padding: 0.05em 0.5em; border-radius: 99px; font-weight: 700; animation: beat 1.4s infinite; }
  .notice { font-size: 0.65em; color: #f4c542; margin-top: 0.5em; }
  .empty { text-align: center; color: var(--ink-3); padding: 3em 1em; }
  footer { position: relative; z-index: 1; display: flex; align-items: center; gap: 1em; flex-wrap: wrap; font-size: 0.8em; color: var(--ink-2); }
  .tag { background: var(--accent); color: #fff; padding: 0.2em 0.8em; border-radius: 99px; font-weight: 700; }
  .pick em { font-style: normal; color: var(--ink-3); margin-left: 0.4em; font-size: 0.85em; }
  .chrome { position: fixed; top: 14px; left: 50%; transform: translate(-50%, -80px); display: flex; gap: 8px; z-index: 5; transition: transform 0.4s var(--ease); }
  .chrome.show { transform: translate(-50%, 0); }
  :global(.kiosk .skyline) { z-index: 0; }
  @media (max-width: 700px) { .head, .row { grid-template-columns: 3.8em 1fr 5em; } .clock { font-size: 1.8em; } }
</style>
