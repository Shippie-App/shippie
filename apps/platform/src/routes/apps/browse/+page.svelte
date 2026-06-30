<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageProps } from './$types';
  import { goto } from '$app/navigation';
  import {
    AppCard,
    AppRow,
    launcherAppToAppDisplay,
    appState,
  } from '$lib/components/app-surface';
  import SearchBar from '$lib/components/marketplace/SearchBar.svelte';
  import SpatialBG from '$lib/components/ui/SpatialBG.svelte';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import { displayCategory } from '$lib/marketplace/display-text';
  import { suggestApps, suggestCategories } from '$lib/marketplace/search-fallback';
  import { refreshCachedSlugs, ensureAppOffline, offlineStatuses } from '$lib/stores/cached-slugs';
  import {
    hydrateLauncherMemory,
    launcherMemory,
    saveAppToDock,
  } from '$lib/stores/launcher-memory';
  import { toast } from '$lib/stores/toast';
  import { startCatalogSync } from '$lib/client/catalog-sync';

  let { data }: PageProps = $props();
  // Below this width Browse uses a row list, not a card grid (spec §7).
  let viewportWidth = $state(1280);
  const useRows = $derived(viewportWidth <= 768);

  type LauncherApp = (typeof data.apps)[number];

  const appBySlug = $derived.by(() => new Map(data.apps.map((app) => [app.slug, app])));
  const filtered = $derived(Boolean(data.query || data.categoryFilter || data.remixableFilter));
  const savedSet = $derived.by(() => new Set($launcherMemory.saved));
  const EMPTY_SLUGS: ReadonlySet<string> = new Set();

  // Dynamic per-app state for the browse surface. Browse is catalog/saved
  // only — no running/recent/update axis here — so the selector drives
  // just the save (+) / repair (↻) affordance and hides remove.
  function stateFor(app: LauncherApp) {
    return appState({
      slug: app.slug,
      isRunning: false,
      savedSlugs: savedSet,
      recentSlugs: EMPTY_SLUGS,
      download: $offlineStatuses[app.slug]?.state,
      updateSeverity: null,
      surface: 'apps',
    });
  }

  // Save = make available offline, then add to Apps. Never a toggle:
  // on the repair case the app is already saved, so we re-ensure the
  // offline copy instead of unsaving it.
  async function saveApp(app: LauncherApp) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.push({ kind: 'info', message: 'Reconnect to save this app for offline use.' });
      return;
    }

    const alreadySaved = savedSet.has(app.slug);
    toast.push({ kind: 'info', message: `Saving ${app.name} for offline...` });
    try {
      const result = await ensureAppOffline(app.slug);
      if (result.state === 'saved') {
        if (!alreadySaved) saveAppToDock(app.slug);
        toast.push({ kind: 'success', message: `${app.name} is saved to Apps and available offline.` });
        return;
      }
      toast.push({ kind: 'error', message: `${app.name} needs another online refresh before it is saved.` });
    } catch {
      toast.push({ kind: 'error', message: `${app.name} could not be saved offline yet.` });
    }
  }
  const fallbackApps = $derived.by(() =>
    filtered && data.apps.length === 0 && data.query
      ? suggestApps(data.query, data.suggestionPool ?? [], 4)
      : [],
  );
  const fallbackCategories = $derived.by(() =>
    filtered && data.apps.length === 0 && data.query
      ? suggestCategories(data.query, data.categories ?? [], 3)
      : [],
  );
  onMount(() => {
    hydrateLauncherMemory();
    const stopCatalogSync = startCatalogSync();
    void refreshCachedSlugs(data.apps.map((app) => app.slug));
    // Active category chip auto-centers in the horizontal scroll rail
    // on mobile so the user can see which filter they're on.
    requestAnimationFrame(() => {
      const active = document.querySelector('.cats .cat-chip.active');
      if (active && 'scrollIntoView' in active) {
        try {
          (active as HTMLElement).scrollIntoView({ inline: 'center', block: 'nearest' });
        } catch {
          /* older browsers: no-op */
        }
      }
    });
    return () => {
      stopCatalogSync();
    };
  });

  // The 'i' affordance goes straight to the canonical app detail page —
  // no intermediate inspector popup.
  function inspectApp(app: LauncherApp) {
    void goto(`/apps/${encodeURIComponent(app.slug)}`);
  }

  function pageHref(
    q: string,
    page: number,
    category: string | null | undefined,
    remixable = data.remixableFilter,
  ): string {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (page > 1) params.set('p', String(page));
    if (category) params.set('category', category);
    if (remixable) params.set('remixable', '1');
    const qs = params.toString();
    return qs ? `/apps/browse?${qs}` : '/apps/browse';
  }

  // Categories are a proper toggle: clicking the active chip removes
  // the filter, clicking another swaps. The href is computed from
  // *current* state so the URL params stay in sync.
  function categoryHref(cat: string | null): string {
    const params = new URLSearchParams();
    if (data.query) params.set('q', data.query);
    if (cat) params.set('category', cat);
    if (data.remixableFilter) params.set('remixable', '1');
    const qs = params.toString();
    return qs ? `/apps/browse?${qs}` : '/apps/browse';
  }

  function remixableHref(active: boolean): string {
    const params = new URLSearchParams();
    if (data.query) params.set('q', data.query);
    if (data.categoryFilter) params.set('category', data.categoryFilter);
    if (!active) params.set('remixable', '1');
    const qs = params.toString();
    return qs ? `/apps/browse?${qs}` : '/apps/browse';
  }

  function runHref(slug: string): string {
    return `/${encodeURIComponent(slug)}`;
  }
