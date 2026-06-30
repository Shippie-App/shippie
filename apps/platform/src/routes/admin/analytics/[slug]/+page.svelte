<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const maxDaily = $derived(
    Math.max(1, ...data.analytics.dailyShape.map((row) => Number(row.events ?? 0))),
  );
  const maxMix = $derived(
    Math.max(1, ...data.analytics.eventMix.map((row) => Number(row.count ?? 0))),
  );
  const maxDevice = $derived(
    Math.max(1, ...data.visitors.deviceSplit.map((row) => Number(row.visitors ?? 0))),
  );
  const maxBrowser = $derived(
    Math.max(1, ...data.visitors.browserSplit.map((row) => Number(row.visitors ?? 0))),
  );

  function n(value: number | null | undefined): string {
    return Number(value ?? 0).toLocaleString();
  }

  function pct(value: number, max: number): number {
    return Math.max(4, Math.round((Number(value || 0) / max) * 100));
  }
</script>

<svelte:head><title>Admin · Analytics · {data.app?.name ?? data.slug} · Shippie</title></svelte:head>

<header class="header">
  <p class="eyebrow"><a class="back" href="/admin/analytics">← Analytics</a></p>
  <h1>{data.app?.name ?? data.slug}</h1>
  <p class="lede">
    Aggregate, anonymous — no per-user trails, no content. Scoped to this one app
    for the last {data.rangeDays} days.
  </p>
  {#if data.app}
    <p class="meta">
      <code>{data.app.slug}</code> · {data.app.category} · {data.app.visibilityScope}
    </p>
  {/if}
</header>

{#if data.status === 'unavailable'}
  <section class="empty">
    <h2>Analytics unavailable</h2>
    <p>D1 is not bound in this environment.</p>
  </section>
{:else}
  <section class="stat-grid" aria-label="Aggregate metrics for this app">
    <article>
      <span>Total events</span>
      <strong>{n(data.analytics.totalEvents)}</strong>
    </article>
    <article>
      <span>Open-like events</span>
      <strong>{n(data.analytics.opens)}</strong>
    </article>
    <article>
      <span>Accepted installs</span>
      <strong>{n(data.analytics.installs)}</strong>
    </article>
    <article>
      <span>Anonymous sessions</span>
      <strong>{n(data.analytics.anonSessions)}</strong>
      <p>counted, never shown</p>
    </article>
  </section>

  {#if data.analytics.lastSeen}
    <p class="last-seen">Last event seen {data.analytics.lastSeen}.</p>
  {/if}

  <section class="two-col">
    <div class="panel">
      <div class="section-head">
        <h2>Daily shape</h2>
        <p>Event volume without user-level trails.</p>
      </div>
      {#if data.analytics.dailyShape.length > 0}
        <div class="bars" role="list">
          {#each data.analytics.dailyShape as row (row.day)}
            <div class="bar-row" role="listitem">
              <time>{row.day}</time>
              <div class="bar-track" aria-label={`${row.events} events`}>
                <span style={`width:${pct(row.events, maxDaily)}%`}></span>
              </div>
              <strong>{n(row.events)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No analytics events for this app in this window.</p>
      {/if}
    </div>

    <div class="panel">
      <div class="section-head">
        <h2>Event mix</h2>
        <p>Most common accepted event names.</p>
      </div>
      {#if data.analytics.eventMix.length > 0}
        <div class="bars" role="list">
          {#each data.analytics.eventMix as row (row.eventName)}
            <div class="bar-row mix" role="listitem">
              <code>{row.eventName}</code>
              <div class="bar-track" aria-label={`${row.count} events`}>
                <span style={`width:${pct(row.count, maxMix)}%`}></span>
              </div>
              <strong>{n(row.count)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No event names yet.</p>
      {/if}
    </div>
  </section>

  <section class="two-col" aria-label="Anonymous visitor insight">
    <div class="panel">
      <div class="section-head">
        <h2>Visitors by device</h2>
        <p>{n(data.visitors.uniqueVisitors)} unique · anonymous, no tracking.</p>
      </div>
      {#if data.visitors.deviceSplit.length > 0}
        <div class="bars" role="list">
          {#each data.visitors.deviceSplit as row (row.label)}
            <div class="bar-row" role="listitem">
              <time>{row.label}</time>
              <div class="bar-track" aria-label={`${row.visitors} visitors`}>
                <span style={`width:${pct(row.visitors, maxDevice)}%`}></span>
              </div>
              <strong>{n(row.visitors)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No visits recorded for this app yet.</p>
      {/if}
    </div>

    <div class="panel">
      <div class="section-head">
        <h2>Visitors by browser</h2>
        <p>Coarse classes only — privacy-first.</p>
      </div>
      {#if data.visitors.browserSplit.length > 0}
        <div class="bars" role="list">
          {#each data.visitors.browserSplit as row (row.label)}
            <div class="bar-row" role="listitem">
              <time>{row.label}</time>
              <div class="bar-track" aria-label={`${row.visitors} visitors`}>
                <span style={`width:${pct(row.visitors, maxBrowser)}%`}></span>
              </div>
              <strong>{n(row.visitors)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No visits yet.</p>
      {/if}
    </div>
  </section>
{/if}

<style>
  .header { margin-bottom: 1.5rem; }
  .eyebrow {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--sunset, #E8603C);
    margin: 0;
  }
  .back { color: inherit; text-decoration: none; }
  .back:hover { color: var(--marigold, #E8C547); }
  h1,
  h2 {
    font-family: var(--font-heading);
    letter-spacing: -0.02em;
  }
  h1 { font-size: var(--text-title); margin: 0.25rem 0 0.5rem; }
  h2 { font-size: var(--text-subhead); margin: 0; }
  .lede,
  .muted,
  .section-head p,
  .last-seen { color: var(--text-secondary, #B8A88F); }
  .lede { font-size: var(--text-body); }
  .meta {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    color: var(--text-secondary, #B8A88F);
    margin: 0.25rem 0 0;
  }
  .meta code { color: var(--marigold, #E8C547); }
  .last-seen { font-size: var(--text-small); margin: 0 0 1rem; }
  .panel,
  .stat-grid article,
  .empty {
    border: 1px solid var(--border-light, #2A251E);
    background: rgba(255,255,255,0.02);
  }
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .stat-grid article { padding: 1rem; display: grid; gap: 0.45rem; }
  .stat-grid span,
  .bar-row time {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .stat-grid strong { font-family: var(--font-heading, Georgia, serif); font-size: var(--text-heading); }
  .stat-grid p { margin: 0; color: var(--text-secondary, #B8A88F); font-size: var(--text-small); }
  .two-col {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 1rem;
    margin-bottom: 1rem;
  }
  .panel { padding: 1rem; margin-bottom: 1rem; }
  .section-head { display: flex; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; }
  .section-head p { margin: 0; font-size: var(--text-body); }
  .bars { display: grid; gap: 0.7rem; }
  .bar-row {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr) 56px;
    gap: 0.75rem;
    align-items: center;
  }
  .bar-row.mix { grid-template-columns: 140px minmax(0, 1fr) 56px; }
  .bar-row code { color: var(--marigold, #E8C547); font-size: var(--text-small); overflow: hidden; text-overflow: ellipsis; }
  .bar-track { height: 9px; border: 1px solid var(--border-light, #2A251E); }
  .bar-track span { display: block; height: 100%; background: var(--sunset, #E8603C); }
  .empty { padding: 2rem; }
  @media (max-width: 1024px) {
    .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .two-col { grid-template-columns: 1fr; }
  }
  @media (max-width: 640px) {
    .stat-grid { grid-template-columns: 1fr; }
    .bar-row,
    .bar-row.mix { grid-template-columns: 1fr; }
  }
</style>
