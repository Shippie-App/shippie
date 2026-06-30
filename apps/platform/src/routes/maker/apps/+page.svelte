<script lang="ts" module>
  type StatusPill = { label: string; cls: 'ok' | 'warn' | 'bad' | 'muted' };

  function statusPill(status: string | null): StatusPill {
    switch (status) {
      case 'success':
        return { label: 'Live', cls: 'ok' };
      case 'building':
        return { label: 'Building', cls: 'warn' };
      case 'failed':
        return { label: 'Failed', cls: 'bad' };
      case 'needs_secrets':
        return { label: 'Needs secrets', cls: 'warn' };
      default:
        return { label: 'Draft', cls: 'muted' };
    }
  }

  const VIS_LABELS: Record<string, string> = {
    public: 'Public',
    unlisted: 'Unlisted',
    private: 'Private',
    team: 'Team',
    local: 'Local',
  };

  const STATUS_CHIPS = [
    { value: 'all', label: 'All' },
    { value: 'live', label: 'Live' },
    { value: 'building', label: 'Building' },
    { value: 'failed', label: 'Failed' },
    { value: 'draft', label: 'Draft' },
  ];

  const VIS_OPTIONS = [
    { value: 'all', label: 'All visibility' },
    { value: 'public', label: 'Public' },
    { value: 'unlisted', label: 'Unlisted' },
    { value: 'private', label: 'Private' },
    { value: 'team', label: 'Team' },
  ];

  const SORT_OPTIONS = [
    { value: 'updated:desc', label: 'Recently updated' },
    { value: 'updated:asc', label: 'Oldest first' },
    { value: 'name:asc', label: 'Name A–Z' },
    { value: 'name:desc', label: 'Name Z–A' },
    { value: 'deployed:desc', label: 'Recently deployed' },
  ];

  function formatRelative(iso: string | null): string {
    if (!iso) return 'never';
    const diff = Date.now() - new Date(iso).getTime();
    const m = Math.floor(diff / 60_000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24);
    if (d < 30) return `${d}d ago`;
    return `${Math.floor(d / 30)}mo ago`;
  }
</script>

