<!--
  Mobile switcher. It is intentionally scoped to app-home context (running,
  saved, recent); full catalog discovery lives on /apps/browse.
-->
<script lang="ts">
  import Sheet from '$lib/components/ui/Sheet.svelte';
  import { AppRow, appState, type AppDisplay } from '$lib/components/app-surface';
  import { isOnline } from '$lib/stores/network-status';
  import type { RailGroups, RailApp } from './rail-groups';
  import { buildAppSwitcherSections } from './app-switcher';

  interface Props {
    open: boolean;
    groups: RailGroups;
    allApps: RailApp[];
    onOpen: (slug: string) => void;
    onClose: () => void;
    onCloseApp?: (slug: string) => void;
  }
  let { open, groups, allApps, onOpen, onClose, onCloseApp = undefined }: Props = $props();

  const EMPTY_SLUGS: ReadonlySet<string> = new Set();
  function railAppToTile(app: RailApp): AppDisplay {
    return {
      slug: app.slug,
      name: app.name,
      category: app.category ?? null,
      iconUrl: app.iconUrl ?? null,
      themeColor: app.themeColor ?? app.accent,
      glyph: app.icon,
      firstPartySigned: false,
      badges: [],
    };
  }
  function stateForApp(app: RailApp, sectionId: string) {
    return appState({
      slug: app.slug,
      isRunning: sectionId === 'open',
      savedSlugs: sectionId === 'saved' ? new Set([app.slug]) : EMPTY_SLUGS,
      recentSlugs: sectionId === 'recent' ? new Set([app.slug]) : EMPTY_SLUGS,
      download: undefined,
      updateSeverity: null,
      surface: 'drawer',
    });
  }

  let query = $state('');
  const contextCount = $derived(new Set([
    ...groups.open.map((app) => app.slug),
    ...groups.saved.map((app) => app.slug),
    ...groups.recent.map((app) => app.slug),
  ]).size);
  const searchable = $derived(contextCount > 8);
  const sections = $derived(buildAppSwitcherSections({ groups, allApps, query }));
  const hasResults = $derived(sections.some((section) => section.apps.length > 0));

  function pick(slug: string) {
    onOpen(slug);
    onClose();
  }

  function closeRunning(slug: string) {
    onCloseApp?.(slug);
  }
</script>

<Sheet
  open={open}
  onClose={onClose}
  label="Apps"
  dismissOnBack={false}
