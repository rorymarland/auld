<script>
  import Skyline from '#lib/components/Skyline.svelte';
  import { onMount } from 'svelte';
  import { api } from '#lib/api.js';
  import { settings } from '#lib/settings.svelte.js';
  import { greeting } from '#lib/format.js';
  import EventCard from '#lib/components/EventCard.svelte';

  let data = $state(null);
  let whenSel = $state('week');
  let error = $state(null);

  async function load() {
    try {
      data = await api.get(`/foryou?when=${whenSel}`);
      error = null;
    } catch (e) {
      error = e.message;
    }
  }
  onMount(load);
  $effect(() => {
    whenSel;
    load();
  });

  function voted(event, v) {
    if (v < 0) data.picks = data.picks.filter((p) => p.key !== event.key);
  }
</script>

<div class="page">
  <div class="page-head hero">
    <Skyline />
    <div>
      <h1>{greeting(settings.name)}.</h1>
      <p class="sub">
        {#if settings.interests.length}
          Picked for {settings.interests.slice(0, 4).join(', ')}{settings.interests.length > 4 ? ' and more' : ''}{settings.home ? ', closest first when it’s close.' : '.'}
        {:else}
          Tell Auld what you’re into and this page tunes itself.
        {/if}
      </p>
    </div>
    <div class="chips">
      {#each [['week', 'This week'], ['weekend', 'Weekend'], ['month', 'This month']] as [v, l]}
        <button class="chip" class:on={whenSel === v} onclick={() => (whenSel = v)}>{l}</button>
      {/each}
    </div>
  </div>

  {#if !settings.interests.length}
    <div class="card setup fade-in">
      <h2>Make it yours</h2>
      <p>Add your name, home and a few interests in Settings, things like <em>electronic music</em>, <em>cycling</em>, <em>space</em> or <em>vegetarian food</em>. Thumbs up and down on any pick teaches it more.</p>
      <a class="btn primary" href="/settings">Open Settings</a>
    </div>
  {/if}

  {#if error}
    <div class="empty">{error}</div>
  {:else if !data}
    <div class="grid">{#each Array(6) as _}<div class="skeleton" style="height: 260px"></div>{/each}</div>
  {:else if !data.total}
    <div class="empty">No events loaded yet. Listings refresh hourly; check the Data sources card in Settings.</div>
  {:else if !data.picks.length}
    <div class="empty">No strong matches in this window yet. Try a longer window or add more interests.</div>
  {:else}
    <div class="grid">
      {#each data.picks as e, i (e.key)}<EventCard event={e} showReasons onVote={voted} hero={i === 0} />{/each}
    </div>
    <p class="muted small foot">Ranked from {data.total} events. 👍 and 👎 teach it what you like. Everything is stored on your own server.</p>
  {/if}
</div>

<style>
  .setup { margin-bottom: 20px; background: linear-gradient(135deg, var(--accent-soft), var(--card)); }
  .setup p { max-width: 640px; }
  .foot { text-align: center; margin-top: 24px; }
</style>
