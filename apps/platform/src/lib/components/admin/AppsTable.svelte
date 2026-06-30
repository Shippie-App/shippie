<script lang="ts">
  import type { AdminAppRow } from '../../../routes/admin/+page.server';

  type SortDir = 'asc' | 'desc';
  type SortKey = 'created' | 'name' | 'upvotes' | 'status' | 'visibility';

  let {
    apps,
    sort,
    bakedArcadeSlugs = [],
  }: {
    apps: AdminAppRow[];
    sort: string;
    bakedArcadeSlugs?: string[];
  } = $props();

  const currentSort = $derived((sort ?? 'created:desc').split(':') as [SortKey, SortDir]);
  const currentKey = $derived(currentSort[0]);
  const currentDir = $derived(currentSort[1]);

  // Helper for cycling sort: same key → flip dir; new key → desc default
  // (with name/visibility/status defaulting to asc since alpha makes
  // more intuitive sense ascending).
  function nextSort(target: SortKey): string {
    const ascDefault: SortKey[] = ['name', 'status', 'visibility'];
    if (target === currentKey) {
      const flipped: SortDir = currentDir === 'asc' ? 'desc' : 'asc';
      return `${target}:${flipped}`;
    }
    return `${target}:${ascDefault.includes(target) ? 'asc' : 'desc'}`;
  }

  function caret(key: SortKey): string {
    if (key !== currentKey) return '';
    return currentDir === 'asc' ? ' ↑' : ' ↓';
  }

  function buildSortHref(target: SortKey): string {
    // Preserve other query params via the current location. Page reloads
    // run the load with the new sort.
    const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
    params.set('sort', nextSort(target));
    return `?${params.toString()}`;
  }

  function relTime(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso).getTime();
    if (Number.isNaN(d)) return iso;
    const diff = Date.now() - d;
    const m = Math.floor(diff / 60_000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h`;
    const days = Math.floor(h / 24);
    if (days < 30) return `${days}d`;
    return `${Math.floor(days / 30)}mo`;
  }
</script>

<div class="table-wrap">
  <table>
    <thead>
      <tr>
        <th class="sortable">
          <a href={buildSortHref('name')}>App{caret('name')}</a>
        </th>
        <th>Maker</th>
        <th class="sortable">
          <a href={buildSortHref('status')}>Status{caret('status')}</a>
        </th>
        <th class="sortable">
          <a href={buildSortHref('visibility')}>Visibility{caret('visibility')}</a>
        </th>
        <th class="sortable num">
          <a href={buildSortHref('upvotes')}>Upvotes{caret('upvotes')}</a>
        </th>
        <th class="sortable">
          <a href={buildSortHref('created')}>Created{caret('created')}</a>
        </th>
        <th>Actions</th>
      </tr>
    </thead>
    <tbody>
      {#each apps as app (app.id)}
        <tr class:archived={app.isArchived}>
          <td>
            <span class="swatch" style:background={app.themeColor}></span>
            <strong>{app.name}</strong>
            <span class="slug">{app.slug}</span>
          </td>
          <td class="muted">{app.makerUsername ?? app.makerEmail}</td>
          <td>
            <div class="status-stack">
              <span class="status status-{app.latestDeployStatus ?? 'draft'}">
                {app.latestDeployStatus ?? 'draft'}
              </span>
              <span class:live={!app.isArchived} class:offline={app.isArchived} class="route-state">
                {app.isArchived ? 'route offline' : 'route live'}
              </span>
            </div>
          </td>
          <td>
            <form method="POST" action="?/setVisibility" class="inline">
              <input type="hidden" name="id" value={app.id} />
              <select name="visibility" onchange={(e) => (e.currentTarget.form as HTMLFormElement).requestSubmit()}>
                <option value="public" selected={app.visibilityScope === 'public'}>public</option>
                <option value="unlisted" selected={app.visibilityScope === 'unlisted'}>unlisted</option>
                <option value="private" selected={app.visibilityScope === 'private'}>private</option>
              </select>
            </form>
          </td>
          <td class="num">{app.upvoteCount}</td>
          <td class="muted mono">{relTime(app.createdAt)}</td>
          <td class="actions">
            <form method="POST" action={app.isArchived ? '?/unarchive' : '?/archive'} class="archive-form">
              <input type="hidden" name="id" value={app.id} />
              {#if !app.isArchived}
                <input
                  type="text"
                  name="reason"
                  placeholder="Archive note"
                  class="mod-reason"
                  aria-label="Archive reason (optional)"
                />
                <select name="suspensionReason" class="mod-susp" aria-label="Treat as enforcement?">
                  <option value="">Archive only</option>
                  <option value="policy_violation">Policy violation</option>
                  <option value="dmca">DMCA</option>
                  <option value="spam">Spam</option>
                </select>
              {/if}
              <button type="submit" class="btn-action">
                {app.isArchived ? 'Restore live' : 'Archive offline'}
              </button>
            </form>
            {#if bakedArcadeSlugs.includes(app.slug)}
              <form method="POST" action="?/setArcade" class="inline">
                <input type="hidden" name="id" value={app.id} />
                <input type="hidden" name="in_arcade" value={app.surface === 'arcade' ? 'false' : 'true'} />
                <button type="submit" class="btn-text">{app.surface === 'arcade' ? 'Pull from arcade' : 'Add to arcade'}</button>
              </form>
            {/if}
            <a href={`/apps/${app.slug}`} target="_blank" rel="noopener" class="btn-text">View</a>
            <a href={`/maker/apps/${app.slug}`} class="btn-text">Manage</a>
          </td>
        </tr>
      {/each}
      {#if apps.length === 0}
        <tr><td colspan="7" class="empty">No apps match these filters.</td></tr>
      {/if}
    </tbody>
  </table>
</div>

<style>
  .table-wrap { border: 1px solid var(--border-light, #2A251E); border-radius: var(--r-row, 11px); overflow: hidden; }
  table { width: 100%; border-collapse: collapse; font-size: var(--text-small); }
  th {
    text-align: left;
    padding: 0.625rem 0.875rem;
    background: rgba(255,255,255,0.04);
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
    white-space: nowrap;
  }
  th.sortable a {
    color: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  th.sortable a:hover { color: var(--sunset, #E8603C); }
  th.num { text-align: right; }
  td { padding: 0.75rem 0.875rem; border-top: 1px solid rgba(255,255,255,0.05); vertical-align: middle; }
  td.num { text-align: right; font-family: var(--font-mono, ui-monospace, monospace); }
  td.mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--text-caption); }
  td.muted { color: var(--text-secondary, #B8A88F); }
  td.empty { text-align: center; padding: 2rem; color: var(--text-secondary, #B8A88F); }
  tr.archived { opacity: 0.55; }
  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: var(--r-row, 11px);
    margin-right: 0.5rem;
    vertical-align: middle;
  }
  .slug {
    display: block;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    color: var(--text-secondary, #B8A88F);
    margin-top: 2px;
  }
  .status-stack {
    display: grid;
    gap: 0.25rem;
    justify-items: start;
  }
  .status {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    padding: 2px 8px;
    border-radius: var(--r-row, 11px);
    background: rgba(255,255,255,0.06);
    margin-right: 0.25rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .status-success { background: rgba(122, 154, 110, 0.18); color: var(--sage-highlight); }
  .status-failed { background: rgba(232, 96, 60, 0.18); color: var(--sunset-hover); }
  .status-building { background: rgba(232, 197, 71, 0.18); color: var(--marigold); }
  .route-state {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.68rem;
    color: var(--text-secondary, #B8A88F);
  }
  .route-state.live::before,
  .route-state.offline::before {
    content: '';
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    margin-right: 0.35rem;
    vertical-align: 1px;
    background: currentColor;
  }
  .route-state.live { color: var(--sage-highlight, #C4D2A0); }
  .route-state.offline { color: var(--sunset-hover, #F08B73); }
  .mod-reason, .mod-susp {
    background: var(--surface, #1E1A15);
    color: var(--text, #EDE4D3);
    border: 1px solid var(--border-light, #2A251E);
    padding: 3px 7px;
    font: inherit;
    font-size: var(--text-caption);
    min-height: calc(var(--touch-min, 44px) - 12px);
    max-width: 12rem;
  }
  .mod-susp { max-width: 9rem; }
  .archive-form,
  .actions form.inline {
    display: inline-flex;
    gap: 0.3rem;
    flex-wrap: wrap;
    align-items: center;
  }
  select {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-body);
    background: var(--surface, #1E1A15);
    color: var(--text, #EDE4D3);
    border: 1px solid var(--border-light, #2A251E);
    border-radius: var(--r-row, 11px);
    padding: 4px 6px;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .inline { display: inline; margin: 0; }
  .btn-action {
    min-height: 32px;
    padding: 0 0.75rem;
    border: 1px solid var(--line, rgba(255,255,255,0.12));
    border-radius: var(--r-row, 11px);
    background: var(--matte-fill, rgba(255,255,255,0.05));
    color: var(--text, #EDE4D3);
    font: inherit;
    font-size: var(--text-caption);
    cursor: pointer;
  }
  .btn-action:hover {
    border-color: var(--sunset, #E8603C);
    color: var(--sunset, #E8603C);
  }
  .btn-text {
    background: none;
    border: none;
    color: var(--sunset, #E8603C);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
    padding: 0;
    font-size: var(--text-caption);
  }
  .btn-text:hover { text-decoration: underline; }
</style>
