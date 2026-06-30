<!--
  Phase 3 — first-run Apps empty state. Shown in the home canvas when
	  the device has no apps yet (no open/saved/recent). Small + operational:
  a slim hero band, a few curated starters, and a browse-all link. Not a
  marketing page — "Apps home happens to be empty".
-->
<script lang="ts">
  import {
    AppRow,
    containerAppToAppDisplay,
    appState,
  } from '$lib/components/app-surface';
  import type { ContainerApp } from './state';

  interface Props {
    starters: ContainerApp[];
    totalCount: number;
    onOpen: (app: ContainerApp) => void;
  }
  let { starters, totalCount, onOpen }: Props = $props();
  const EMPTY_SLUGS: ReadonlySet<string> = new Set();

  function stateFor(app: ContainerApp) {
    return appState({
      slug: app.slug,
      isRunning: false,
      savedSlugs: EMPTY_SLUGS,
      recentSlugs: EMPTY_SLUGS,
      download: undefined,
      updateSeverity: null,
      surface: 'dock',
    });
  }
</script>

<div class="dock-empty">
  <div class="hero">
    <p class="hero-eyebrow">Wrap · Run · Connect</p>
    <h2 class="hero-title">Your apps live here</h2>
    <p class="hero-sub">Everything local. No account needed.</p>
  </div>

  {#if starters.length > 0}
    <p class="starters-label">Start with these</p>
    <div class="starters">
      {#each starters as app (app.slug)}
        <AppRow
          app={containerAppToAppDisplay(app)}
          state={stateFor(app)}
          caption={app.category ?? 'App'}
          hideRelationship
          onOpen={() => onOpen(app)}
        />
      {/each}
    </div>
  {/if}

	  <a class="browse-all" href="/apps/browse">Browse all {totalCount} apps →</a>
</div>

<style>
  .dock-empty { display: flex; flex-direction: column; gap: var(--space-lg); padding: var(--space-lg) 0; }
  .hero { background: var(--surface); border: 1px solid var(--border-light); padding: var(--space-md) var(--space-lg); }
  .hero-eyebrow { font-family: var(--font-mono); font-size: var(--text-caption); letter-spacing: 0.16em; text-transform: uppercase; color: var(--sunset); margin: 0 0 var(--space-xs); }
  .hero-title { font-family: var(--font-heading); font-size: var(--text-subhead); color: var(--text); margin: 0; }
  .hero-sub { font-size: var(--text-small); color: var(--text-secondary); margin: var(--space-xs) 0 0; }
  .starters-label { font-family: var(--font-mono); font-size: var(--text-caption); letter-spacing: 0.14em; text-transform: uppercase; color: var(--text-light); margin: 0; }
  .starters {
    display: grid;
    border: 1px solid var(--border-light);
    background: var(--surface);
  }
  .starters :global(.row:last-child) {
    border-bottom: 0;
  }
  .browse-all {
    min-height: var(--touch-min);
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    color: var(--sunset);
    font-size: var(--text-small);
  }
</style>