>
  <div class="switcher">
    <header class="switcher-head">
      <div>
        <p>Apps</p>
        <h3>Apps close by</h3>
      </div>
      <button type="button" aria-label="Close apps" onclick={onClose}>×</button>
    </header>

    <nav class="switcher-nav" aria-label="App destinations">
      <button type="button" class="current" aria-current="page" onclick={onClose}>Apps</button>
      <a href="/ship" onclick={onClose}>Ship</a>
      <a href="/you" onclick={onClose}>You</a>
    </nav>

    {#if !$isOnline}
      <p class="offline-notice" role="status">
        <span class="offline-dot" aria-hidden="true"></span>
        Offline — saved apps still work
      </p>
    {/if}

    {#if searchable}
      <label class="switcher-search" aria-label="Search apps">
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          autocomplete="off"
          spellcheck="false"
          placeholder="Search your apps"
          bind:value={query}
        />
        {#if query}
          <button type="button" aria-label="Clear search" onclick={() => (query = '')}>×</button>
        {/if}
      </label>
    {/if}

    {#if hasResults}
      {#each sections as section (section.id)}
        <section class="app-section" aria-labelledby={`switcher-${section.id}`}>
          <div class="section-head">
            <h4 id={`switcher-${section.id}`}>{section.label}</h4>
            <span>{section.total}</span>
          </div>
          <div class="app-list">
            {#each section.apps as app (app.slug)}
              <AppRow
                app={railAppToTile(app)}
                state={stateForApp(app, section.id)}
                current={section.id === 'open'}
                hideRelationship
                caption={section.id !== 'open' && section.id !== 'saved' && section.id !== 'recent'
                  ? (app.category ?? 'App')
                  : ''}
                onOpen={() => pick(app.slug)}
                onClose={section.id === 'open' && onCloseApp
                  ? () => { closeRunning(app.slug); onClose(); }
                  : undefined}
              />
            {/each}
          </div>
          {#if section.hidden > 0}
            <p class="section-more">Showing first {section.apps.length}. Search to narrow {section.hidden} more.</p>
          {/if}
        </section>
      {/each}
    {:else}
      <div class="empty">
        <strong>No apps found</strong>
        <p>Search saved, recent, and running apps here. Apps has the full catalog.</p>
        <a href="/apps" onclick={onClose}>Open Apps →</a>
      </div>
    {/if}
  </div>
</Sheet>

<style>
  .switcher {
    display: grid;
    gap: 12px;
    min-width: 0;
  }

  .switcher-head {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border-light);
  }

  .switcher-head p,
  .switcher-head h3 {
    margin: 0;
  }

  .switcher-head p {
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--sunset);
  }

  .switcher-head h3 {
    margin-top: 3px;
    font-family: var(--font-heading);
    font-size: var(--text-heading);
    line-height: 1;
    color: var(--text);
  }

  .switcher-head button {
    width: var(--touch-min);
    height: var(--touch-min);
    display: grid;
    place-items: center;
    border: 1px solid var(--border-light);
    border-radius: var(--lumen-r-pill, 999px);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-lede);
    cursor: pointer;
  }

  .switcher-head button:hover,
  .switcher-head button:focus-visible {
    color: var(--sunset);
    border-color: var(--sunset);
    outline: none;
  }

  .switcher-nav {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .switcher-nav a,
  .switcher-nav button {
    min-height: var(--touch-min);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 12px;
    border: 1px solid var(--border-light);
    border-radius: var(--lumen-r-pill, 999px);
    background: transparent;
    color: var(--text-secondary);
    text-decoration: none;
    font: inherit;
    font-size: var(--text-small);
    cursor: pointer;
  }

  .switcher-nav button {
    appearance: none;
    -webkit-appearance: none;
  }

  .switcher-nav .current {
    color: var(--sunset);
    border-color: color-mix(in srgb, var(--sunset) 54%, var(--border-light));
    background: color-mix(in srgb, var(--sunset) 8%, transparent);
  }

  .switcher-nav a:focus-visible,
  .switcher-nav a:hover,
  .switcher-nav button:focus-visible,
  .switcher-nav button:hover {
    color: var(--text);
    border-color: var(--border);
    outline: none;
  }

  /* One quiet hairline line — offline is a state, not an alert. */
  .offline-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border-light);
    color: var(--text-light);
    font-size: var(--text-small);
  }

  .offline-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--text-light);
    flex: none;
  }

  .switcher-search {
    min-height: var(--touch-min);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    border: 1px solid var(--border-light);
    border-radius: var(--lumen-r-pill, 999px);
    background: var(--surface);
    padding: 0 10px;
  }
  .switcher-search span {
    color: var(--text-light);
    font-family: var(--font-mono);
  }
  .switcher-search input {
    min-width: 0;
    min-height: var(--touch-min);
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    outline: none;
  }
  .switcher-search button {
    width: var(--touch-min);
    height: var(--touch-min);
    border: 1px solid transparent;
    border-radius: var(--lumen-r-pill, 999px);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .switcher-search button:hover,
  .switcher-search button:focus-visible {
    color: var(--sunset);
    border-color: var(--border-light);
  }

  .app-section {
    display: grid;
    gap: 6px;
  }
  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .section-head h4 {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--text-light);
  }
  .section-head span,
  .section-more {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  /* Rows sit directly on the panel (transparent AppRows with their own
     dividers) — no nested bordered box, so the list aligns with the header
     and the panel's own elevation carries the layering. */
  .app-list {
    display: grid;
    border-top: 1px solid var(--border-light);
  }
  .section-more {
    margin: 2px 0 0;
  }
  .empty {
    padding: 4px 0 2px;
    display: grid;
    gap: 8px;
  }
  .empty strong {
    font-family: var(--font-heading);
    font-size: var(--text-body);
    font-weight: 600;
    color: var(--text);
  }
  .empty p {
    margin: 0;
    max-width: 42ch;
    font-size: var(--text-small);
    line-height: 1.5;
    color: var(--text-secondary);
  }
  .empty a {
    min-height: var(--touch-min);
    margin-top: 2px;
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    color: var(--sunset);
    font: inherit;
    font-size: var(--text-small);
    text-decoration: none;
  }
</style>
