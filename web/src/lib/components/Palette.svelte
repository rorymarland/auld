<script>
  // ⌘K / Ctrl+K (or "/") from anywhere: jump to a stop, a service, an event,
  // a page, or one of the map's party tricks.
  import { goto } from '$app/navigation';
  import { api } from '#lib/api.js';
  import { hm, dayLabel } from '#lib/format.js';
  import ServiceBadge from './ServiceBadge.svelte';

  let { open = $bindable(false) } = $props();
  let q = $state('');
  let idx = $state(0);
  let input = $state();
  let data = $state({ stops: [], events: [], services: [] });
  let loaded = false;

  const PAGES = [
    { label: 'Live map', hint: 'Page', href: '/', icon: '◎' },
    { label: 'Plan: favourite stops and nudges', hint: 'Page', href: '/plan', icon: '⏱' },
    { label: 'Events: what’s on', hint: 'Page', href: '/events', icon: '▦' },
    { label: 'For You', hint: 'Page', href: '/for-you', icon: '★' },
    { label: 'City: weather, rivers, air, sky', hint: 'Page', href: '/city', icon: '⌂' },
    { label: 'Departure board (kiosk)', hint: 'Page', href: '/board', icon: '▤' },
    { label: 'Settings', hint: 'Page', href: '/settings', icon: '⚙' },
  ];
  const ACTIONS = [
    { label: 'Show the rain radar', hint: 'Map', href: '/?radar=1', icon: '☂' },
    { label: 'Tilt the city into 3D', hint: 'Map', href: '/?3d=1', icon: '⛰' },
    { label: 'Ride along with a tram', hint: 'Map', href: '/?follow=tram', icon: '🎥' },
    { label: 'Fire the One O’Clock Gun', hint: 'Map', href: '/?gun', icon: '💥' },
    { label: 'Preview the city at night', hint: 'Map', href: '/?sky=night', icon: '🌙' },
    { label: 'Preview golden hour', hint: 'Map', href: '/?sky=golden', icon: '🌅' },
  ];

  async function load() {
    if (loaded) return;
    loaded = true;
    const [stops, ev, veh] = await Promise.all([
      api.get('/stops').catch(() => []),
      api.get('/events?when=month&limit=400').catch(() => ({ events: [] })),
      api.get('/vehicles').catch(() => ({ vehicles: [] })),
    ]);
    const services = new Map();
    for (const v of veh.vehicles) if (v.service && !services.has(v.service)) services.set(v.service, v.mode);
    data = {
      stops,
      events: ev.events,
      services: [...services.entries()].map(([service, mode]) => ({ service, mode })).sort((a, b) => a.service.localeCompare(b.service, 'en', { numeric: true })),
    };
  }

  $effect(() => {
    if (open) {
      load();
      q = '';
      idx = 0;
      setTimeout(() => input?.focus(), 30);
    }
  });

  function score(text, terms) {
    const t = text.toLowerCase();
    let s = 0;
    for (const term of terms) {
      const i = t.indexOf(term);
      if (i === -1) return -1;
      s += i === 0 ? 3 : t[i - 1] === ' ' ? 2 : 1;
    }
    return s;
  }

  const results = $derived.by(() => {
    const terms = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return [...ACTIONS, ...PAGES].slice(0, 12);
    const out = [];
    const add = (item, text, bonus = 0) => {
      const s = score(text, terms);
      if (s >= 0) out.push({ ...item, s: s + bonus });
    };
    for (const p of [...PAGES, ...ACTIONS]) add(p, p.label, 1);
    for (const sv of data.services) add({ label: `Service ${sv.service}`, hint: 'Spotlight on map', href: `/?service=${encodeURIComponent(sv.service)}`, badge: sv }, `${sv.service} service ${sv.mode}`, terms[0] === sv.service.toLowerCase() ? 6 : 0);
    for (const st of data.stops) add({ label: st.name, hint: `Stop ${st.code}`, href: `/?stop=${encodeURIComponent(st.code)}`, icon: '⦿' }, `${st.name} ${st.code}`);
    for (const e of data.events) add({ label: e.title, hint: `${dayLabel(e.start)} ${hm(e.start)}${e.venue ? ` · ${e.venue}` : ''}`, href: `/?event=${encodeURIComponent(e.key)}`, icon: '✦' }, `${e.title} ${e.venue || ''} ${e.categories.join(' ')}`);
    return out.sort((a, b) => b.s - a.s).slice(0, 14);
  });

  function choose(r) {
    open = false;
    if (r) goto(r.href);
  }

  function key(e) {
    if (e.key === 'ArrowDown') {
      idx = Math.min(results.length - 1, idx + 1);
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      idx = Math.max(0, idx - 1);
      e.preventDefault();
    } else if (e.key === 'Enter') choose(results[idx]);
    else if (e.key === 'Escape') open = false;
  }
  $effect(() => {
    q;
    idx = 0;
  });
</script>

<svelte:window
  onkeydown={(e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !open)) {
      e.preventDefault();
      open = !open;
    }
  }}
/>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={() => (open = false)}>
    <div class="palette glass" role="dialog" aria-label="Search Auld" tabindex="-1" onclick={(e) => e.stopPropagation()}>
      <input bind:this={input} bind:value={q} onkeydown={key} placeholder="Stops, services, events, places to go…" aria-label="Search" />
      <ul>
        {#each results as r, i}
          <li>
            <button class:on={i === idx} onmouseenter={() => (idx = i)} onclick={() => choose(r)}>
              <span class="ic">{#if r.badge}<ServiceBadge service={r.badge.service} mode={r.badge.mode} size="sm" />{:else}{r.icon}{/if}</span>
              <span class="lbl">{r.label}</span>
              <span class="hint">{r.hint}</span>
            </button>
          </li>
        {:else}
          <li class="none">Nothing found.</li>
        {/each}
      </ul>
      <div class="foot"><kbd>↑</kbd><kbd>↓</kbd> to move · <kbd>↵</kbd> to go · <kbd>esc</kbd> to close</div>
    </div>
  </div>
{/if}

<style>
  .backdrop { position: fixed; inset: 0; z-index: 100; background: rgba(20, 16, 30, 0.28); backdrop-filter: blur(3px); display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; animation: fadeIn 0.2s var(--ease); }
  .palette { width: min(640px, calc(100vw - 24px)); padding: 10px; animation: pop 0.25s var(--ease); }
  @keyframes pop { from { transform: translateY(-8px) scale(0.98); opacity: 0; } }
  input { width: 100%; font-size: 1.1rem; padding: 12px 14px; border-radius: 12px; }
  ul { list-style: none; margin: 8px 0 0; padding: 0; max-height: 52vh; overflow: auto; }
  li button { width: 100%; display: grid; grid-template-columns: 36px 1fr auto; align-items: center; gap: 10px; padding: 9px 10px; border: 0; background: none; border-radius: 10px; cursor: pointer; text-align: left; }
  li button.on { background: var(--accent-soft); }
  .ic { display: flex; justify-content: center; color: var(--accent); }
  .lbl { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hint { color: var(--ink-3); font-size: 0.8rem; white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
  .none { padding: 16px; color: var(--ink-3); text-align: center; }
  .foot { font-size: 0.75rem; color: var(--ink-3); padding: 8px 4px 2px; }
  kbd { background: var(--bg-2); border: 1px solid var(--line); border-radius: 5px; padding: 0 5px; font-family: inherit; }
</style>