</script>

<svelte:head>
  <title>Browse apps — Shippie</title>
  <meta name="description" content="Search and browse local apps on Shippie." />
</svelte:head>

<svelte:window bind:innerWidth={viewportWidth} />

<SpatialBG register="primary">
  <div class="page">
      <header class="head wrap">
        <div class="head-grid">
          <PageHeader eyebrow="Shippie" title="Browse" rule={false} />
          <div class="head-controls">
            <SearchBar
              initial={data.query}
              placeholder="Search by app, need, or category..."
              remixable={data.remixableFilter}
              category={data.categoryFilter}
            />
            {#if data.categories.length > 0}
              <ul class="cats" aria-label="Browse categories">
                <li>
                  <a class="cat-chip" class:active={!data.categoryFilter} href={categoryHref(null)}>All</a>
                </li>
                {#if data.remixableFilter}
                  <li>
                    <a
                      class="cat-chip"
                      class:active={data.remixableFilter}
                      href={remixableHref(data.remixableFilter)}
                      aria-current="page"
                    >
                      Remixable ✕
                    </a>
                  </li>
                {/if}
                {#each data.categories as cat (cat)}
                  {@const isActive = data.categoryFilter === cat}
                  <li>
                    <a
                      class="cat-chip"
                      class:active={isActive}
                      href={categoryHref(isActive ? null : cat)}
                      aria-current={isActive ? 'page' : undefined}
                    >
                      {displayCategory(cat)}{#if isActive} ✕{/if}
                    </a>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        </div>
      </header>

      <div class="results wrap">
        <Section
          eyebrow={data.apps.length === 0 && data.query
            ? `No matches for "${data.query}"`
            : data.query
            ? `Results for "${data.query}"`
            : data.remixableFilter
            ? 'Remixable apps'
            : 'Browse apps'}
        >
          {#snippet action()}
            <span class="results-count">
              {data.apps.length === 0
                ? 'no matches'
                : `${data.apps.length} app${data.apps.length === 1 ? '' : 's'}`}
            </span>
          {/snippet}

          {#if data.apps.length > 0}
            <ul class="launcher-grid" class:compact-grid={!useRows} class:row-list={useRows} role="list">
              {#each data.apps as app (app.slug)}
                <li>
                  {#if useRows}
                    <AppRow
                      app={launcherAppToAppDisplay(app)}
                      state={stateFor(app)}
                      href={runHref(app.slug)}
                      intent="launch"
                      onSave={() => saveApp(app)}
                      onInfo={() => inspectApp(app)}
                    />
                  {:else}
                    <AppCard
                      app={launcherAppToAppDisplay(app)}
                      state={stateFor(app)}
                      href={runHref(app.slug)}
                      intent="launch"
                      onSave={() => saveApp(app)}
                      onInfo={() => inspectApp(app)}
                    />
                  {/if}
                </li>
              {/each}
            </ul>
          {:else}
            <EmptyState
              title={data.query ? `Nothing matching "${data.query}"` : 'No apps here yet.'}
              body={fallbackApps.length > 0
                ? 'Try one of these or browse a category.'
                : 'Try another word or a category.'}
            >
              {#snippet actions()}
                <a class="empty-clear" href={pageHref('', 1, data.categoryFilter, false)}>clear search →</a>
                {#if fallbackCategories.length > 0}
                  <span class="empty-cats" aria-label="Suggested categories">
                    {#each fallbackCategories as cat (cat)}
                      <a class="cat-chip" href={categoryHref(cat)}>{displayCategory(cat)}</a>
                    {/each}
                  </span>
                {/if}
              {/snippet}
            </EmptyState>
            {#if fallbackApps.length > 0}
              <ul class="launcher-grid" class:compact-grid={!useRows} class:row-list={useRows} role="list">
                {#each fallbackApps as app (app.slug)}
                  <li>
                    {#if useRows}
                      <AppRow
                        app={launcherAppToAppDisplay(app)}
                        state={stateFor(app)}
                        href={runHref(app.slug)}
                        intent="launch"
                        onSave={() => saveApp(app)}
                        onInfo={() => inspectApp(app)}
                      />
                    {:else}
                      <AppCard
                        app={launcherAppToAppDisplay(app)}
                        state={stateFor(app)}
                        href={runHref(app.slug)}
                        intent="launch"
                        onSave={() => saveApp(app)}
                        onInfo={() => inspectApp(app)}
                      />
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
          {/if}
        </Section>

        {#if data.page > 1 || data.hasMore}
          <nav class="pager" aria-label="Pagination">
            {#if data.page > 1}
              <a class="page-link" href={pageHref(data.query, data.page - 1, data.categoryFilter)} rel="prev">← Previous</a>
            {:else}
              <span></span>
            {/if}
            {#if data.hasMore}
              <a class="page-link" href={pageHref(data.query, data.page + 1, data.categoryFilter)} rel="next">Next →</a>
            {/if}
          </nav>
        {/if}
      </div>
  </div>
</SpatialBG>

<style>
  .page {
    padding-top: clamp(1.35rem, 2.4vw, var(--space-xl));
    padding-bottom: max(var(--space-3xl), var(--mobile-dock-clearance));
  }

  .head {
    padding-top: clamp(0.75rem, 1.8vw, 1.35rem);
    padding-bottom: clamp(0.9rem, 1.8vw, 1.35rem);
  }

  .head-grid {
    display: grid;
    grid-template-columns: minmax(220px, 0.42fr) minmax(0, 0.76fr);
    gap: clamp(2rem, 5vw, 6rem);
    align-items: end;
  }

  .head-controls {
    width: 100%;
    min-width: 0;
    justify-self: end;
    display: grid;
    gap: 0.75rem;
  }

  .head-controls :global(.search-form) {
    max-width: none;
    min-width: 0;
  }

  /* Category chips */
  .cats {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-start;
    overflow: visible;
    scrollbar-width: none;
  }

  .cats::-webkit-scrollbar {
    display: none;
  }

  .cats li {
    flex: 0 0 auto;
  }

  .cats a,
  .cats .cat-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    padding: 0 14px;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-pill);
    text-decoration: none;
    transition: color 0.15s, border-color 0.15s, background 0.15s;
  }

  .cats a:hover,
  .cats .cat-chip:hover {
    color: var(--lumen-sunset);
    border-color: rgba(232, 96, 60, 0.44);
  }

  .cats .cat-chip.active {
    color: var(--lumen-sunset);
    background: var(--lumen-state-shareable-bg);
    border-color: rgba(232, 96, 60, 0.44);
  }

  /* Results area */
  .results {
    padding-top: clamp(0.8rem, 1.9vw, 1.45rem);
    border-top: 1px solid var(--lumen-rule);
  }

  .results :global(.section) {
    padding-block: 0;
  }

  .results :global(.section-rule) {
    display: none;
  }

  .results-count {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    letter-spacing: 0.08em;
  }

  /* App grid */
  .launcher-grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: clamp(0.7rem, 1.35vw, var(--space-md));
  }

  .compact-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
  }

  /* Mobile (≤768): browse as a single-column row list, not cards. */
  .row-list {
    grid-template-columns: 1fr;
    gap: 0;
    border-top: 1px solid var(--lumen-rule);
  }

  .row-list li { min-width: 0; }

  /* Pagination */
  .pager {
    margin-top: var(--space-2xl);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-md);
  }

  .page-link {
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
    color: var(--lumen-sunset);
    text-decoration: none;
  }

  .page-link:hover { text-decoration: underline; }

  /* Empty state extras */
  .empty-clear {
    display: inline-flex;
    align-items: center;
    padding: 0.45rem 1rem;
    border-radius: var(--lumen-r-btn);
    background: rgba(232, 96, 60, 0.1);
    border: 1px solid rgba(232, 96, 60, 0.26);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-sunset);
    text-decoration: none;
    transition: background 0.15s, border-color 0.15s;
  }

  .empty-clear:hover {
    background: rgba(232, 96, 60, 0.18);
    border-color: rgba(232, 96, 60, 0.44);
  }

  .empty-cats {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  /* Responsive */
  @media (max-width: 1024px) {
    .head-grid {
      grid-template-columns: 1fr;
      gap: 1rem;
    }
    .head-controls {
      width: 100%;
      justify-self: stretch;
    }
    .cats {
      flex-wrap: nowrap;
      overflow-x: auto;
      padding: 0 1.25rem 2px 0;
      scroll-padding-left: var(--mobile-page-gutter);
      scroll-padding-right: var(--mobile-page-gutter-right);
      -webkit-mask-image: linear-gradient(to right, #000 92%, transparent);
      mask-image: linear-gradient(to right, #000 92%, transparent);
    }
  }

  @media (max-width: 640px) {
    .compact-grid {
      grid-template-columns: 1fr;
    }
    .page {
      padding-top: 10px;
    }
    .head {
      padding-top: 10px;
      padding-bottom: 10px;
    }
    .head-grid {
      gap: 10px;
    }
    .head-controls {
      gap: 8px;
    }
    .results {
      padding-top: 10px;
    }
    .cats {
      gap: 6px;
      padding: 0 var(--mobile-page-gutter-right) 2px 0;
    }
    .cats a,
    .cats .cat-chip {
      min-height: 40px;
      padding: 0 12px;
    }
  }
</style>
