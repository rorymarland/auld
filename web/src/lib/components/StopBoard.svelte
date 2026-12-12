<script>
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { hm, minutes } from '#lib/format.js';
  import { settings, isFavouriteStop, toggleFavouriteStop } from '#lib/settings.svelte.js';
  import ServiceBadge from './ServiceBadge.svelte';

  let { stop, compact = false, onClose = null, max = 8 } = $props();
  let board = $state(null);
  let error = $state(null);

  async function load() {
    try {
      board = await api.get(`/stops/${encodeURIComponent(stop.code)}/departures`);
      error = null;
    } catch (e) {
      error = e.message;
    }
  }

  onMount(() => {
    load();
    const id = setInterval(load, 20000);
    return () => clearInterval(id);
  });

  const leaveText = (l) =>
    l.state === 'missed' ? 'Too late to walk' : l.state === 'go' ? 'Leave now' : l.leaveInMin != null ? `Leave in ${minutes(l.leaveInMin)}` : '';
</script>

<div class="board" class:compact>
  <header>
    <div>
      <h3>{board?.name || stop.name}</h3>
      <div class="muted small">
        {#if board?.walkMin != null}{board.walkMin} min walk from home ·{/if}
        {stop.code}
      </div>
    </div>
    <div class="actions">
      <button class="btn icon ghost" title={isFavouriteStop(stop.code) ? 'Remove favourite' : 'Add to favourites'} onclick={() => toggleFavouriteStop(stop)}>
        <span class="star" class:on={isFavouriteStop(stop.code)}>★</span>
      </button>
      {#if onClose}<button class="btn icon ghost" title="Close" onclick={onClose}>✕</button>{/if}
    </div>
  </header>

  {#each board?.notices || [] as n}<div class="notice">⚠ {n}</div>{/each}

  {#if error}
    <p class="muted small">{error}</p>
  {:else if !board}
    <div class="skeleton" style="height: 120px"></div>
  {:else if !board.departures.length}
    <p class="muted small">No departures in the next 90 minutes.</p>
  {:else}
    <ul>
      {#each board.departures.slice(0, max) as d (d.journeyId + d.expected)}
        <li class:cancelled={d.cancelled} class="fade-in">
          <ServiceBadge service={d.service} mode={d.mode} size="sm" />
          <div class="dest">
            <div class="name">{d.destination}</div>
            {#if settings.home && d.leave?.leaveInMin != null && !compact}
              <span class="leave {d.leave.state}">{leaveText(d.leave)}</span>
            {/if}
          </div>
          <div class="time">
            <strong>{d.cancelled ? 'Cancelled' : minutes(d.minutes)}</strong>
            <span class="muted small">
              {hm(d.expected)}{#if d.live}<span class="live" title="Live prediction"> ●</span>{/if}
              {#if d.delayMin >= 2}<span class="late"> +{d.delayMin}</span>{/if}
            </span>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  header { display: flex; justify-content: space-between; align-items: start; gap: 8px; margin-bottom: 10px; }
  .actions { display: flex; gap: 2px; }
  .star { font-size: 1.1rem; color: var(--ink-3); transition: color 0.2s, transform 0.2s var(--ease); display: inline-block; }
  .star.on { color: var(--gold); transform: scale(1.15); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; padding: 8px 0; border-top: 1px solid var(--line); }
  li.cancelled { opacity: 0.5; text-decoration: line-through; }
  .name { font-weight: 550; line-height: 1.2; }
  .time { text-align: right; display: flex; flex-direction: column; }
  .live { color: var(--teal); }
  .late { color: var(--warn); font-weight: 600; }
  .leave { font-size: 0.75rem; font-weight: 600; padding: 1px 7px; border-radius: 999px; margin-top: 3px; display: inline-block; }
  .leave.later { background: var(--teal-soft); color: var(--teal); }
  .leave.soon { background: var(--gold-soft); color: var(--gold); }
  .leave.go { background: var(--accent); color: #fff; animation: beat 1.6s infinite; }
  .leave.missed { background: var(--bg-2); color: var(--ink-3); }
  .notice { background: var(--gold-soft); color: var(--gold); padding: 6px 10px; border-radius: 10px; font-size: 0.82rem; margin-bottom: 8px; }
  .compact li { padding: 6px 0; }
</style>