<script lang="ts">
  import { page as pageStore } from '$app/stores';
  import { goto, invalidate } from '$app/navigation';
  import { toast } from '$lib/stores/toast';
  import MakerShareSheet from '$components/maker/MakerShareSheet.svelte';
  import { publicUrlFor, shareStateFor } from '$lib/maker/share';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import StatTile from '$lib/components/ui/StatTile.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Select from '$lib/components/ui/Select.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  const demo = $derived(data.demoDiagnostics);

  async function changeVisibility(slug: string, next: string) {
    const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/visibility`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visibility_scope: next }),
    });
    if (!res.ok) {
      toast.push({ kind: 'error', message: 'Visibility change failed.' });
      await invalidate('app:apps');
      return;
    }
    const j = (await res.json()) as { metadata_synced?: boolean };
    if (j.metadata_synced === false) {
      toast.push({ kind: 'warning', message: `Set to ${next}. May take 30 s to propagate.` });
    } else {
      toast.push({ kind: 'success', message: `Set to ${next}.` });
    }
    await invalidate('app:apps');
  }

  let shareSheet = $state<{ open: boolean; url: string; title: string }>({
    open: false,
    url: '',
    title: '',
  });
  function openShare(url: string, name: string) {
    shareSheet = { open: true, url, title: `Share ${name}` };
  }
  const f = $derived(data.filters);
  const totalPages = $derived(Math.max(1, Math.ceil(data.total / data.pageSize)));
  const rangeStart = $derived(data.total === 0 ? 0 : (f.page - 1) * data.pageSize + 1);
  const rangeEnd = $derived(Math.min(f.page * data.pageSize, data.total));
  const hasFilters = $derived(f.q !== '' || f.status !== 'all' || f.visibility !== 'all');

  function applyParam(key: string, value: string) {
    const url = new URL($pageStore.url);
    if (value && value !== 'all') url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    url.searchParams.delete('p');
    void goto(url, { keepFocus: true, noScroll: true });
  }

  function submitSearch(event: SubmitEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const value = String(new FormData(form).get('q') ?? '').trim();
    applyParam('q', value);
  }

  function clearAll() {
    void goto('/maker/apps', { noScroll: true });
  }

  function gotoPage(p: number) {
    const url = new URL($pageStore.url);
    if (p <= 1) url.searchParams.delete('p');
    else url.searchParams.set('p', String(p));
    void goto(url);
  }

  function deployKind(status: string | null): 'live' | 'expiring' | 'shareable' | 'neutral' {
    if (status === 'success') return 'live';
    if (status === 'building') return 'expiring';
    if (status === 'failed') return 'shareable';
    return 'neutral';
  }
</script>

<svelte:head><title>Maker apps · Shippie</title></svelte:head>

<PageHeader eyebrow="Maker" title="Apps">
  {#snippet actions()}
    <Button href="/ship?type=app" variant="primary" size="sm">Ship an app</Button>
  {/snippet}
</PageHeader>

<!-- Summary stats -->
<div class="stats-grid">
  <StatTile label="Total" value={String(data.counts.total)} accent="cream" />
  <StatTile label="Live" value={String(data.counts.live)} accent="sage" />
  <StatTile label="Private" value={String(data.counts.private)} accent="marigold" />
</div>

{#if data.counts.total === 0}
  <EmptyState
    title="Ship or claim your first app."
    body="Maker only shows apps whose account owner matches {data.user.email}."
  >
    {#snippet actions()}
      <Button href="/ship?type=app" variant="primary">Ship an app</Button>
      {#if data.user.isAdmin}
        <Button href="/admin" variant="secondary">Admin</Button>
      {/if}
    {/snippet}
    {#snippet children()}
      {#if data.user.isAdmin}
        <Disclosure summary="Demo app diagnostics">
          {#snippet children()}
            {#if demo.rows.length > 0}
              <p class="diag-note">
                Demo rows found: {demo.rows.map((row) => row.slug).join(', ')}.
                {demo.ownedSlugs.length === 0 ? 'None are owned by this account.' : `Owned here: ${demo.ownedSlugs.join(', ')}.`}
              </p>
            {:else}
              <p class="diag-note">No seeded demo rows were found in this database.</p>
            {/if}
          {/snippet}
        </Disclosure>
      {/if}
    {/snippet}
  </EmptyState>
{:else}
  <!-- Search + filter controls -->
  <Section eyebrow="Search & filter">
    {#snippet children()}
      <form class="search-row" onsubmit={submitSearch} role="search">
        <Input
          type="search"
          name="q"
          placeholder="Search by name or slug"
          value={f.q}
          aria-label="Search apps"
        />
        <Button type="submit" variant="primary" size="sm">Search</Button>
      </form>
      <div class="filter-row">
        <div class="status-chips" role="group" aria-label="Filter by status">
          {#each STATUS_CHIPS as chip}
            <button
              type="button"
              class="filter-chip"
              class:active={f.status === chip.value}
              aria-pressed={f.status === chip.value}
              onclick={() => applyParam('status', chip.value)}
            >{chip.label}</button>
          {/each}
        </div>
        <div class="select-row">
          <Select
            aria-label="Filter by visibility"
            value={f.visibility}
            onchange={(e: Event) => applyParam('visibility', (e.currentTarget as HTMLSelectElement).value)}
          >
            {#snippet children()}
              {#each VIS_OPTIONS as opt}
                <option value={opt.value} selected={f.visibility === opt.value}>{opt.label}</option>
              {/each}
            {/snippet}
          </Select>
          <Select
            aria-label="Sort apps"
            value={f.sort}
            onchange={(e: Event) => applyParam('sort', (e.currentTarget as HTMLSelectElement).value)}
          >
            {#snippet children()}
              {#each SORT_OPTIONS as opt}
                <option value={opt.value} selected={f.sort === opt.value}>{opt.label}</option>
              {/each}
            {/snippet}
          </Select>
        </div>
      </div>
    {/snippet}
  </Section>

  <!-- Result meta -->
  <p class="result-meta">
    {#if data.total === 0}
      No apps match your filters.
    {:else}
      Showing {rangeStart}–{rangeEnd} of {data.total}{hasFilters ? ' matching' : ''}.
    {/if}
    {#if hasFilters}
      <button type="button" class="clear-btn" onclick={clearAll}>Clear filters</button>
    {/if}
  </p>

  {#if data.total === 0}
    <EmptyState title="No apps match your filters." body="Try a different search or filter." />
  {:else}
    <!-- Apps list -->
    <Section eyebrow="Apps">
      {#snippet children()}
        <div class="artifact-list">
          {#each data.apps as app (app.id)}
            {@const pill = statusPill(app.latestDeployStatus)}
            {@const share = shareStateFor(app)}
            <div class="artifact-wrap">
              <ArtifactRow
                name={app.name}
                kind={deployKind(app.latestDeployStatus)}
                meta={formatRelative(app.lastDeployedAt)}
                placard={app.visibilityScope === 'team' || app.visibilityScope === 'local'
                  ? VIS_LABELS[app.visibilityScope] ?? app.visibilityScope
                  : undefined}
                href={`/maker/apps/${app.slug}`}
              >
                {#snippet actions()}
                  {#if app.visibilityScope !== 'team' && app.visibilityScope !== 'local'}
                    <select
                      class="vis-select"
                      value={app.visibilityScope}
                      onchange={(e) => changeVisibility(app.slug, (e.target as HTMLSelectElement).value)}
                      onclick={(e) => e.stopPropagation()}
                      aria-label={`Visibility for ${app.name}`}
                    >
                      <option value="public">Public</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="private">Private</option>
                    </select>
                  {/if}
                  <Chip kind={pill.cls === 'ok' ? 'live' : pill.cls === 'bad' ? 'danger' : pill.cls === 'warn' ? 'expiring' : 'neutral'}>{pill.label}</Chip>
                  <span class="row-actions">
                    {#if share.kind !== 'blocked'}
                      <a class="row-action" href={publicUrlFor(app.slug)} target="_blank" rel="noreferrer">Open</a>
                    {/if}
                    {#if share.kind === 'public'}
                      <button class="row-action" type="button" onclick={() => openShare(share.url, app.name)}>Share</button>
                    {:else if share.kind === 'invite'}
                      <a class="row-action" href={share.href}>Share</a>
                    {/if}
                    <a class="row-action" href={`/ship?type=app&update=${encodeURIComponent(app.slug)}`}>Ship new version</a>
                    <a class="row-action manage" href={`/maker/apps/${app.slug}`}>Manage</a>
                  </span>
                {/snippet}
              </ArtifactRow>
            </div>
          {/each}
        </div>
      {/snippet}
    </Section>

    {#if totalPages > 1}
      <nav class="pager" aria-label="Pagination">
        <Button type="button" variant="secondary" size="sm" disabled={f.page <= 1} onclick={() => gotoPage(f.page - 1)}>← Prev</Button>
        <span class="pager-label">Page {f.page} of {totalPages}</span>
        <Button type="button" variant="secondary" size="sm" disabled={f.page >= totalPages} onclick={() => gotoPage(f.page + 1)}>Next →</Button>
      </nav>
    {/if}
  {/if}
{/if}

<MakerShareSheet
  open={shareSheet.open}
  url={shareSheet.url}
  title={shareSheet.title}
  onClose={() => (shareSheet.open = false)}
/>

<style>
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin-bottom: 1.25rem;
  }

  .search-row {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
  }

  .filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    justify-content: space-between;
    align-items: center;
  }

  .status-chips {
    display: flex;
    gap: 0.3rem;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .status-chips::-webkit-scrollbar {
    display: none;
  }

  .filter-chip {
    flex: 0 0 auto;
    min-height: 36px;
    padding: 0 0.7rem;
    border: 1px solid var(--lumen-rule);
    background: transparent;
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    cursor: pointer;
    white-space: nowrap;
    border-radius: var(--lumen-r-pill);
    transition: background 0.15s var(--lumen-ease), color 0.15s var(--lumen-ease), border-color 0.15s var(--lumen-ease);
  }

  .filter-chip.active {
    border-color: var(--lumen-sunset);
    background: rgba(232, 96, 60, 0.12);
    color: var(--lumen-sunset);
  }

  .select-row {
    display: flex;
    gap: 0.4rem;
  }

  .result-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
    align-items: center;
    margin: 0.75rem 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
  }

  .clear-btn {
    border: 0;
    background: none;
    color: var(--lumen-sunset);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    padding: 0;
  }

  .artifact-list {
    display: grid;
    gap: 0;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    overflow: hidden;
  }

  .artifact-wrap {
    border-bottom: 1px solid var(--lumen-rule);
  }

  .artifact-wrap:last-child {
    border-bottom: none;
  }

  .vis-select {
    padding: 0.2rem 0.45rem;
    background: rgba(237, 228, 211, 0.04);
    border: 1px solid var(--lumen-rule);
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    border-radius: var(--lumen-r-sm);
    cursor: pointer;
  }

  .row-actions {
    display: inline-flex;
    gap: 0.3rem;
    align-items: center;
  }

  .row-action {
    display: inline-flex;
    align-items: center;
    padding: 0.3rem 0.55rem;
    color: var(--lumen-sunset);
    font-weight: 600;
    font-size: var(--text-caption);
    text-decoration: none;
    white-space: nowrap;
    border: 1px solid transparent;
    border-radius: var(--lumen-r-sm);
    transition: border-color 0.15s var(--lumen-ease);
  }

  button.row-action {
    background: none;
    cursor: pointer;
    font-family: inherit;
  }

  .row-action.manage {
    border-color: var(--lumen-rule);
    color: var(--lumen-cream);
  }

  .diag-note {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .pager {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    margin-top: 1.25rem;
  }

  .pager-label {
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
  }

  @media (max-width: 640px) {
    .filter-row {
      flex-direction: column;
      align-items: stretch;
    }

    .select-row {
      justify-content: space-between;
    }
  }
</style>
