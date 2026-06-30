<script lang="ts">
  import { page } from '$app/stores';
  import type { ActionData, PageData } from './$types';
  let { data, form }: { data: PageData; form: ActionData } = $props();

  const FEEDBACK_STATUSES = ['reviewing', 'hidden', 'resolved', 'spam', 'open'];
  const REPORT_STATUSES = ['open', 'reviewing', 'actioned', 'dismissed'];

  const COFFEE_SHARE_STATUSES = ['visible', 'hidden', 'removed'];
  const PALATE_SHARE_STATUSES = ['visible', 'hidden', 'removed'];

  const tabs = [
    { id: 'feedback', label: 'Feedback', count: () => data.counts.feedback },
    { id: 'app-reports', label: 'App reports', count: () => data.counts.appReports },
    { id: 'drop-reports', label: 'Drop reports', count: () => data.counts.dropReports },
    { id: 'coffee-reports', label: 'Coffee shares', count: () => data.counts.coffeeShareReports },
    { id: 'recipe-reports', label: 'Recipe shares', count: () => data.counts.palateShareReports },
    { id: 'cannon-reports', label: 'Cannon flags', count: () => data.counts.cannonReports },
  ] as const;

  function tabHref(id: string) {
    return `?tab=${id}`;
  }

  // Feedback bulk-select (preserved from the original moderation page).
  let selected = $state<Set<string>>(new Set());
  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
  }
  function clearSelection() {
    selected = new Set();
  }
  function selectAllVisible() {
    selected = new Set(data.feedback.map((item) => item.id));
  }

  let qInput = $state('');
  let appSlugInput = $state('');
  $effect(() => {
    qInput = data.filters.q;
    appSlugInput = data.filters.appSlug;
  });
</script>

<svelte:head><title>Moderation · Admin</title></svelte:head>

<header>
  <p>Admin</p>
  <h1>Moderation</h1>
  <span>Unified review inbox</span>
</header>

