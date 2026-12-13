<script>
  import { when } from '#lib/format.js';
  import { api } from '#lib/api.js';

  let { event, showReasons = false, onVote = null, hero = false } = $props();
  // svelte-ignore state_referenced_locally
  let vote = $state(event.vote || 0);

  async function cast(v) {
    const next = vote === v ? 0 : v;
    vote = next;
    try {
      await api.post('/feedback', { key: event.key, vote: next });
      onVote?.(event, next);
    } catch {
      vote = 0;
    }
  }

  const dateText = $derived(
    event.runFirst && event.runLast && event.runFirst !== event.runLast
      ? `${new Date(event.runFirst).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${new Date(event.runLast).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
      : when(event.start),
  );
</script>

<article class="event card fade-in" class:liked={vote > 0} class:hero>
  {#if hero}<span class="ribbon">Top pick</span>{/if}
  {#if event.image}
    <img src={event.image} alt="" loading="lazy" onerror={(e) => e.currentTarget.remove()} />
  {/if}
  <div class="body">
    <div class="meta">
      <span>{dateText}</span>
      {#if event.free}<span class="pill live">Free</span>{/if}
    </div>
    <h3><a href={event.url} target="_blank" rel="noopener">{event.title}</a></h3>
    {#if event.venue}<div class="venue muted small">{event.venue}{event.walkMin != null ? ` · ${event.walkMin} min walk` : ''}</div>{/if}
    {#if event.description}<p class="desc">{event.description}</p>{/if}
    {#if showReasons && event.reasons?.length}
      <div class="chips reasons">{#each event.reasons as r}<span class="chip static on">{r}</span>{/each}</div>
    {:else if event.categories?.length}
      <div class="chips">{#each event.categories.slice(0, 3) as c}<span class="chip static">{c}</span>{/each}</div>
    {/if}
    <footer>
      <span class="muted small">via {event.source}{event.price && !event.free ? ` · ${event.price}` : ''}</span>
      {#if onVote !== null}
        <span class="votes">
          <button class="btn icon ghost" class:on={vote > 0} title="More like this" onclick={() => cast(1)}>👍</button>
          <button class="btn icon ghost" class:on={vote < 0} title="Not for me" onclick={() => cast(-1)}>👎</button>
        </span>
      {/if}
    </footer>
  </div>
</article>

<style>
  .event { padding: 0; overflow: hidden; display: flex; flex-direction: column; transition: transform 0.25s var(--ease), box-shadow 0.25s; }
  .event:hover { transform: translateY(-2px); }
  .event.liked { border-color: var(--accent); }
  .hero { grid-column: 1 / -1; flex-direction: row; min-height: 240px; position: relative; background: linear-gradient(120deg, var(--accent-soft), var(--card) 55%); }
  .hero img { width: 42%; height: auto; min-height: 240px; }
  .hero .body { padding: 26px 28px; gap: 10px; }
  .hero h3 { font-size: 1.7rem; }
  .hero .desc { -webkit-line-clamp: 4; line-clamp: 4; font-size: 1rem; }
  .ribbon { position: absolute; top: 14px; right: 14px; background: linear-gradient(135deg, #db2777, var(--accent)); color: #fff; font-weight: 700; font-size: 0.75rem; padding: 4px 12px; border-radius: 999px; z-index: 1; box-shadow: 0 4px 14px rgba(219, 39, 119, 0.35); }
  @media (max-width: 700px) { .hero { flex-direction: column; } .hero img { width: 100%; min-height: 180px; } }
  img { width: 100%; height: 150px; object-fit: cover; display: block; background: var(--bg-2); }
  .body { padding: 14px 16px 12px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
  .meta { display: flex; justify-content: space-between; align-items: center; font-size: 0.8rem; color: var(--accent); font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; }
  h3 a { color: var(--ink); }
  .desc { margin: 2px 0; font-size: 0.9rem; color: var(--ink-2); display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  footer { margin-top: auto; padding-top: 6px; display: flex; justify-content: space-between; align-items: center; }
  .votes { display: flex; gap: 2px; }
  .votes .btn { filter: grayscale(1); opacity: 0.55; border-color: transparent; }
  .votes .btn.on { filter: none; opacity: 1; background: var(--accent-soft); }
</style>
