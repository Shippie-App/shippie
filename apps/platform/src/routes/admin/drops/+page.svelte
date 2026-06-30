<script lang="ts">
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const number = new Intl.NumberFormat('en');
  const bytes = new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1,
  });

  // Per-drop metadata drawer: the `overview` action returns { overviewId, overview }.
  const overviewId = $derived(form && 'overviewId' in form ? form.overviewId : null);
  const overview = $derived(form && 'overview' in form ? form.overview : null);
</script>

<svelte:head><title>Admin - Drops - Shippie</title></svelte:head>

<header class="header">
  <p class="eyebrow">Admin - Drops</p>
  <h1>Drops</h1>
  <p class="lede">{number.format(data.stats.total)} total - {number.format(data.stats.last_24h)} created in 24h</p>
</header>

{#if data.unavailable}
  <p class="notice">{data.unavailable}</p>
{/if}

{#if form?.error}
  <p class="notice error">{form.error}</p>
{/if}

<div class="moderation-link">
  <div>
    <p class="eyebrow">Moderation</p>
    <strong>{number.format(data.openReportCount)} open drop report{data.openReportCount === 1 ? '' : 's'}</strong>
  </div>
  <a class="btn" href="/admin/moderation?tab=drop-reports">Open in moderation inbox →</a>
</div>

<section class="stats" aria-label="Drop state totals">
  <div class="stat">
    <span>Live</span>
    <strong>{number.format(data.stats.live)}</strong>
  </div>
  <div class="stat">
    <span>Expired</span>
    <strong>{number.format(data.stats.expired)}</strong>
  </div>
  <div class="stat">
    <span>Deleted</span>
    <strong>{number.format(data.stats.deleted)}</strong>
  </div>
  <div class="stat">
    <span>Suspended</span>
    <strong>{number.format(data.stats.suspended)}</strong>
  </div>
  <div class="stat">
    <span>Bytes</span>
    <strong>{bytes.format(data.stats.total_bytes)}</strong>
  </div>
  <div class="stat">
    <span>Files</span>
    <strong>{number.format(data.stats.total_files)}</strong>
  </div>
</section>

<section class="split">
  <div>
    <div class="section-heading">
      <p class="eyebrow">24h source mix</p>
      <h2>Agent Paths</h2>
    </div>
    <table>
      <thead>
        <tr>
          <th>Source</th>
          <th>Count</th>
          <th>Bytes</th>
        </tr>
      </thead>
      <tbody>
        {#each data.bySource as row (row.source)}
          <tr>
            <td>{row.source}</td>
            <td>{number.format(row.count)}</td>
            <td>{bytes.format(row.totalBytes)}</td>
          </tr>
        {:else}
          <tr><td colspan="3" class="empty">No Drops in this window.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div>
    <div class="section-heading">
      <p class="eyebrow">Privacy modes</p>
      <h2>Guarantee Split</h2>
    </div>
    <div class="mode-grid">
      <div class="mode">
        <span>Shareable</span>
        <strong>{number.format(data.stats.shareable)}</strong>
      </div>
      <div class="mode">
        <span>Sealed</span>
        <strong>{number.format(data.stats.sealed)}</strong>
      </div>
    </div>
  </div>
</section>

<section>
  <div class="section-heading">
    <p class="eyebrow">Latest</p>
    <h2>Recent Drops</h2>
  </div>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Title</th>
          <th>Source</th>
          <th>Privacy</th>
          <th>State</th>
          <th>Scan</th>
          <th>Files</th>
          <th>Bytes</th>
          <th>Expires</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {#each data.recent as drop (drop.id)}
          <tr class:open-row={overviewId === drop.id}>
            <td><code>{drop.id}</code></td>
            <td>{drop.title ?? 'Untitled'}</td>
            <td>{drop.source}</td>
            <td>{drop.privacy}</td>
            <td><span class="pill state-{drop.state}">{drop.state}</span></td>
            <td>{drop.scanStatus}</td>
            <td>{number.format(drop.fileCount)}</td>
            <td>{bytes.format(drop.totalBytes)}</td>
            <td>{new Date(drop.expiresAt).toLocaleString()}</td>
            <td class="actions">
              <form method="POST" action="?/overview">
                <input type="hidden" name="id" value={drop.id} />
                <button type="submit" class="btn">Details</button>
              </form>
              {#if drop.state === 'suspended'}
                <form method="POST" action="?/unsuspend">
                  <input type="hidden" name="id" value={drop.id} />
                  <button type="submit" class="btn">Unsuspend</button>
                </form>
              {:else if drop.state !== 'deleted'}
                <form method="POST" action="?/suspend">
                  <input type="hidden" name="id" value={drop.id} />
                  <button type="submit" class="btn">Suspend</button>
                </form>
              {/if}
            </td>
          </tr>
          {#if overviewId === drop.id}
            <tr class="drawer-row">
              <td colspan="10">
                {#if overview}
                  <div class="drawer" aria-label={`Metadata for drop ${drop.id}`}>
                    <p class="drawer-head">Drop metadata <span class="muted">· metadata only, no file content</span></p>
                    <dl class="drawer-grid">
                      <div><dt>State</dt><dd><span class="pill state-{overview.state}">{overview.state}</span></dd></div>
                      <div><dt>Privacy</dt><dd>{overview.privacy}</dd></div>
                      <div><dt>Scan</dt><dd>{overview.scanStatus}</dd></div>
                      <div><dt>Versions</dt><dd>{number.format(overview.versions)}</dd></div>
                      <div><dt>Files</dt><dd>{number.format(overview.files)}</dd></div>
                      <div><dt>Bytes</dt><dd>{bytes.format(overview.totalBytes)}</dd></div>
                      <div><dt>Open reports</dt><dd>{number.format(overview.openReports)}</dd></div>
                      <div><dt>Created</dt><dd>{overview.createdAt ? new Date(overview.createdAt).toLocaleString() : '—'}</dd></div>
                      <div><dt>Expires</dt><dd>{overview.expiresAt ? new Date(overview.expiresAt).toLocaleString() : '—'}</dd></div>
                    </dl>
                  </div>
                {:else}
                  <p class="empty">No metadata found for this drop.</p>
                {/if}
              </td>
            </tr>
          {/if}
        {:else}
          <tr><td colspan="10" class="empty">No Drops yet.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<section aria-label="Cards and collections traffic">
  <div class="section-heading">
    <p class="eyebrow">Cards &amp; collections</p>
    <h2>Response inboxes ({number.format(data.cardsTraffic.rows.length)})</h2>
  </div>

  <p class="boundary">
    Shippie can see <strong>that</strong> a collection has N responses — it cannot read them.
    Response content is stored opaque (encrypted); only the collection owner, as a named reader,
    can decrypt it. The counts below are metadata only.
  </p>

  <div class="stats activity" aria-label="Collection activity summary">
    <div class="stat">
      <span>Created</span>
      <strong>{number.format(data.cardsTraffic.activity.created)}</strong>
    </div>
    <div class="stat">
      <span>Live</span>
      <strong>{number.format(data.cardsTraffic.activity.live)}</strong>
    </div>
    <div class="stat">
      <span>Expired</span>
      <strong>{number.format(data.cardsTraffic.activity.expired)}</strong>
    </div>
    <div class="stat">
      <span>Suspended</span>
      <strong>{number.format(data.cardsTraffic.activity.suspended)}</strong>
    </div>
    <div class="stat">
      <span>Responses</span>
      <strong>{number.format(data.cardsTraffic.collectionStats.totalSubmissions)}</strong>
    </div>
    <div class="stat">
      <span>Collections</span>
      <strong>{number.format(data.cardsTraffic.collectionStats.total)}</strong>
    </div>
  </div>

  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Card</th>
          <th>Collection</th>
          <th>Owner</th>
          <th>Kind</th>
          <th>State</th>
          <th>Responses</th>
          <th>Expires</th>
          <th>Created</th>
          <th>Reader</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {#each data.cardsTraffic.rows as row (row.dropId)}
          <tr>
            <td>
              <code>{row.dropId}</code>
              {#if row.dropTitle}<span class="muted"> · {row.dropTitle}</span>{/if}
            </td>
            <td><code>{row.collectionId}</code></td>
            <td>{row.ownerUserId ?? '—'}</td>
            <td>{row.kind}</td>
            <td><span class="pill state-{row.collectionState}">{row.collectionState}</span></td>
            <td>{number.format(row.responseCount)}</td>
            <td>{row.expiresAt ? new Date(row.expiresAt).toLocaleString() : '—'}</td>
            <td>{row.createdAt ? new Date(row.createdAt).toLocaleString() : '—'}</td>
            <td>
              {#if row.adminIsReader}
                <span class="pill reader" title="You own this collection — decrypt-as-reader (not built here)"
                  >Named reader</span
                >
              {:else}
                <span class="muted">Opaque</span>
              {/if}
            </td>
            <td class="actions">
              {#if row.collectionState === 'suspended'}
                <form method="POST" action="?/unsuspend-collection">
                  <input type="hidden" name="collectionId" value={row.collectionId} />
                  <button type="submit" class="btn">Unsuspend</button>
                </form>
              {:else}
                <form method="POST" action="?/suspend-collection">
                  <input type="hidden" name="collectionId" value={row.collectionId} />
                  <button type="submit" class="btn">Suspend</button>
                </form>
              {/if}
              <form method="POST" action="?/extend-ttl">
                <input type="hidden" name="collectionId" value={row.collectionId} />
                <input type="hidden" name="days" value="30" />
                <button type="submit" class="btn">Extend 30d</button>
              </form>
              {#if row.collectionState !== 'expired'}
                <form method="POST" action="?/force-expire">
                  <input type="hidden" name="collectionId" value={row.collectionId} />
                  <button type="submit" class="btn danger">Force expire</button>
                </form>
              {/if}
            </td>
          </tr>
        {:else}
          <tr><td colspan="10" class="empty">No card-backed collections yet.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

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
  h1 {
    font-family: var(--font-heading);
    font-size: var(--text-title);
    margin: 0.25rem 0 0.5rem 0;
  }
  h2 {
    font-size: var(--text-subhead);
    margin: 0.2rem 0 0;
  }
  .lede,
  .notice,
  .empty {
    color: var(--text-secondary, #B8A88F);
    margin: 0;
  }
  .notice {
    border: 1px solid rgba(232, 197, 71, 0.3);
    background: rgba(232, 197, 71, 0.12);
    color: var(--marigold, #E8C547);
    padding: 0.75rem 1rem;
    margin-bottom: 1rem;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(6, minmax(120px, 1fr));
    gap: 1px;
    background: var(--border-light, #2A251E);
    margin-bottom: 2rem;
  }
  .stat,
  .mode {
    background: var(--surface, #1E1A15);
    padding: 1rem;
    min-height: 86px;
    box-sizing: border-box;
  }
  .stat span,
  .mode span {
    display: block;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .stat strong,
  .mode strong {
    display: block;
    margin-top: 0.35rem;
    font-size: var(--text-heading);
  }
  .split {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(240px, 0.65fr);
    gap: 2rem;
    margin-bottom: 2rem;
  }
  .section-heading {
    margin-bottom: 0.75rem;
  }
  .mode-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
    background: var(--border-light, #2A251E);
  }
  .table-wrap {
    overflow-x: auto;
    border: 1px solid var(--border-light, #2A251E);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    background: var(--surface, #1E1A15);
  }
  th,
  td {
    text-align: left;
    border-bottom: 1px solid var(--border-light, #2A251E);
    padding: 0.65rem 0.75rem;
    white-space: nowrap;
    font-size: var(--text-small);
  }
  th {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  code {
    font-family: var(--font-mono, ui-monospace, monospace);
    color: var(--marigold, #E8C547);
  }
  .pill {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-min);
    padding: 0 0.45rem;
    border: 1px solid var(--border-light, #2A251E);
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    text-transform: uppercase;
  }
  .state-live,
  .state-open { color: var(--success-soft); }
  .state-closed { color: var(--marigold, #E8C547); }
  .state-expired,
  .state-deleted,
  .state-missing { color: var(--text-secondary, #B8A88F); }
  .state-suspended { color: var(--sunset, #E8603C); }
  .pill.reader {
    color: var(--marigold, #E8C547);
    border-color: rgba(232, 197, 71, 0.4);
  }
  .boundary {
    border: 1px solid var(--border-light, #2A251E);
    border-left: 2px solid var(--marigold, #E8C547);
    background: rgba(232, 197, 71, 0.06);
    color: var(--text-secondary, #B8A88F);
    padding: 0.75rem 1rem;
    margin: 0 0 1rem;
    font-size: var(--text-small);
    line-height: 1.45;
  }
  .boundary strong { color: var(--text); }
  .stats.activity { margin-bottom: 1.25rem; }

  .notice.error {
    border-color: rgba(232, 96, 60, 0.4);
    background: rgba(232, 96, 60, 0.12);
    color: var(--sunset, #E8603C);
  }
  .muted {
    color: var(--text-secondary, #B8A88F);
  }
  .detail {
    white-space: normal;
    max-width: 320px;
    color: var(--text-secondary, #B8A88F);
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    white-space: nowrap;
  }
  .actions form { display: inline; }
  .btn {
    appearance: none;
    border: 1px solid var(--border-light, #2A251E);
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: var(--text-small);
    padding: 0.3rem 0.6rem;
    border-radius: var(--r-row, 11px);
    cursor: pointer;
  }
  .btn:hover { border-color: var(--text-secondary, #B8A88F); }
  .btn.danger { color: var(--sunset, #E8603C); }
  .btn.danger:hover { border-color: var(--sunset, #E8603C); }
  a.btn { text-decoration: none; display: inline-flex; align-items: center; }

  .moderation-link {
    display: flex; align-items: center; justify-content: space-between; gap: 1rem;
    border: 1px solid var(--border-light, #2A251E);
    border-left: 2px solid var(--sunset, #E8603C);
    background: var(--surface, #1E1A15);
    padding: 0.85rem 1rem; margin-bottom: 2rem; flex-wrap: wrap;
  }
  .moderation-link .eyebrow { margin: 0 0 0.15rem; }
  .moderation-link strong { font-size: var(--text-lede); }

  .drawer-row td { padding: 0; background: var(--bg, #14120F); }
  .open-row td { border-bottom-color: transparent; }
  .drawer { padding: 1rem 0.85rem; border-bottom: 1px solid var(--border-light, #2A251E); }
  .drawer-head {
    font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--text-caption);
    letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-secondary, #B8A88F); margin: 0 0 0.65rem;
  }
  .drawer-grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 1px; background: var(--border-light, #2A251E); margin: 0;
  }
  .drawer-grid > div { background: var(--surface, #1E1A15); padding: 0.6rem 0.7rem; }
  .drawer-grid dt {
    font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--text-caption);
    letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-secondary, #B8A88F);
  }
  .drawer-grid dd { margin: 0.3rem 0 0; font-size: var(--text-small); color: var(--text); }

  @media (max-width: 1024px) {
    .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .split { grid-template-columns: 1fr; }
  }
</style>
