<script lang="ts">
  import InsightStrip from '$lib/container/InsightStrip.svelte';
  import Sheet from '$lib/components/ui/Sheet.svelte';
  import {
    AppRow,
    appState,
    type AppDisplay,
  } from '$lib/components/app-surface';
  import type { UpdateCard } from '$lib/container/state';
  import type { RailGroups, RailApp } from '$lib/container/rail-groups';
  import {
    updateBadgeLabel,
    updateChips,
    updateCounts,
    updateReviewNote,
    updateSeverity,
    updateSummary,
  } from '$lib/container/update-status';
  import type { Insight } from '@shippie/agent';
  import SpatialBG from '$lib/components/ui/SpatialBG.svelte';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import { offlineStatuses } from '$lib/stores/cached-slugs';

  interface Props {
    insights: readonly Insight[];
    dockGroups: RailGroups;
    discoverApps?: readonly RailApp[];
    updateCards: readonly UpdateCard[];
    onOpenInsight: (insight: Insight) => void;
    onDismissInsight: (insight: Insight) => void;
    onOpenApp: (slug: string) => void;
    onSaveApp?: (slug: string) => void;
    onInfoApp?: (slug: string) => void;
    onCloseApp?: (slug: string) => void;
    onRemoveSavedApp?: (slug: string) => void;
    onForgetRecent?: (slug: string) => void;
    onStayOnCurrent: (appId: string) => void;
    onAcceptUpdate: (appId: string) => void;
    onAcceptAllUpdates: (appIds: readonly string[]) => void;
  }

  let {
    insights,
    dockGroups,
    discoverApps = [],
    updateCards,
    onOpenInsight,
    onDismissInsight,
    onOpenApp,
    onSaveApp,
    onInfoApp,
    onCloseApp,
    onRemoveSavedApp,
    onForgetRecent,
    onStayOnCurrent,
    onAcceptUpdate,
    onAcceptAllUpdates,
  }: Props = $props();

  let updateSheetOpen = $state(false);
  const counts = $derived(updateCounts(updateCards));
  const updateSubtitle = $derived(updateCards.length === 1 ? '1 app' : `${updateCards.length} apps`);
  const updateCountSummary = $derived.by(() => {
    const parts: string[] = [];
    if (counts.attention > 0) parts.push(counts.attention === 1 ? '1 needs review' : `${counts.attention} need review`);
    if (counts.review > 0) parts.push(counts.review === 1 ? '1 ready' : `${counts.review} ready`);
    if (counts.quiet > 0) parts.push(counts.quiet === 1 ? '1 quiet' : `${counts.quiet} quiet`);
    return parts.join(' · ');
  });
  const attentionUpdates = $derived(updateCards.filter((card) => updateSeverity(card) === 'attention'));
  const reviewUpdates = $derived(updateCards.filter((card) => updateSeverity(card) === 'review'));
  const quietUpdates = $derived(updateCards.filter((card) => updateSeverity(card) === 'quiet'));

  const shownSlugs = $derived.by(() => new Set([
    ...dockGroups.open.map((app) => app.slug),
    ...dockGroups.saved.map((app) => app.slug),
    ...dockGroups.recent.map((app) => app.slug),
  ]));
  const discoveryRows = $derived.by(() =>
    discoverApps.filter((app) => !shownSlugs.has(app.slug)).slice(0, 12),
  );
  const hasPersonalRows = $derived(
    dockGroups.open.length > 0 || dockGroups.saved.length > 0 || dockGroups.recent.length > 0,
  );

  function openUpdates() { updateSheetOpen = true; }
  function closeUpdates() { updateSheetOpen = false; }

  function installUpdate(card: UpdateCard) {
    onAcceptUpdate(card.app.id);
    if (updateCards.length <= 1) closeUpdates();
  }

  function installAllUpdates() {
    onAcceptAllUpdates(updateCards.map((card) => card.app.id));
    closeUpdates();
  }

  function keepCurrent(card: UpdateCard) {
    onStayOnCurrent(card.app.id);
    if (updateCards.length <= 1) closeUpdates();
  }

  function updateCardForApp(app: RailApp): UpdateCard | null {
    return updateCards.find((card) => card.app.slug === app.slug) ?? null;
  }

  function railAppToDisplay(app: RailApp): AppDisplay {
    return {
      slug: app.slug,
      name: app.name,
      blurb: app.description ?? null,
      category: app.category ?? null,
      iconUrl: app.iconUrl ?? null,
      themeColor: app.themeColor ?? app.accent,
      glyph: app.icon,
      firstPartySigned: false,
      badges: [],
    };
  }

  const EMPTY_SLUGS: ReadonlySet<string> = new Set();

  function stateForApp(app: RailApp, sectionId: 'open' | 'recent' | 'saved' | 'discover') {
    const card = updateCardForApp(app);
    return appState({
      slug: app.slug,
      isRunning: sectionId === 'open',
      savedSlugs: sectionId === 'saved' ? new Set([app.slug]) : EMPTY_SLUGS,
      recentSlugs: sectionId === 'recent' ? new Set([app.slug]) : EMPTY_SLUGS,
      download: $offlineStatuses[app.slug]?.state,
      updateSeverity: card ? updateSeverity(card) : null,
      surface: sectionId === 'discover' ? 'apps' : 'dock',
    });
  }

  function captionFor(app: RailApp, fallback: string): string {
    return app.description?.trim() || displayLabel(app.category) || fallback;
  }

  function displayLabel(value: string | null | undefined): string {
    if (!value) return '';
    return value
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }
</script>

