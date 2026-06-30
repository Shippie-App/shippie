<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // ── Formatting helpers ────────────────────────────────────────────────────

  /** Format a USD amount. Sub-cent values use 4 decimal places; larger use 2. */
  function usd(value: number | null | undefined): string {
    const v = Number(value ?? 0);
    if (v === 0) return '$0.0000';
    if (v < 0.01) return `$${v.toFixed(4)}`;
    return `$${v.toFixed(2)}`;
  }

  /** Integer formatter with thousands separators. */
  function n(value: number | null | undefined): string {
    return Number(value ?? 0).toLocaleString();
  }

  /** Percentage — 0–1 input → "XX.X%" */
  function pct(value: number | null | undefined): string {
    return `${(Number(value ?? 0) * 100).toFixed(1)}%`;
  }

  /** Latency formatter. */
  function ms(value: number | null | undefined): string {
    if (value == null) return '—';
    return `${Math.round(Number(value))} ms`;
  }

  // ── Bar chart helpers ─────────────────────────────────────────────────────

  const maxDailyUsd = $derived(
    Math.max(
      0.0001,
      ...(data.overview?.daily ?? []).map((r) => Number(r.usd ?? 0)),
    ),
  );

  const maxRouteUsd = $derived(
    Math.max(
      0.0001,
      ...(data.overview?.byRoute ?? []).map((r) => Number(r.usd ?? 0)),
    ),
  );

  const maxModelUsd = $derived(
    Math.max(
      0.0001,
      ...(data.overview?.byModel ?? []).map((r) => Number(r.usd ?? 0)),
    ),
  );

  const maxAppUsd = $derived(
    Math.max(
      0.0001,
      ...(data.overview?.byApp ?? []).map((r) => Number(r.usd ?? 0)),
    ),
  );

  function barPct(value: number, max: number): number {
    return Math.max(4, Math.round((Number(value || 0) / max) * 100));
  }
</script>

<svelte:head><title>Admin · AI Cost · Shippie</title></svelte:head>

<header class="header">
  <p class="eyebrow">Admin · AI Cost</p>
  <h1>AI cost tracking</h1>
  <p class="lede">
    Per-call spend, call volume, cache performance, and source ingestion costs.
    Budget caps in router.ts are now active — data loss is plugged.
  </p>
</header>

