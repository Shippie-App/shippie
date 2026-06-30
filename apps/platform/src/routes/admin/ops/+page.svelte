<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  /** Compact relative-time, e.g. "3m ago", "2h ago", "—". */
  function ago(iso: string | null | undefined): string {
    if (!iso) return '—';
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return '—';
    const diff = Date.now() - ms;
    if (diff < 0) return 'just now';
    const s = Math.round(diff / 1000);
    if (s < 60) return `${s}s ago`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h}h ago`;
    return `${Math.round(h / 24)}d ago`;
  }

  /** Duration in ms → human "820 ms" / "2.4 s". */
  function dur(value: number | null | undefined): string {
    if (value == null) return '—';
    if (value < 1000) return `${Math.round(value)} ms`;
    return `${(value / 1000).toFixed(1)} s`;
  }

  function num(value: number | null | undefined): string {
    return value == null ? '—' : Number(value).toLocaleString();
  }

  /** Truncate a long error to a single readable line. */
  function shortError(msg: string | null | undefined): string {
    if (!msg) return '';
    const firstLine = msg.split('\n')[0] ?? msg;
    return firstLine.length > 160 ? `${firstLine.slice(0, 157)}…` : firstLine;
  }

  function statusClass(status: string | null): string {
    if (status === 'success') return 'ok';
    if (status === 'failed') return 'fail';
    if (status === 'running') return 'run';
    return 'none';
  }
</script>

<svelte:head><title>Admin · Ops / Cron · Shippie</title></svelte:head>

<header class="header">
  <p class="eyebrow">Admin · Ops / Cron</p>
  <h1>Scheduled jobs</h1>
  <p class="lede">
    Per-handler health from <code>cron_runs</code> — last run, status, duration,
    items processed, and a 24h success/fail tally. The Cloudflare scheduled
    triggers fire every 5 min, hourly, and daily at 04:00 UTC.
  </p>
</header>

{#if data.status === 'unavailable' || !data.view}
  <section class="empty panel">
    <h2>Cron data unavailable</h2>
    <p>D1 is not bound in this environment, or the <code>cron_runs</code> table is not yet migrated.</p>
    <p>Run <code>bun run db:migrate:local</code> (migration 0030) to activate cron observability.</p>
  </section>
{:else}
  {@const v = data.view}

  <section class="stat-grid" aria-label="Cron summary">
    <article>
      <span>Handlers</span>
      <strong>{v.handlers.length}</strong>
      <p>{v.handlers.filter((h) => h.hasRun).length} have run</p>
    </article>
    <article>
      <span>Recent failures</span>
      <strong>{v.recentFailures.length}</strong>
      <p>last {v.recentFailures.length === 1 ? 'failure' : 'failures'} across all jobs</p>
    </article>
    <article>
      <span>Last activity</span>
      <strong>{ago(v.lastActivityAt)}</strong>
      <p>{num(v.totalRunsConsidered)} runs in view</p>
    </article>
  </section>

  <!-- ── Per-handler health ───────────────────────────────────────────── -->
  <section class="panel">
    <div class="section-head"><h2>Handlers</h2></div>
    <div class="cron-list">
      <div class="cron-head">
        <span>Handler</span>
        <span>Cadence</span>
        <span>Last run</span>
        <span>Status</span>
        <span>Duration</span>
        <span>Items</span>
        <span>24h ✓ / ✗</span>
      </div>
      {#each v.handlers as h (h.handler)}
        <div class="cron-row" class:row-fail={h.lastStatus === 'failed'} class:row-idle={!h.hasRun}>
          <div class="cron-handler">
            <code>{h.handler}</code>
            {#if h.note}<small class="note">{h.note}</small>{/if}
            {#if h.lastError}<small class="err">{shortError(h.lastError)}</small>{/if}
          </div>
          <span class="cadence">
            <code>{h.cronString}</code>
            <small>{h.cadenceLabel}</small>
          </span>
          <span class="muted">{ago(h.lastRunAt)}</span>
          <span class="badge {statusClass(h.lastStatus)}">{h.lastStatus ?? 'never run'}</span>
          <span class="mono">{dur(h.lastDurationMs)}</span>
          <span class="mono">{num(h.lastItemsProcessed)}</span>
          <span class="mono tally">
            <span class="ok-count">{h.successes24h}</span>
            <span class="sep">/</span>
            <span class:fail-count={h.failures24h > 0}>{h.failures24h}</span>
          </span>
        </div>
      {/each}
    </div>
  </section>

  <!-- ── Recent failures ──────────────────────────────────────────────── -->
  <section class="panel">
    <div class="section-head">
      <h2>Recent failures</h2>
      <p>Last {v.recentFailures.length} failed run{v.recentFailures.length === 1 ? '' : 's'} across all handlers.</p>
    </div>
    {#if v.recentFailures.length === 0}
      <p class="muted">No failures recorded. 🎉</p>
    {:else}
      <div class="fail-list">
        {#each v.recentFailures as f (f.id)}
          <div class="fail-row">
            <div class="fail-meta">
              <code>{f.handler}</code>
              <small>{ago(f.startedAt)} · <code>{f.cronString}</code> · {dur(f.durationMs)}</small>
            </div>
            <p class="fail-msg">{shortError(f.errorMessage) || '(no error message)'}</p>
          </div>
        {/each}
      </div>
    {/if}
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
  h2 { font-family: var(--font-heading); letter-spacing: -0.02em; }
  h1 { font-size: var(--text-title); margin: 0.25rem 0 0.5rem; }
  h2 { font-size: var(--text-subhead); margin: 0; }
  .lede,
  .muted,
  .section-head p { color: var(--text-secondary, #B8A88F); }
  code { color: var(--marigold, #E8C547); font-family: var(--font-mono, ui-monospace, monospace); }

  .panel,
  .stat-grid article,
  .empty {
    border: 1px solid var(--border-light, #2A251E);
    background: rgba(255,255,255,0.02);
  }
  .panel { padding: 1rem; margin-bottom: 1rem; }
  .empty { padding: 2rem; }
  .section-head {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    flex-wrap: wrap;
  }
  .section-head p { margin: 0; font-size: var(--text-body); }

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
  .stat-grid p { margin: 0; color: var(--text-secondary, #B8A88F); font-size: var(--text-small); }

  /* ── Handler table ─────────────────────────────────────────────────── */
  .cron-list { display: grid; gap: 0; }
  .cron-head,
  .cron-row {
    display: grid;
    grid-template-columns: minmax(0, 2.2fr) minmax(120px, 1.1fr) 84px 92px 76px 64px 84px;
    gap: 0.75rem;
    align-items: start;
    padding: 0.65rem 0;
    border-top: 1px solid var(--border-light, #2A251E);
  }
  .cron-head span {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .cron-row { font-size: var(--text-small); }
  .cron-row.row-fail { background: rgba(232, 96, 60, 0.06); }
  .cron-row.row-idle { opacity: 0.72; }
  .cron-handler { display: grid; gap: 0.2rem; min-width: 0; }
  .cron-handler code { font-size: var(--text-small); }
  .cron-handler .note { color: var(--marigold, #E8C547); font-size: var(--text-caption); line-height: 1.35; }
  .cron-handler .err { color: var(--sunset, #E8603C); font-size: var(--text-caption); overflow: hidden; text-overflow: ellipsis; }
  .cadence { display: grid; gap: 0.15rem; }
  .cadence code { font-size: var(--text-caption); }
  .cadence small { color: var(--text-secondary, #B8A88F); font-size: var(--text-caption); }
  .mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--text-small); }
  .muted { font-size: var(--text-small); }
  .tally { display: inline-flex; gap: 0.25rem; }
  .tally .ok-count { color: var(--text, #EDE4D3); }
  .tally .sep { color: var(--text-secondary, #B8A88F); }
  .tally .fail-count { color: var(--sunset, #E8603C); font-weight: 600; }

  .badge {
    align-self: start;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    border-radius: var(--r-row, 11px);
    padding: 2px 8px;
    border: 1px solid var(--border-light, #2A251E);
    white-space: nowrap;
  }
  .badge.ok { color: #6FCF8E; border-color: rgba(111, 207, 142, 0.4); background: rgba(111, 207, 142, 0.1); }
  .badge.fail { color: var(--sunset, #E8603C); border-color: rgba(232, 96, 60, 0.4); background: rgba(232, 96, 60, 0.1); }
  .badge.run { color: var(--marigold, #E8C547); border-color: rgba(232, 197, 71, 0.4); background: rgba(232, 197, 71, 0.1); }
  .badge.none { color: var(--text-secondary, #B8A88F); }

  /* ── Failures ──────────────────────────────────────────────────────── */
  .fail-list { display: grid; gap: 0; }
  .fail-row {
    display: grid;
    gap: 0.25rem;
    padding: 0.65rem 0;
    border-top: 1px solid var(--border-light, #2A251E);
  }
  .fail-meta { display: flex; gap: 0.6rem; align-items: baseline; flex-wrap: wrap; }
  .fail-meta code { font-size: var(--text-small); }
  .fail-meta small { color: var(--text-secondary, #B8A88F); font-size: var(--text-caption); }
  .fail-msg {
    margin: 0;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    color: var(--sunset, #E8603C);
    overflow-wrap: anywhere;
  }

  @media (max-width: 1024px) {
    .stat-grid { grid-template-columns: 1fr; }
    .cron-head { display: none; }
    .cron-row {
      grid-template-columns: 1fr auto;
      gap: 0.35rem 0.75rem;
    }
    .cron-handler { grid-column: 1 / -1; }
    .cadence { grid-column: 1 / -1; }
  }
</style>
