<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const maxByAppBytes = $derived(
    Math.max(1, ...(data.overview?.byApp ?? []).map((r) => Number(r.bytes ?? 0))),
  );

  function n(value: number | null | undefined): string {
    return Number(value ?? 0).toLocaleString();
  }

  function pct(value: number, max: number): number {
    return Math.max(4, Math.round((Number(value || 0) / max) * 100));
  }

  function kb(bytes: number | null | undefined): string {
    const b = Number(bytes ?? 0);
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  }
</script>

<svelte:head><title>Admin · Vault · Shippie</title></svelte:head>

<header class="header">
  <p class="eyebrow">Admin · Vault</p>
  <h1>Vault usage</h1>
  <p class="lede">
    Anonymous aggregate metrics for the zero-knowledge backup primitive.
    All figures are counts and byte sums — no identity trail, no content access.
  </p>
</header>

{#if data.status === 'unavailable'}
  <section class="empty">
    <h2>Vault metrics unavailable</h2>
    <p>D1 is not bound in this environment, or the vault tables are not yet migrated.</p>
  </section>
{:else if data.overview}
  <section class="ethos">
    <div>
      <p class="eyebrow">Privacy posture</p>
      <h2>A hash of a key, nothing more.</h2>
    </div>
    <p class="ethos-note">
      All figures are anonymous aggregates — Shippie stores only a hash of each identity's
      public key, never who they are. No email, name, IP, or user-agent is recorded.
      These numbers tell you how the vault is growing, not who is using it.
    </p>
  </section>

  <section class="stat-grid" aria-label="Vault aggregate metrics">
    <article>
      <span>Vault users</span>
      <strong>{n(data.overview.users)}</strong>
      <p>distinct key-derived identities</p>
    </article>
    <article>
      <span>Total encrypted storage</span>
      <strong>{kb(data.overview.bytes)}</strong>
      <p>{n(data.overview.objects)} backup objects</p>
    </article>
    <article>
      <span>Active sessions</span>
      <strong>{n(data.overview.activeSessions)}</strong>
      <p>not revoked, not expired</p>
    </article>
    <article>
      <span>Pending transfers</span>
      <strong>{n(data.overview.pendingTransfers)}</strong>
      <p>transfer envelopes in-flight</p>
    </article>
  </section>

  <section class="two-col">
    <div class="panel">
      <div class="section-head">
        <h2>Signups</h2>
        <p>New vault identities over time.</p>
      </div>
      <div class="stat-grid compact" aria-label="Signup trends">
        <article>
          <span>Last 7 days</span>
          <strong>{n(data.overview.signups7d)}</strong>
        </article>
        <article>
          <span>Last 30 days</span>
          <strong>{n(data.overview.signups30d)}</strong>
        </article>
      </div>
    </div>

    <div class="panel">
      <div class="section-head">
        <h2>Object stats</h2>
        <p>Encrypted backup sizes (ciphertext, not plaintext).</p>
      </div>
      <div class="stat-grid compact" aria-label="Object size stats">
        <article>
          <span>Average size</span>
          <strong>{kb(data.overview.avgBytes)}</strong>
        </article>
        <article>
          <span>Largest object</span>
          <strong>{kb(data.overview.maxBytes)}</strong>
        </article>
      </div>
    </div>
  </section>

  <section class="panel">
    <div class="section-head">
      <h2>Backups by app</h2>
      <p>Encrypted storage per app slug, largest first. Slugs are app identifiers, not user data.</p>
    </div>
    {#if data.overview.byApp.length > 0}
      <div class="bars" role="list">
        {#each data.overview.byApp as row (row.appSlug)}
          <div class="bar-row" role="listitem">
            <code class="slug">{row.appSlug}</code>
            <div class="bar-track" aria-label={`${row.backups} backups · ${kb(row.bytes)}`}>
              <span style={`width:${pct(row.bytes, maxByAppBytes)}%`}></span>
            </div>
            <span class="bar-label">
              <strong>{n(row.backups)}</strong>
              <small>{kb(row.bytes)}</small>
            </span>
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">No vault backups stored yet.</p>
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
  h2 {
    font-family: var(--font-heading);
    letter-spacing: -0.02em;
  }
  h1 { font-size: var(--text-title); margin: 0.25rem 0 0.5rem; }
  h2 { font-size: var(--text-subhead); margin: 0; }
  .lede,
  .muted,
  .section-head p,
  small { color: var(--text-secondary, #B8A88F); }
  .ethos,
  .panel,
  .stat-grid article,
  .empty {
    border: 1px solid var(--border-light, #2A251E);
    background: rgba(255,255,255,0.02);
  }
  .ethos {
    display: grid;
    grid-template-columns: minmax(220px, 0.7fr) minmax(0, 1fr);
    gap: 1.25rem;
    padding: 1.25rem;
    margin-bottom: 1rem;
    align-items: start;
  }
  .ethos-note {
    margin: 0;
    color: var(--text-secondary, #B8A88F);
    font-size: var(--text-small);
    line-height: 1.6;
  }
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .stat-grid.compact {
    margin-bottom: 0;
    grid-template-columns: repeat(2, minmax(0, 1fr));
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
  .two-col {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 1rem;
    margin-bottom: 1rem;
  }
  .panel { padding: 1rem; margin-bottom: 1rem; }
  .section-head { display: flex; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; align-items: baseline; }
  .section-head p { margin: 0; font-size: var(--text-body); }
  .bars { display: grid; gap: 0.75rem; }
  .bar-row {
    display: grid;
    grid-template-columns: 140px minmax(0, 1fr) 100px;
    gap: 0.75rem;
    align-items: center;
    border-top: 1px solid var(--border-light, #2A251E);
    padding-top: 0.75rem;
  }
  .slug {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    color: var(--marigold, #E8C547);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bar-track { height: 9px; border: 1px solid var(--border-light, #2A251E); }
  .bar-track span { display: block; height: 100%; background: var(--sunset, #E8603C); }
  .bar-label {
    display: grid;
    gap: 0.1rem;
    text-align: right;
  }
  .bar-label strong { font-family: var(--font-heading, Georgia, serif); }
  .bar-label small { color: var(--text-secondary, #B8A88F); font-size: var(--text-caption); }
  .empty { padding: 2rem; }
  @media (max-width: 1024px) {
    .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .two-col,
    .ethos { grid-template-columns: 1fr; }
  }
  @media (max-width: 640px) {
    .stat-grid { grid-template-columns: 1fr; }
    .bar-row { grid-template-columns: 1fr; }
    .bar-label { text-align: left; }
  }
</style>