{#if data.status === 'unavailable'}
  <section class="empty panel">
    <h2>AI cost data unavailable</h2>
    <p>D1 is not bound in this environment, or the ai_usage_events tables are not yet migrated.</p>
    <p>Run <code>bun run db:migrate:local</code> (or apply migration 0109) to activate cost capture.</p>
  </section>
{:else if data.overview}
  {@const o = data.overview}

  <!-- ── Headline spend cards ─────────────────────────────────────────── -->
  <section class="stat-grid" aria-label="AI spend summary">
    <article>
      <span>Today</span>
      <strong>{usd(o.today.usd)}</strong>
      <p>{n(o.today.calls)} calls</p>
    </article>
    <article>
      <span>Last 7 days</span>
      <strong>{usd(o.last7d.usd)}</strong>
      <p>{n(o.last7d.calls)} calls</p>
    </article>
    <article>
      <span>Last 30 days</span>
      <strong>{usd(o.last30d.usd)}</strong>
      <p>{n(o.last30d.calls)} calls</p>
    </article>
    <article>
      <span>All time</span>
      <strong>{usd(o.allTime.usd)}</strong>
      <p>{n(o.allTime.calls)} calls</p>
    </article>
    <article>
      <span>Cache hit (7d)</span>
      <strong>{pct(o.cacheHitRate)}</strong>
      <p>of calls served from cache</p>
    </article>
    <article>
      <span>Avg latency (7d)</span>
      <strong>{ms(o.avgLatencyMs)}</strong>
      <p>non-cached calls only</p>
    </article>
  </section>

  <!-- ── 30-day daily spend mini-trend ───────────────────────────────── -->
  <section class="panel daily-panel">
    <div class="section-head">
      <h2>Daily spend (30 days)</h2>
      <p>Cost per day, Workers AI is cheap — expect sub-cent values.</p>
    </div>
    {#if o.daily.length > 0}
      <div class="bars" role="list">
        {#each o.daily as row (row.day)}
          <div class="bar-row" role="listitem">
            <time>{row.day}</time>
            <div class="bar-track" aria-label={`${usd(row.usd)} on ${row.day}`}>
              <span style={`width:${barPct(row.usd, maxDailyUsd)}%`}></span>
            </div>
            <strong>{usd(row.usd)}</strong>
            <small>{n(row.calls)} calls</small>
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">No AI calls in the last 30 days. Make some AI calls to see cost data here.</p>
    {/if}
  </section>

  <!-- ── Spend breakdowns ─────────────────────────────────────────────── -->
  <div class="two-col">

    <!-- By route -->
    <section class="panel">
      <div class="section-head">
        <h2>Spend by route</h2>
        <p>Top 20 routes by estimated cost.</p>
      </div>
      {#if o.byRoute.length > 0}
        <div class="breakdown-list" aria-label="Spend by route">
          {#each o.byRoute as row (row.routeKey)}
            <div class="breakdown-row">
              <div class="breakdown-label">
                <code>{row.routeKey}</code>
                <small>{n(row.calls)} calls</small>
              </div>
              <div class="bar-track" aria-label={`${usd(row.usd)}`}>
                <span style={`width:${barPct(row.usd, maxRouteUsd)}%`}></span>
              </div>
              <strong class="breakdown-usd">{usd(row.usd)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No route data yet.</p>
      {/if}
    </section>

    <!-- By model -->
    <section class="panel">
      <div class="section-head">
        <h2>Spend by model</h2>
        <p>Top 20 models by estimated cost.</p>
      </div>
      {#if o.byModel.length > 0}
        <div class="breakdown-list" aria-label="Spend by model">
          {#each o.byModel as row (row.modelId)}
            <div class="breakdown-row">
              <div class="breakdown-label">
                <code>{row.modelId}</code>
                <small>{n(row.calls)} calls</small>
              </div>
              <div class="bar-track" aria-label={`${usd(row.usd)}`}>
                <span style={`width:${barPct(row.usd, maxModelUsd)}%`}></span>
              </div>
              <strong class="breakdown-usd">{usd(row.usd)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No model data yet.</p>
      {/if}
    </section>

  </div>

  <!-- By app + source ingestion -->
  <div class="two-col">

    <!-- By app -->
    <section class="panel">
      <div class="section-head">
        <h2>Spend by app</h2>
        <p>Top 20 apps by estimated cost.</p>
      </div>
      {#if o.byApp.length > 0}
        <div class="breakdown-list" aria-label="Spend by app">
          {#each o.byApp as row (row.appSlug)}
            <div class="breakdown-row">
              <div class="breakdown-label">
                <span>{row.appSlug}</span>
                <small>{n(row.calls)} calls</small>
              </div>
              <div class="bar-track" aria-label={`${usd(row.usd)}`}>
                <span style={`width:${barPct(row.usd, maxAppUsd)}%`}></span>
              </div>
              <strong class="breakdown-usd">{usd(row.usd)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No per-app spend yet.</p>
      {/if}
    </section>

    <!-- Source ingestion (cannon AI news pipeline etc.) -->
    <section class="panel">
      <div class="section-head">
        <h2>Source ingestion (30d)</h2>
        <p>AI cost from background ingestion pipelines (e.g. Cannon news).</p>
      </div>
      {#if o.sources.length > 0}
        <div class="source-list" aria-label="Source ingestion">
          <div class="source-head">
            <span>Kind</span>
            <span>Events</span>
            <span>Items new</span>
            <span>Cost</span>
          </div>
          {#each o.sources as row (row.sourceKind)}
            <div class="source-row">
              <code>{row.sourceKind}</code>
              <span>{n(row.events)}</span>
              <span>{n(row.itemsNew)}</span>
              <strong>{usd(row.usd)}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <p class="muted">No ingestion events in the last 30 days.</p>
      {/if}
    </section>

  </div>

  <!-- ── Budget caps note ──────────────────────────────────────────────── -->
  <section class="panel caps-note">
    <div class="section-head">
      <h2>Active budget caps</h2>
      <p>Enforced by budgetAllows() in router.ts reading ai_usage_events.</p>
    </div>
    <div class="caps-grid">
      <div class="cap-row cap-head">
        <span>Route key</span>
        <span>Daily call cap</span>
        <span>Daily USD cap</span>
      </div>
      <div class="cap-row"><code>cannon-news-summarise</code><span>600</span><span>$5.00</span></div>
      <div class="cap-row"><code>cannon-news-verify</code><span>600</span><span>$5.00</span></div>
      <div class="cap-row"><code>wayfarer-city-guide-generate</code><span>1,000</span><span>$25.00</span></div>
      <div class="cap-row"><code>wayfarer-city-guide-expand</code><span>2,000</span><span>$15.00</span></div>
      <div class="cap-row"><code>wayfarer-city-guide-repair-json</code><span>1,000</span><span>$10.00</span></div>
      <div class="cap-row cap-uncapped">
        <code>shippie-generic-*</code>
        <span class="muted">uncapped</span>
        <span class="muted">uncapped</span>
      </div>
    </div>
    <p class="muted cap-note-footer">
      Generic routes have no caps — they run on the smallest model (cf-llama-3-1-8b)
      and are expected to be negligible cost. Monitor All-time spend above and add caps
      if generic usage grows unexpectedly.
    </p>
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
  h1,
  h2 {
    font-family: var(--font-heading);
    letter-spacing: -0.02em;
  }
  h1 { font-size: var(--text-title); margin: 0.25rem 0 0.5rem; }
  h2 { font-size: var(--text-subhead); margin: 0; }
  .lede,
  .muted,
  .section-head p { color: var(--text-secondary, #B8A88F); }
  code { color: var(--marigold, #E8C547); }

  .panel,
  .stat-grid article,
  .empty {
    border: 1px solid var(--border-light, #2A251E);
    background: rgba(255,255,255,0.02);
  }
  .panel { padding: 1rem; margin-bottom: 1rem; }
  .section-head {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
  }
  .section-head p { margin: 0; font-size: var(--text-body); }

  /* ── Stat grid ─────────────────────────────────────────────────────── */
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .stat-grid article { padding: 1rem; display: grid; gap: 0.45rem; }
  .stat-grid span {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .stat-grid strong { font-family: var(--font-heading, Georgia, serif); font-size: var(--text-heading); }
  .stat-grid p {
    margin: 0;
    color: var(--text-secondary, #B8A88F);
    font-size: var(--text-small);
  }

  /* ── Daily bars ────────────────────────────────────────────────────── */
  .bars { display: grid; gap: 0.55rem; }
  .bar-row {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr) 80px 72px;
    gap: 0.75rem;
    align-items: center;
  }
  .bar-row time {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    color: var(--text-secondary, #B8A88F);
  }
  .bar-row small { color: var(--text-secondary, #B8A88F); font-size: var(--text-caption); }
  .bar-track { height: 9px; border: 1px solid var(--border-light, #2A251E); }
  .bar-track span { display: block; height: 100%; background: var(--sunset, #E8603C); }

  /* ── Two-col layout ────────────────────────────────────────────────── */
  .two-col {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 1rem;
    margin-bottom: 1rem;
  }

  /* ── Breakdown lists (by route / model / app) ──────────────────────── */
  .breakdown-list { display: grid; gap: 0.65rem; }
  .breakdown-row {
    display: grid;
    grid-template-columns: minmax(160px, 1fr) minmax(0, 1fr) 80px;
    gap: 0.75rem;
    align-items: center;
    border-top: 1px solid var(--border-light, #2A251E);
    padding-top: 0.65rem;
  }
  .breakdown-label { display: grid; gap: 0.15rem; min-width: 0; overflow: hidden; }
  .breakdown-label code,
  .breakdown-label span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-small); }
  .breakdown-label small { color: var(--text-secondary, #B8A88F); font-size: var(--text-caption); }
  .breakdown-usd { text-align: right; font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--text-small); }

  /* ── Source ingestion table ────────────────────────────────────────── */
  .source-list { display: grid; gap: 0; }
  .source-head,
  .source-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 80px 90px 80px;
    gap: 0.75rem;
    align-items: center;
    padding: 0.6rem 0;
    border-top: 1px solid var(--border-light, #2A251E);
  }
  .source-head span {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .source-row code { font-size: var(--text-small); }
  .source-row span { font-size: var(--text-small); color: var(--text-secondary, #B8A88F); }
  .source-row strong { font-size: var(--text-small); font-family: var(--font-mono, ui-monospace, monospace); }

  /* ── Budget caps note ──────────────────────────────────────────────── */
  .caps-grid { display: grid; gap: 0; }
  .cap-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 120px 120px;
    gap: 0.75rem;
    align-items: center;
    padding: 0.6rem 0;
    border-top: 1px solid var(--border-light, #2A251E);
  }
  .cap-head span {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .cap-row code { font-size: var(--text-small); }
  .cap-row span:not(:first-child) { font-size: var(--text-small); }
  .cap-uncapped code { color: var(--text-secondary, #B8A88F); }
  .cap-note-footer { margin: 0.75rem 0 0; font-size: var(--text-small); }

  .empty { padding: 2rem; }

  @media (max-width: 1024px) {
    .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .two-col { grid-template-columns: 1fr; }
  }
  @media (max-width: 640px) {
    .stat-grid { grid-template-columns: 1fr; }
    .bar-row { grid-template-columns: 1fr; }
    .breakdown-row { grid-template-columns: 1fr auto; }
    .breakdown-row .bar-track { display: none; }
    .cap-row,
    .source-head,
    .source-row { grid-template-columns: 1fr auto; }
    .cap-row span:last-child,
    .source-row span:nth-child(2) { display: none; }
  }
</style>
