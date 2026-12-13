<script>
  import Skyline from '#lib/components/Skyline.svelte';
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { settings } from '#lib/settings.svelte.js';
  import EventCard from '#lib/components/EventCard.svelte';

  let data = $state(null);
  let error = $state(null);
  let q = $state('');
  let whenSel = $state('week');
  let free = $state(false);
  let kids = $state(false);
  let walk = $state(0);
  let source = $state('');
  let cats = $state([]);

  const windows = [
    ['today', 'Today'], ['tonight', 'Tonight'], ['weekend', 'This weekend'], ['week', 'Next 7 days'], ['month', 'Next 30 days'],
  ];

  let timer;
  function load() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const p = new URLSearchParams({ when: whenSel });
      if (q) p.set('q', q);
      if (free) p.set('free', 'true');
      if (kids) p.set('kids', 'true');
      if (walk) p.set('walk', String(walk));
      if (source) p.set('source', source);
      if (cats.length) p.set('categories', cats.join(','));
      try {
        data = await api.get(`/events?${p}`);
        error = null;
      } catch (e) {
        error = e.message;
      }
    }, 200);
  }

  onMount(load);
  $effect(() => {
    [q, whenSel, free, kids, walk, source, cats.length];
    load();
  });

  // once the filters stick under the menu they fold into one tidy row
  let sentinel = $state();
  let stuck = $state(false);
  let moreOpen = $state(false);
  $effect(() => {
    if (!sentinel) return;
    const io = new IntersectionObserver(([e]) => {
      stuck = !e.isIntersecting;
      if (!stuck) moreOpen = false;
    }, { rootMargin: `-${innerWidth > 860 ? 70 : 0}px 0px 0px 0px` });
    io.observe(sentinel);
    return () => io.disconnect();
  });

  const toggleCat = (c) => (cats = cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c]);
</script>

<div class="page">
  <div class="page-head hero">
    <Skyline />
    <div>
      <h1>What’s on</h1>
      <p class="sub">
        {#if data}{data.total} events from {data.meta.festivals.enabled ? 'TownSpot and the Edinburgh Festivals' : 'TownSpot'}{/if}
      </p>
    </div>
    <input type="search" placeholder="Search gigs, markets, talks…" bind:value={q} class="search" aria-label="Search events" />
  </div>

  <div class="sentinel" bind:this={sentinel}></div>
  <div class="filters" class:stuck>
    <div class="chips">
      {#each windows as [v, label]}<button class="chip" class:on={whenSel === v} onclick={() => (whenSel = v)}>{label}</button>{/each}
    </div>
    <div class="chips">
      <button class="chip" class:on={free} onclick={() => (free = !free)}>Free</button>
      <button class="chip" class:on={kids} onclick={() => (kids = !kids)}>Kids &amp; family</button>
      {#if settings.home}
        <select bind:value={walk} aria-label="Walking distance">
          <option value={0}>Any distance</option><option value={10}>≤ 10 min walk</option><option value={20}>≤ 20 min walk</option><option value={30}>≤ 30 min walk</option>
        </select>
      {/if}
      {#if data?.meta.festivals.enabled}
        <select bind:value={source} aria-label="Source"><option value="">All sources</option><option>TownSpot</option><option>Edinburgh Festivals</option></select>
      {/if}
    </div>
    {#if stuck}
      <button class="chip more" class:on={moreOpen || cats.length} onclick={() => (moreOpen = !moreOpen)}>{cats.length ? `${cats.length} topic${cats.length > 1 ? 's' : ''}` : 'Topics'} {moreOpen ? '▴' : '▾'}</button>
    {/if}
    {#if data?.categories?.length && (!stuck || moreOpen)}
      <div class="chips cats">
        {#each data.categories.slice(0, 24) as c}<button class="chip" class:on={cats.includes(c.name)} onclick={() => toggleCat(c.name)}>{c.name} <span class="muted">{c.count}</span></button>{/each}
      </div>
    {/if}
  </div>

  {#if error}
    <div class="empty">{error}</div>
  {:else if !data}
    <div class="grid">{#each Array(6) as _}<div class="skeleton" style="height: 260px"></div>{/each}</div>
  {:else if !data.events.length}
    <div class="empty">Nothing matches. Try a wider window or fewer filters.</div>
  {:else}
    <div class="grid">
      {#each data.events as e (e.key)}<EventCard event={e} />{/each}
    </div>
  {/if}

  <p class="credit muted small">
    Local listings from <a href="https://www.townspot.co/uk/edinburgh" target="_blank" rel="noopener">TownSpot</a> for personal use.
    {#if data?.meta.festivals.enabled}Festival data provided courtesy of the Edinburgh Festivals Listings API.{/if}
  </p>
</div>

<style>
  .search { width: min(360px, 100%); }
  .sentinel { height: 1px; }
  .filters { display: flex; flex-direction: column; gap: 10px; margin-bottom: 20px; position: sticky; top: 62px; z-index: 26; background: var(--bg); padding: 8px 0; transition: box-shadow 0.25s var(--ease); }
  .filters.stuck { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 8px 0 10px; box-shadow: 0 10px 14px -12px rgba(0, 0, 0, 0.25); }
  .filters.stuck > .chips:not(.cats) { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
  .filters.stuck .cats { flex-basis: 100%; max-height: 40vh; }
  .filters.stuck .chips { align-items: center; }
  .filters.stuck select { padding: 4px 10px; font-size: 0.85rem; }
  .cats { max-height: 72px; overflow: auto; }
  .credit { margin-top: 30px; text-align: center; }
  @media (max-width: 860px) { .filters { top: 0; padding-top: calc(8px + env(safe-area-inset-top)); } }
</style>
