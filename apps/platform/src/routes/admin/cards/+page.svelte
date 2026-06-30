<script lang="ts">
  import type { ActionData, PageData } from './$types';
  import { serializeFieldsForm } from './fields';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const number = new Intl.NumberFormat('en');

  // Edit target: slug of the template being edited, or null for the create form.
  let editingSlug = $state<string | null>(null);

  const editing = $derived(
    editingSlug ? (data.templates.find((t) => t.slug === editingSlug) ?? null) : null,
  );

  function edit(slug: string) {
    editingSlug = slug;
  }
  function newTemplate() {
    editingSlug = null;
  }

  // Create a live card instance from a template.
  let cardSlug = $state<string | null>(null);
  const cardTemplate = $derived(
    cardSlug ? (data.templates.find((t) => t.slug === cardSlug) ?? null) : null,
  );
  function newCard(slug: string) {
    cardSlug = slug;
  }
  function copy(text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
  }
</script>

<svelte:head><title>Admin - Cards - Shippie</title></svelte:head>

<header class="header">
  <p class="eyebrow">Admin - Cards</p>
  <h1>Artefact templates</h1>
  <p class="lede">{number.format(data.templates.length)} templates - reusable, security-scanned artefact blueprints</p>
</header>

{#if data.unavailable}
  <p class="notice">{data.unavailable}</p>
{/if}

{#if form?.error}
  <p class="notice error">{form.error}</p>
{/if}
{#if form?.ok && !form?.card}
  <p class="notice ok">Saved.</p>
{/if}

{#if form?.card}
  <section class="card-result" aria-label="Card created">
    <p class="eyebrow">Card is live</p>
    <h2>Your card is ready to share</h2>
    <div class="link-row">
      <span>Invite link</span>
      <code>{form.card.inviteUrl}</code>
      <button type="button" class="btn" onclick={() => copy(form.card.inviteUrl)}>Copy</button>
      <a class="btn" href={form.card.inviteUrl} target="_blank" rel="noopener">Open</a>
    </div>
    {#if form.card.hostDashboardUrl}
      <div class="link-row">
        <span>Host dashboard</span>
        <code>{form.card.hostDashboardUrl}</code>
        <button type="button" class="btn" onclick={() => copy(form.card.hostDashboardUrl)}>Copy</button>
      </div>
      <p class="hint">The host dashboard link holds the read token — share it only with the people who should see responses.</p>
    {/if}
  </section>
{/if}

{#if cardTemplate}
  <section class="card-create" aria-label="New card">
    <div class="section-heading">
      <p class="eyebrow">New card</p>
      <h2>{cardTemplate.name}</h2>
    </div>
    <form method="POST" action="?/create-card" class="form">
      <input type="hidden" name="slug" value={cardTemplate.slug} />
      {#each cardTemplate.fields as field (field.name)}
        <label class="field">
          <span>{field.label || field.name}{field.required ? '' : ' (optional)'}</span>
          {#if field.type === 'textarea'}
            <textarea name={'field-' + field.name} rows="4" required={field.required}></textarea>
          {:else}
            <input
              type={field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text'}
              name={'field-' + field.name}
              required={field.required}
            />
          {/if}
        </label>
      {/each}
      <div class="form-actions">
        <button type="submit" class="btn primary">Create card</button>
        <button type="button" class="btn" onclick={() => (cardSlug = null)}>Cancel</button>
      </div>
    </form>
  </section>
{/if}

<section class="stats" aria-label="Template state totals">
  <div class="stat">
    <span>Total</span>
    <strong>{number.format(data.templates.length)}</strong>
  </div>
  <div class="stat">
    <span>Draft</span>
    <strong>{number.format(data.byState.draft ?? 0)}</strong>
  </div>
  <div class="stat">
    <span>Published</span>
    <strong>{number.format(data.byState.published ?? 0)}</strong>
  </div>
  <div class="stat">
    <span>Retired</span>
    <strong>{number.format(data.byState.retired ?? 0)}</strong>
  </div>
</section>

<section class="split">
  <div>
    <div class="section-heading">
      <p class="eyebrow">By category</p>
      <h2>Templates</h2>
    </div>
    {#each data.byCategory as group (group.category)}
      <h3 class="group-title">{group.category}</h3>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Slug</th>
              <th>Kind</th>
              <th>Ver</th>
              <th>State</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {#each group.templates as t (t.slug)}
              <tr>
                <td>{t.name}</td>
                <td><code>{t.slug}</code></td>
                <td>{t.kind}</td>
                <td>{t.version}</td>
                <td><span class="pill state-{t.state}">{t.state}</span></td>
                <td class="actions">
                  {#if t.state === 'published'}
                    <button type="button" class="btn primary" onclick={() => newCard(t.slug)}>New card</button>
                  {/if}
                  <button type="button" class="btn" onclick={() => edit(t.slug)}>Edit</button>
                  {#if t.state !== 'retired'}
                    <form method="POST" action="?/retire">
                      <input type="hidden" name="slug" value={t.slug} />
                      <button type="submit" class="btn">Retire</button>
                    </form>
                  {/if}
                  <form method="POST" action="?/delete">
                    <input type="hidden" name="slug" value={t.slug} />
                    <button type="submit" class="btn danger">Delete</button>
                  </form>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="empty">No templates yet. Create one on the right.</p>
    {/each}
  </div>

  <div>
    <div class="section-heading">
      <p class="eyebrow">{editing ? 'Edit' : 'New'}</p>
      <h2>{editing ? editing.name : 'Create template'}</h2>
    </div>

    {#key editingSlug}
      <form method="POST" action={editing ? '?/update' : '?/create'} class="form">
        {#if editing}
          <input type="hidden" name="slug" value={editing.slug} />
          <p class="muted">Slug <code>{editing.slug}</code> - version {editing.version}</p>
        {:else}
          <label>
            <span>Slug</span>
            <input name="slug" placeholder="birthday-card" required />
          </label>
        {/if}

        <label>
          <span>Name</span>
          <input name="name" value={editing?.name ?? ''} placeholder="Birthday card" required />
        </label>

        <label>
          <span>Category</span>
          <input name="category" value={editing?.category ?? ''} placeholder="cards" />
        </label>

        <label>
          <span>Kind</span>
          <input name="kind" value={editing?.kind ?? 'card'} placeholder="card" />
        </label>

        {#if editing}
          <label>
            <span>State</span>
            <select name="state" value={editing.state}>
              <option value="draft">draft</option>
              <option value="published">published</option>
              <option value="retired">retired</option>
            </select>
          </label>
        {/if}

        <label>
          <span>Fields (one per line: name | label | type | required)</span>
          <textarea name="fields" rows="4" placeholder="name | Recipient name | text | required">{editing
              ? serializeFieldsForm(editing.fields)
              : ''}</textarea>
        </label>

        <label>
          <span>HTML</span>
          <textarea name="html" rows="12" required placeholder="<main><h1>{'{{name}}'}</h1></main>"
            >{editing?.html ?? ''}</textarea>
        </label>

        <div class="form-actions">
          <button type="submit" class="btn primary">{editing ? 'Save changes' : 'Create template'}</button>
          {#if editing}
            <button type="button" class="btn" onclick={newTemplate}>Cancel</button>
          {/if}
        </div>
      </form>
    {/key}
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
  h2 { font-size: 1rem; margin: 0.2rem 0 0; }
  .group-title {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
    margin: 1.25rem 0 0.5rem;
  }
  .lede, .notice, .empty {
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
    background: rgba(135, 217, 143, 0.1);
    color: var(--success-soft);
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(120px, 1fr));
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
  .stat strong { display: block; margin-top: 0.35rem; font-size: 1.55rem; }
  .split {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(280px, 0.7fr);
    gap: 2rem;
    margin-bottom: 2rem;
    align-items: start;
  }
  .section-heading { margin-bottom: 0.75rem; }
  .table-wrap {
    overflow-x: auto;
    border: 1px solid var(--border-light, #2A251E);
    margin-bottom: 0.5rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    background: var(--surface, #1E1A15);
  }
  th, td {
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
  .state-published { color: var(--success-soft); }
  .state-draft { color: var(--marigold, #E8C547); }
  .state-retired { color: var(--text-secondary, #B8A88F); }

  .form { display: flex; flex-direction: column; gap: 0.85rem; }
  .form label { display: flex; flex-direction: column; gap: 0.35rem; }
  .form label span {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-secondary, #B8A88F);
  }
  input, select, textarea {
    appearance: none;
    border: 1px solid var(--border-light, #2A251E);
    background: var(--surface, #1E1A15);
    color: var(--text);
    font-family: inherit;
    font-size: var(--text-small);
    padding: 0.5rem 0.6rem;
    border-radius: var(--r-row, 11px);
  }
  textarea { font-family: var(--font-mono, ui-monospace, monospace); resize: vertical; }
  input:focus, select:focus, textarea:focus {
    outline: none;
    border-color: var(--text-secondary, #B8A88F);
  }
  .muted { color: var(--text-secondary, #B8A88F); margin: 0; }
  .form-actions { display: flex; gap: 0.5rem; }
  .actions { display: flex; gap: 0.5rem; white-space: nowrap; align-items: center; }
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
  .btn.primary {
    border-color: var(--sunset, #E8603C);
    color: var(--sunset, #E8603C);
  }
  .btn.danger { color: var(--sunset, #E8603C); }
  .btn.danger:hover { border-color: var(--sunset, #E8603C); }

  @media (max-width: 1024px) {
    .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .split { grid-template-columns: 1fr; }
  }

  .card-result,
  .card-create {
    border: 1px solid var(--border, #3d3530);
    background: var(--surface, #1e1a15);
    padding: 1.25rem 1.5rem;
    margin: 1rem 0 1.5rem;
  }
  .card-result h2,
  .card-create h2 { margin: 0.25rem 0 1rem; }
  .link-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    padding: 0.5rem 0;
  }
  .link-row span { min-width: 7rem; color: var(--text-secondary, #b8a88f); font-size: 0.85rem; }
  .link-row code {
    flex: 1;
    min-width: 12rem;
    overflow-x: auto;
    padding: 0.4rem 0.6rem;
    background: var(--bg, #14120f);
    border: 1px solid var(--border, #3d3530);
    font-size: 0.85rem;
  }
  .hint { color: var(--text-secondary, #b8a88f); font-size: 0.8rem; margin: 0.5rem 0 0; }
  .card-create .field { display: flex; flex-direction: column; gap: 0.35rem; margin-bottom: 0.9rem; }
  .card-create .field span { font-size: 0.85rem; color: var(--text-secondary, #b8a88f); }
  .card-create .field input,
  .card-create .field textarea {
    padding: 0.55rem 0.7rem;
    background: var(--bg, #14120f);
    border: 1px solid var(--border, #3d3530);
    color: var(--text, #ede4d3);
    font: inherit;
  }
</style>