{#if insights.length > 0}
  <InsightStrip {insights} onOpen={onOpenInsight} onDismiss={onDismissInsight} />
{/if}

<SpatialBG register="primary">
  <div class="apps-home">
    <PageHeader eyebrow="Shippie" title="Apps" rule={false}>
      {#snippet actions()}
        <Button variant="open" size="sm" href="/apps/browse">Browse</Button>
        {#if updateCards.length > 0}
          <button
            type="button"
            class="update-trigger"
            class:attention={attentionUpdates.length > 0}
            onclick={openUpdates}
          >
            <span>{updateBadgeLabel(updateCards)}</span>
          </button>
        {/if}
      {/snippet}
    </PageHeader>

    {#if updateCards.length > 0}
      <Sheet
        open={updateSheetOpen}
        onClose={closeUpdates}
        title="Updates"
        subtitle={updateSubtitle}
        dismissOnBack={false}
      >
        <div class="updates-sheet">
          <div class="updates-toolbar">
            <div>
              <strong>{counts.total} {counts.total === 1 ? 'app' : 'apps'} pending</strong>
              {#if updateCountSummary}
                <span>{updateCountSummary}</span>
              {/if}
            </div>
            <button type="button" class="update-all" onclick={installAllUpdates}>Update all</button>
          </div>
          {#if attentionUpdates.length > 0}
            {@render UpdateGroup('Needs review', attentionUpdates)}
          {/if}
          {#if reviewUpdates.length > 0}
            {@render UpdateGroup('Ready', reviewUpdates)}
          {/if}
          {#if quietUpdates.length > 0}
            {@render UpdateGroup('Quiet', quietUpdates)}
          {/if}
        </div>
      </Sheet>
    {/if}

    {#if hasPersonalRows}
      {#if dockGroups.open.length > 0}
        {@render AppSection('Running', dockGroups.open, 'open')}
      {/if}
      {#if dockGroups.saved.length > 0}
        {@render AppSection('Saved', dockGroups.saved, 'saved')}
      {/if}
      {#if dockGroups.recent.length > 0}
        {@render AppSection('Recent', dockGroups.recent, 'recent')}
      {/if}
    {:else}
      <div class="empty-band">
        <EmptyState
          title="No saved apps yet."
          body="Open or save an app and it will stay at the top here."
        >
          {#snippet actions()}
            <Button variant="primary" href="/apps/browse">Browse</Button>
            <Button variant="ghost" size="sm" href="/restore">Sign in with a recovery phrase</Button>
          {/snippet}
        </EmptyState>
      </div>
    {/if}

    {#if discoveryRows.length > 0}
      {@render AppSection('Browse apps', discoveryRows, 'discover')}
    {/if}
  </div>
</SpatialBG>

{#snippet AppSection(label: string, apps: readonly RailApp[], sectionId: 'open' | 'recent' | 'saved' | 'discover')}
  <section class="app-section" aria-label={label}>
    <div class="section-head">
      <h2>{label}</h2>
      <span>{apps.length}</span>
    </div>
    <div class="app-list">
      {#each apps as app (app.slug)}
        <AppRow
          app={railAppToDisplay(app)}
          state={stateForApp(app, sectionId)}
          href={`/${encodeURIComponent(app.slug)}`}
          intent="launch"
          caption={captionFor(app, sectionId === 'discover' ? 'Catalog' : displayLabel(sectionId))}
          hideRelationship
          onOpen={() => onOpenApp(app.slug)}
          onSave={sectionId === 'discover' && onSaveApp ? () => onSaveApp!(app.slug) : undefined}
          onInfo={onInfoApp ? () => onInfoApp!(app.slug) : undefined}
          onReview={() => openUpdates()}
          onClose={sectionId === 'open' && onCloseApp ? () => onCloseApp!(app.slug) : undefined}
          onRemove={sectionId === 'saved' && onRemoveSavedApp
            ? () => onRemoveSavedApp!(app.slug)
            : sectionId === 'recent' && onForgetRecent
              ? () => onForgetRecent!(app.slug)
              : undefined}
        />
      {/each}
    </div>
  </section>
{/snippet}

{#snippet UpdateGroup(label: string, cards: readonly UpdateCard[])}
  <section class="update-group" aria-label={label}>
    <div class="update-group-head">
      <h3>{label}</h3>
      <span>{cards.length}</span>
    </div>
    <div class="update-list">
      {#each cards as card (card.app.id)}
        {@const reviewNote = updateReviewNote(card)}
        {@const flaggedChips = updateChips(card).filter((chip) => chip.tone === 'attention')}
        <article class="update-row" class:attention={updateSeverity(card) === 'attention'}>
          <div class="update-copy">
            <div class="update-row-title">
              <strong>{card.app.name}</strong>
              <small>{updateSummary(card)}</small>
            </div>
            {#if flaggedChips.length > 0}
              <div class="update-chips" aria-label="Changes that need review for {card.app.name}">
                {#each flaggedChips as chip (chip.label)}
                  <Chip kind="expiring">{chip.label}</Chip>
                {/each}
              </div>
            {/if}
            {#if reviewNote}
              <p class="update-note">{reviewNote}</p>
            {/if}
          </div>
          <div class="update-row-actions">
            <button type="button" onclick={() => keepCurrent(card)}>Later</button>
            <button type="button" class="primary" onclick={() => installUpdate(card)}>Update</button>
          </div>
        </article>
      {/each}
    </div>
  </section>
{/snippet}

<style>
  .apps-home {
    width: 100%;
    max-width: 1180px;
    margin: 0 auto;
    display: grid;
    gap: clamp(1.25rem, 2.4vw, 2rem);
    padding: clamp(1.25rem, 2.6vw, 2rem) clamp(1.25rem, 4vw, 3rem);
    min-width: 0;
    overflow-x: clip;
  }

  .update-trigger {
    flex: none;
    min-height: 34px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 0.75rem;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-pill, 999px);
    background: var(--matte-fill);
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .update-trigger.attention {
    color: var(--lumen-sunset);
    border-color: rgba(232, 96, 60, 0.36);
    background: rgba(232, 96, 60, 0.12);
  }

  .empty-band {
    padding-block: clamp(1rem, 3vw, 2rem);
  }

  .app-section {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
  }

  .section-head {
    min-width: 0;
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 0.35rem;
    border-bottom: 1px solid var(--lumen-rule);
  }

  .section-head h2 {
    margin: 0;
    font-family: var(--lumen-ui);
    font-size: var(--text-body);
    font-weight: 800;
    color: var(--lumen-cream);
  }

  .section-head span {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
  }

  .app-list {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .app-list :global(.app-row) {
    border-bottom: 1px solid var(--lumen-rule);
    border-radius: var(--sg-r-btn);
  }

  .updates-sheet {
    display: grid;
    gap: 1rem;
  }

  .updates-toolbar,
  .update-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .updates-toolbar strong,
  .update-group-head h3 {
    display: block;
    margin: 0;
    color: var(--lumen-cream);
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
  }

  .updates-toolbar span,
  .update-group-head span {
    color: var(--lumen-faint);
    font-size: var(--text-caption);
  }

  .update-all,
  .update-row-actions button {
    min-height: 34px;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: var(--lumen-tan);
    font: inherit;
    font-size: var(--text-caption);
    cursor: pointer;
  }

  .update-all,
  .update-row-actions button.primary {
    background: var(--lumen-sunset);
    border-color: var(--lumen-sunset);
    color: var(--lumen-canvas);
    font-weight: 800;
    padding-inline: 0.85rem;
  }

  .update-list {
    display: grid;
    gap: 0.55rem;
  }

  .update-row {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.85rem 0;
    border-bottom: 1px solid var(--lumen-rule);
  }

  .update-copy {
    min-width: 0;
    display: grid;
    gap: 0.35rem;
  }

  .update-row-title {
    display: grid;
    gap: 0.1rem;
  }

  .update-row-title strong {
    color: var(--lumen-cream);
    font-size: var(--text-small);
  }

  .update-row-title small,
  .update-note {
    color: var(--lumen-tan);
    font-size: var(--text-caption);
    line-height: 1.45;
  }

  .update-note {
    margin: 0;
  }

  .update-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .update-row-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  @media (max-width: 640px) {
    .apps-home {
      padding-inline: 1rem;
      padding-bottom: calc(var(--mobile-dock-clearance) + 1rem);
    }

    .update-row {
      display: grid;
    }

    .update-row-actions {
      justify-content: flex-start;
    }
  }
</style>