{#if form?.ok}
  <p class="ok">
    Updated{form.count != null ? ` ${form.count} item${form.count === 1 ? '' : 's'}` : ''}.
  </p>
{/if}
{#if form?.error}<p class="err">{form.error}</p>{/if}

<nav class="tabs" aria-label="Moderation entity">
  {#each tabs as t (t.id)}
    <a href={tabHref(t.id)} class:active={data.tab === t.id} data-sveltekit-noscroll>
      {t.label}
      <span class="badge">{t.count()}</span>
    </a>
  {/each}
</nav>

{#if data.tab === 'feedback'}
  <!-- ── Feedback queue (feedback_items) ── -->
  <form method="GET" class="filters" aria-label="Feedback filters">
    <input type="hidden" name="tab" value="feedback" />
    <div class="filter-row">
      <label>
        <span>Status</span>
        <select name="status" onchange={(e) => (e.currentTarget.form as HTMLFormElement).submit()}>
          <option value="all" selected={data.filters.status === 'all'}>All</option>
          {#each FEEDBACK_STATUSES as status}
            <option value={status} selected={data.filters.status === status}>{status}</option>
          {/each}
        </select>
      </label>
      <label>
        <span>App slug</span>
        <input type="text" name="appSlug" value={appSlugInput} oninput={(e) => (appSlugInput = e.currentTarget.value)} placeholder="e.g. coffee" />
      </label>
      <label>
        <span>Search</span>
        <input type="text" name="q" value={qInput} oninput={(e) => (qInput = e.currentTarget.value)} placeholder="title, body, user, maker email" />
      </label>
      <button type="submit" class="filter-apply">Apply</button>
      {#if data.filters.status !== 'all' || data.filters.q || data.filters.appSlug}
        <a class="filter-clear" href="?tab=feedback">Clear</a>
      {/if}
    </div>
  </form>

  {#if selected.size > 0}
    <form method="POST" action="?/feedback-bulk" class="bulk-bar" aria-label="Bulk actions">
      <span>{selected.size} selected</span>
      {#each [...selected] as id (id)}
        <input type="hidden" name="id" value={id} />
      {/each}
      {#each ['hidden', 'spam', 'resolved', 'open'] as status}
        <button type="submit" name="status" value={status}>Mark {status}</button>
      {/each}
      <button type="button" class="ghost" onclick={clearSelection}>Clear selection</button>
    </form>
  {:else if data.feedback.length > 0}
    <div class="bulk-hint">
      <button type="button" class="ghost" onclick={selectAllVisible}>Select all visible</button>
      <span>Tip: tick rows to bulk-moderate.</span>
    </div>
  {/if}

  <section class="list">
    {#each data.feedback as item (item.id)}
      <article class:selected={selected.has(item.id)}>
        <label class="bulk-select">
          <input type="checkbox" checked={selected.has(item.id)} onchange={() => toggle(item.id)} aria-label={`Select feedback ${item.id}`} />
        </label>
        <div class="content">
          <div class="meta">
            <a href={`/apps/${item.appSlug}`}>{item.appName}</a>
            <span>{item.type}</span>
            <span>{item.status}</span>
            {#if item.rating}<strong>{item.rating}/5</strong>{/if}
          </div>
          {#if item.title}<h2>{item.title}</h2>{/if}
          {#if item.body}<p>{item.body}</p>{/if}
          {#if Array.isArray((item.metadata as { moderation_flags?: string[] })?.moderation_flags) && (item.metadata as { moderation_flags: string[] }).moderation_flags.length > 0}
            <div class="flags">
              {#each (item.metadata as { moderation_flags: string[] }).moderation_flags as flag}<span>{flag}</span>{/each}
            </div>
          {/if}
          <small>{item.createdAt} · maker {item.makerEmail}</small>
          <form method="POST" action="?/feedback-status">
            <input type="hidden" name="id" value={item.id} />
            {#each FEEDBACK_STATUSES as status}
              <button type="submit" name="status" value={status}>{status}</button>
            {/each}
          </form>
        </div>
      </article>
    {/each}
    {#if data.feedback.length === 0}
      <article class="empty"><p>No feedback matches the current filters.</p></article>
    {/if}
  </section>
{:else if data.tab === 'app-reports'}
  <!-- ── App reports queue (app_reports → apps + KV kill switch) ── -->
  <form method="GET" class="filters" aria-label="App report filters">
    <input type="hidden" name="tab" value="app-reports" />
    <div class="filter-row">
      <label>
        <span>Status</span>
        <select name="status" onchange={(e) => (e.currentTarget.form as HTMLFormElement).submit()}>
          <option value="all" selected={data.filters.status === 'all'}>All</option>
          {#each REPORT_STATUSES as status}
            <option value={status} selected={data.filters.status === status}>{status}</option>
          {/each}
        </select>
      </label>
      <label>
        <span>Search</span>
        <input type="text" name="q" value={qInput} oninput={(e) => (qInput = e.currentTarget.value)} placeholder="slug or detail" />
      </label>
      <button type="submit" class="filter-apply">Apply</button>
      {#if data.filters.status !== 'open' || data.filters.q}
        <a class="filter-clear" href="?tab=app-reports">Clear</a>
      {/if}
    </div>
  </form>

  <section class="list">
    {#each data.appReports as report (report.id)}
      <article>
        <div class="content">
          <div class="meta">
            <a href={`/apps/${report.slug}`}>{report.appName ?? report.slug}</a>
            <span class="reason">{report.reason}</span>
            <span>{report.status}</span>
            {#if report.appArchived}<strong class="down">offline</strong>{/if}
          </div>
          {#if report.detail}<p>{report.detail}</p>{/if}
          {#if report.moderationFlags && report.moderationFlags.length > 0}
            <div class="flags">{#each report.moderationFlags as flag}<span>{flag}</span>{/each}</div>
          {/if}
          <small>{report.createdAt} · {report.reporterUsername ? `@${report.reporterUsername}` : 'anonymous'}</small>
          <div class="actions">
            <form method="POST" action="?/app-report-status">
              <input type="hidden" name="id" value={report.id} />
              {#each REPORT_STATUSES as status}
                <button type="submit" name="status" value={status}>{status}</button>
              {/each}
            </form>
            {#if !report.appArchived}
              <form method="POST" action="?/app-suspend" class="danger-form">
                <input type="hidden" name="id" value={report.id} />
                <button type="submit" class="danger">Suspend app</button>
              </form>
            {/if}
          </div>
        </div>
      </article>
    {/each}
    {#if data.appReports.length === 0}
      <article class="empty"><p>No app reports match the current filters.</p></article>
    {/if}
  </section>
{:else if data.tab === 'drop-reports'}
  <!-- ── Drop reports queue (drops + drop_reports) ── -->
  <form method="GET" class="filters" aria-label="Drop report filters">
    <input type="hidden" name="tab" value="drop-reports" />
    <div class="filter-row">
      <label>
        <span>Status</span>
        <select name="status" onchange={(e) => (e.currentTarget.form as HTMLFormElement).submit()}>
          <option value="open" selected={data.filters.status === 'open'}>open</option>
          <option value="all" selected={data.filters.status === 'all'}>All</option>
        </select>
      </label>
    </div>
  </form>

  <p class="boundary">
    Drop reports are <strong>metadata only</strong> — title and state come from the drop row;
    encrypted file content is never read here. Suspend purges the live KV state; delete also
    resolves the report.
  </p>

  <section class="list">
    {#each data.dropReports as report (report.id)}
      <article>
        <div class="content">
          <div class="meta">
            <code>{report.dropId}</code>
            {#if report.dropTitle}<span>{report.dropTitle}</span>{/if}
            <span class="reason">{report.reason}</span>
            <span>{report.status}</span>
            {#if report.dropState}<span class="pill state-{report.dropState}">{report.dropState}</span>{/if}
          </div>
          {#if report.detail}<p>{report.detail}</p>{/if}
          <small>{new Date(report.createdAt).toLocaleString()}</small>
          <div class="actions">
            <form method="POST" action="?/drop-suspend">
              <input type="hidden" name="id" value={report.dropId} />
              <input type="hidden" name="reason" value="report:{report.reason}" />
              <button type="submit">Suspend drop</button>
            </form>
            <form method="POST" action="?/drop-delete">
              <input type="hidden" name="id" value={report.dropId} />
              <button type="submit" class="danger">Delete drop</button>
            </form>
          </div>
        </div>
      </article>
    {/each}
    {#if data.dropReports.length === 0}
      <article class="empty"><p>No drop reports in this view.</p></article>
    {/if}
  </section>
{:else if data.tab === 'coffee-reports'}
  <!-- ── Coffee share reports queue (coffee_share_reports → coffee_shares) ── -->
  <p class="boundary">
    Coffee share reports — moderation queue for community bag/recipe/score shares.
    Shares are <strong>anonymous</strong>; no PII is stored. Set status to
    <em>hidden</em> to stop it appearing in Explore; <em>removed</em> for confirmed violations.
  </p>

  <section class="list">
    {#each data.coffeeShareReports as report (report.shareId)}
      <article>
        <div class="content">
          <div class="meta">
            <code>{report.shareId}</code>
            {#if report.handle}<span>@{report.handle}</span>{/if}
            <span class="reason">{report.kind}</span>
            <span class="pill state-{report.shareStatus}">{report.shareStatus}</span>
          </div>
          <h2>{report.title}</h2>
          <small>
            {report.reportCount} report{report.reportCount === 1 ? '' : 's'} ·
            latest {new Date(report.latestReportAt).toLocaleString()}
          </small>
          <div class="actions">
            <form method="POST" action="?/coffee-share-status">
              <input type="hidden" name="id" value={report.shareId} />
              {#each COFFEE_SHARE_STATUSES as status}
                <button type="submit" name="status" value={status}
                  class:danger={status === 'removed'}>{status}</button>
              {/each}
            </form>
          </div>
        </div>
      </article>
    {/each}
    {#if data.coffeeShareReports.length === 0}
      <article class="empty"><p>No coffee share reports.</p></article>
    {/if}
  </section>
{:else if data.tab === 'recipe-reports'}
  <!-- ── Recipe share reports queue (palate_recipe_share_reports → palate_recipe_shares) ── -->
  <p class="boundary">
    Recipe share reports — moderation queue for community recipe shares (Palate).
    Shares are <strong>anonymous</strong>; no PII is stored. Set status to
    <em>hidden</em> to stop it appearing in Explore; <em>removed</em> for confirmed violations.
  </p>

  <section class="list">
    {#each data.palateShareReports as report (report.shareId)}
      <article>
        <div class="content">
          <div class="meta">
            <code>{report.shareId}</code>
            {#if report.handle}<span>@{report.handle}</span>{/if}
            <span class="reason">{report.kind}</span>
            <span class="pill state-{report.shareStatus}">{report.shareStatus}</span>
          </div>
          <h2>{report.title}</h2>
          <small>
            {report.reportCount} report{report.reportCount === 1 ? '' : 's'} ·
            latest {new Date(report.latestReportAt).toLocaleString()}
          </small>
          <div class="actions">
            <form method="POST" action="?/palate-share-status">
              <input type="hidden" name="id" value={report.shareId} />
              {#each PALATE_SHARE_STATUSES as status}
                <button type="submit" name="status" value={status}
                  class:danger={status === 'removed'}>{status}</button>
              {/each}
            </form>
          </div>
        </div>
      </article>
    {/each}
    {#if data.palateShareReports.length === 0}
      <article class="empty"><p>No recipe share reports.</p></article>
    {/if}
  </section>
{:else}
  <!-- ── Cannon flags queue (cannon_reports → cannon_takes) ── -->
  <form method="GET" class="filters" aria-label="Cannon flag filters">
    <input type="hidden" name="tab" value="cannon-reports" />
    <div class="filter-row">
      <label>
        <span>Status</span>
        <select name="status" onchange={(e) => (e.currentTarget.form as HTMLFormElement).submit()}>
          <option value="open" selected={data.filters.status === 'open'}>open (not removed)</option>
          <option value="all" selected={data.filters.status === 'all'}>All</option>
        </select>
      </label>
    </div>
  </form>

  <p class="boundary">
    Cannon flags surface <strong>take text only</strong> — no PII, no account data.
    Remove hides the take from the Terrace permanently; Restore returns it to visible.
  </p>

  <section class="list">
    {#each data.cannonReports as report (report.takeId)}
      <article>
        <div class="content">
          <div class="meta">
            <span>@{report.handle}</span>
            <span class="reason">{report.reasons}</span>
            <span class="pill state-{report.takeStatus}">{report.takeStatus}</span>
            <span>{report.reportCount} {report.reportCount === 1 ? 'flag' : 'flags'}</span>
          </div>
          <p>{report.text}</p>
          <small>{new Date(report.lastReportedAt).toLocaleString()}</small>
          <div class="actions">
            <form method="POST" action="?/cannon-take-status">
              <input type="hidden" name="id" value={report.takeId} />
              <button type="submit" name="status" value="removed" class="danger">Remove take</button>
              <button type="submit" name="status" value="visible">Restore</button>
            </form>
          </div>
        </div>
      </article>
    {/each}
    {#if data.cannonReports.length === 0}
      <article class="empty"><p>No Cannon flags in this view.</p></article>
    {/if}
  </section>
{/if}

<style>
  header { display: flex; gap: 1rem; align-items: end; margin-bottom: 1.25rem; }
  header p, header span { margin: 0; color: var(--text-secondary); font-family: var(--font-mono); font-size: var(--text-caption); }
  h1 { margin: 0; font-size: var(--text-title); }
  .ok { color: var(--sage-highlight); }
  .err { color: var(--sunset); }
  .tabs { display: flex; flex-wrap: wrap; gap: 0.4rem; border-bottom: 1px solid var(--border-light); margin-bottom: 1.25rem; }
  .tabs a {
    display: inline-flex; align-items: center; gap: 0.45rem;
    padding: 0.55rem 0.9rem; text-decoration: none; color: var(--text-secondary);
    border: 1px solid transparent; border-bottom: 2px solid transparent;
    font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; letter-spacing: 0.08em;
    min-height: var(--touch-min, 44px);
  }
  .tabs a:hover { color: var(--text); }
  .tabs a.active { color: var(--sunset); border-bottom-color: var(--sunset); }
  .tabs .badge {
    font-size: var(--text-caption); color: var(--text); background: var(--surface-alt, rgba(255,255,255,0.06));
    border: 1px solid var(--border-light); padding: 0 0.4rem; min-width: 1.4rem; text-align: center;
  }
  .filters { margin-bottom: 1rem; }
  .filter-row { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: end; }
  .filter-row label { display: grid; gap: 0.2rem; font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; color: var(--text-secondary); }
  .filter-row input, .filter-row select {
    padding: 0.4rem 0.55rem; background: var(--surface); color: var(--text);
    border: 1px solid var(--border-light); font: inherit; min-height: var(--touch-min, 44px); min-width: 8rem;
  }
  .filter-apply, .filter-clear {
    padding: 0.4rem 0.85rem; background: transparent; color: var(--text);
    border: 1px solid var(--border-light); cursor: pointer; font: inherit;
    min-height: var(--touch-min, 44px); text-decoration: none; display: inline-flex; align-items: center;
  }
  .filter-apply:hover, .filter-clear:hover { border-color: var(--sunset); color: var(--sunset); }
  .bulk-bar {
    position: sticky; top: 0; z-index: 5;
    display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center;
    padding: 0.6rem 0.8rem; background: var(--surface-alt); color: var(--text);
    border: 1px solid var(--border-light); margin-bottom: 0.8rem;
  }
  .bulk-bar span { font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; color: var(--text-secondary); }
  .bulk-bar button { border: 1px solid var(--border-light); background: transparent; color: var(--text); padding: 0.35rem 0.6rem; cursor: pointer; min-height: var(--touch-min, 44px); }
  .bulk-bar button:hover { border-color: var(--sunset); color: var(--sunset); }
  .bulk-bar button.ghost { color: var(--text-secondary); border-color: transparent; }
  .bulk-hint { display: flex; gap: 0.6rem; align-items: center; margin-bottom: 0.6rem; color: var(--text-secondary); font-size: var(--text-caption); }
  .bulk-hint button.ghost { background: transparent; color: var(--text-secondary); border: 1px dashed var(--border-light); padding: 0.3rem 0.55rem; font: inherit; cursor: pointer; }
  .boundary {
    border: 1px solid var(--border-light); border-left: 2px solid var(--marigold); background: rgba(232, 197, 71, 0.06);
    color: var(--text-secondary); padding: 0.7rem 0.95rem; margin: 0 0 1rem; font-size: var(--text-small); line-height: 1.45;
  }
  .boundary strong { color: var(--text); }
  .list { border-top: 1px solid var(--border-light); }
  article { display: grid; grid-template-columns: auto 1fr; gap: 0.75rem; padding: 1rem 0; border-bottom: 1px solid var(--border-light); }
  article:not(:has(.bulk-select)) { grid-template-columns: 1fr; }
  article.selected { background: rgba(232, 96, 60, 0.05); }
  article.empty { display: block; color: var(--text-secondary); padding: 2rem 0; text-align: center; border: 1px dashed var(--border-light); }
  .bulk-select { padding-top: 0.2rem; }
  .bulk-select input { width: 18px; height: 18px; cursor: pointer; }
  .content { display: block; }
  .meta { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; }
  .meta a { color: var(--sunset); text-decoration: none; }
  .meta span, .meta strong { border: 1px solid var(--border-light); padding: 2px 7px; color: var(--text); }
  .meta .reason { border-color: rgba(232,197,71,0.38); color: var(--marigold); }
  .meta .down { border-color: var(--sunset); color: var(--sunset); }
  code { font-family: var(--font-mono); color: var(--marigold); }
  .pill { border: 1px solid var(--border-light); padding: 2px 7px; font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase; }
  .state-live, .state-open, .state-visible { color: var(--success-soft); }
  .state-expired, .state-deleted, .state-hidden { color: var(--text-secondary); }
  .state-suspended, .state-removed { color: var(--sunset); }
  h2 { margin: 0.65rem 0 0.25rem; font-size: var(--text-lede); }
  p { color: var(--text-secondary); max-width: 76ch; }
  small { color: var(--text-light); font-family: var(--font-mono); font-size: var(--text-caption); }
  .flags { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0.6rem 0; }
  .flags span { border: 1px solid rgba(232,197,71,0.38); color: var(--marigold); padding: 2px 7px; font-family: var(--font-mono); font-size: var(--text-caption); }
  .content form { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.75rem; }
  .actions { display: flex; flex-wrap: wrap; gap: 1.2rem; margin-top: 0.75rem; align-items: center; }
  .actions form { margin-top: 0; }
  .content form button, .actions button {
    border: 1px solid var(--border-light); background: transparent; color: var(--text);
    padding: 0.35rem 0.6rem; cursor: pointer; min-height: var(--touch-min, 44px); font: inherit;
  }
  .content form button:hover, .actions button:hover { border-color: var(--sunset); color: var(--sunset); }
  button.danger { border-color: var(--sunset); color: var(--sunset); }
  button.danger:hover { background: var(--sunset); color: var(--bg); }
</style>
