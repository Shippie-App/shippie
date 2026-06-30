<script lang="ts">
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const number = new Intl.NumberFormat('en');

  // Kind filter: 'all' or one of the contribution kinds present in the queue.
  let filter = $state<'all' | string>('all');

  const filteredGroups = $derived(
    filter === 'all' ? data.pending : data.pending.filter((g) => g.kind === filter),
  );

  function shortDate(iso: string): string {
    const t = Date.parse(iso);
    return Number.isNaN(t) ? iso : new Date(t).toLocaleString();
  }
</script>

<svelte:head><title>Admin - Cannon - Shippie</title></svelte:head>

<header class="header">
  <p class="eyebrow">Admin - Cannon</p>
  <h1>Fan contributions</h1>
  <p class="lede">{number.format(data.counts.total)} pending review</p>
</header>

{#if data.unavailable}
  <p class="notice">{data.unavailable}</p>
{/if}

{#if form?.error}
  <p class="notice error">{form.error}</p>
{:else if form?.ok}
  <p class="notice ok">Done.</p>
{/if}

<section class="stats" aria-label="Pending totals by kind">
  {#each data.pending as group (group.kind)}
    <div class="stat">
      <span>{group.label}</span>
      <strong>{number.format(group.rows.length)}</strong>
    </div>
  {/each}
</section>

<section aria-label="Pending contributions">
  <div class="section-heading">
    <p class="eyebrow">Moderation queue</p>
    <h2>Pending ({number.format(data.counts.total)})</h2>
  </div>

  <div class="filters" role="group" aria-label="Filter by kind">
    <button
      type="button"
      class="chip"
      class:active={filter === 'all'}
      onclick={() => (filter = 'all')}
    >All</button>
    {#each data.pending as group (group.kind)}
      <button
        type="button"
        class="chip"
        class:active={filter === group.kind}
        onclick={() => (filter = group.kind)}
      >{group.label}</button>
    {/each}
  </div>

  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Kind</th>
          <th>Subject</th>
          <th>Body</th>
          <th>Submitted</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {#each filteredGroups as group (group.kind)}
          {#each group.rows as row (row.id)}
            <tr>
              <td>{group.label}</td>
              <td><code>{row.subjectId}</code></td>
              <td class="body">{row.body}</td>
              <td>{shortDate(row.createdAt)}</td>
              <td class="actions">
                <form method="POST" action="?/verify">
                  <input type="hidden" name="id" value={row.id} />
                  <button type="submit" class="btn">Verify</button>
                </form>
                <form method="POST" action="?/reject">
                  <input type="hidden" name="id" value={row.id} />
                  <button type="submit" class="btn danger">Reject</button>
                </form>
              </td>
            </tr>
          {/each}
        {:else}
          <tr><td colspan="5" class="empty">No pending contributions.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<section aria-label="Publish an editorial news card">
  <div class="section-heading">
    <p class="eyebrow">Manual card</p>
    <h2>Publish editorial news</h2>
  </div>
  <p class="lede">A human-written card on the Cannon news feed. Carries an outbound link and a named source — never marked as gate-verified.</p>
  <form method="POST" action="?/publish-editorial" class="editorial">
    <label>
      <span>Title</span>
      <input type="text" name="title" required maxlength="200" />
    </label>
    <label>
      <span>Summary</span>
      <textarea name="summary" required rows="3" maxlength="600"></textarea>
    </label>
    <div class="row">
      <label>
        <span>Source</span>
        <input type="text" name="source" required maxlength="120" placeholder="Arsenal.com" />
      </label>
      <label>
        <span>Link</span>
        <input type="url" name="url" required placeholder="https://" />
      </label>
      <label>
        <span>Tag</span>
        <input type="text" name="tag" maxlength="40" placeholder="club" />
      </label>
    </div>
    <div>
      <button type="submit" class="btn">Publish editorial card</button>
    </div>
  </form>
</section>

<section aria-label="Recently moderated">
  <div class="section-heading">
    <p class="eyebrow">History</p>
    <h2>Recently verified or rejected</h2>
  </div>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Kind</th>
          <th>Subject</th>
          <th>Body</th>
          <th>Status</th>
          <th>Submitted</th>
        </tr>
      </thead>
      <tbody>
        {#each data.recent as row (row.id)}
          <tr>
            <td>{row.kind}</td>
            <td><code>{row.subjectId}</code></td>
            <td class="body">{row.body}</td>
            <td><span class="pill status-{row.status}">{row.status}</span></td>
            <td>{shortDate(row.createdAt)}</td>
          </tr>
        {:else}
          <tr><td colspan="5" class="empty">Nothing moderated yet.</td></tr>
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
    font-size: 1rem;
    margin: 0.2rem 0 0;
  }
  .lede,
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
  .notice.error {
    border-color: rgba(232, 96, 60, 0.4);
    background: rgba(232, 96, 60, 0.12);
    color: var(--sunset, #E8603C);
  }
  .notice.ok {
    border-color: rgba(135, 217, 143, 0.4);
    background: rgba(135, 217, 143, 0.12);
    color: var(--success-soft);
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(120px, 1fr));
    gap: 1px;
    background: var(--border-light, #2A251E);
    margin-bottom: 2rem;
  }
  .stat {
    background: var(--surface, #1E1A15);
    padding: 1rem;
    min-height: 86px;
    box-sizing: border-box;
  }
  .stat span {
    display: block;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .stat strong {
    display: block;
    margin-top: 0.35rem;
    font-size: 1.55rem;
  }
  section { margin-bottom: 2rem; }
  .section-heading { margin-bottom: 0.75rem; }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-bottom: 1rem;
  }
  .chip {
    appearance: none;
    border: 1px solid var(--border-light, #2A251E);
    background: transparent;
    color: var(--text-secondary, #B8A88F);
    font-family: inherit;
    font-size: var(--text-small);
    padding: 0.3rem 0.7rem;
    border-radius: var(--r-row, 11px);
    cursor: pointer;
  }
  .chip:hover { border-color: var(--text-secondary, #B8A88F); }
  .chip.active {
    color: var(--text);
    border-color: var(--text);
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
    font-size: var(--text-small);
    vertical-align: top;
  }
  th {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
    white-space: nowrap;
  }
  code {
    font-family: var(--font-mono, ui-monospace, monospace);
    color: var(--marigold, #E8C547);
  }
  .body {
    white-space: normal;
    max-width: 420px;
    color: var(--text);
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
  .status-verified { color: var(--success-soft); }
  .status-rejected { color: var(--sunset, #E8603C); }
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
  .editorial {
    display: grid;
    gap: 0.75rem;
    max-width: 720px;
    margin-top: 0.75rem;
  }
  .editorial .row {
    display: grid;
    grid-template-columns: 1fr 1fr 0.6fr;
    gap: 0.75rem;
  }
  .editorial label {
    display: grid;
    gap: 0.3rem;
  }
  .editorial label span {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  .editorial input,
  .editorial textarea {
    appearance: none;
    border: 1px solid var(--border-light, #2A251E);
    background: var(--surface, #1E1A15);
    color: var(--text);
    font-family: inherit;
    font-size: var(--text-small);
    padding: 0.45rem 0.6rem;
    border-radius: var(--r-row, 11px);
  }
  .editorial input:focus,
  .editorial textarea:focus {
    outline: none;
    border-color: var(--text-secondary, #B8A88F);
  }

  @media (max-width: 1024px) {
    .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .editorial .row { grid-template-columns: 1fr; }
  }
</style>
