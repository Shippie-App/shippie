<script lang="ts">
  import type { PageData } from './$types';
  import { publicUrlFor } from '$lib/maker/share';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import StatTile from '$lib/components/ui/StatTile.svelte';
  import Sparkline from '$lib/components/ui/Sparkline.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  let { data }: { data: PageData } = $props();

  const publicUrl = $derived(publicUrlFor(data.app.slug));
  const maxOpens = $derived(Math.max(1, ...data.health.opensByDay.map((day) => day.opens)));
  const hasSource = $derived(Boolean(data.health.lineage?.sourceRepo || data.app.githubRepo));
  const sourceAndRemixReady = $derived(
    Boolean(data.health.lineage?.remixAllowed && data.health.lineage?.license && hasSource),
  );
  const checklist = $derived([
    {
      label: 'App is live',
      done: Boolean(data.app.activeDeployId || data.app.latestDeployStatus === 'success'),
      href: publicUrl,
      action: 'Open',
    },
    {
      label: 'Feedback is wired',
      done: data.health.metrics.feedbackOpen > 0,
      href: data.health.metrics.feedbackOpen > 0
        ? `/maker/apps/${data.app.slug}/feedback`
        : `/maker/apps/${data.app.slug}/settings#sdk`,
      action: data.health.metrics.feedbackOpen > 0 ? 'Inbox' : 'Add widget',
    },
    {
      label: 'Analytics has received an event',
      done: data.health.metrics.events > 0,
      href: data.health.metrics.events > 0
        ? `/maker/apps/${data.app.slug}/analytics`
        : `/maker/apps/${data.app.slug}/settings#sdk`,
      action: data.health.metrics.events > 0 ? 'View details' : 'Add SDK',
    },
    {
      label: 'Source and remix terms are published',
      done: sourceAndRemixReady,
      href: `/maker/apps/${data.app.slug}/access#listing`,
      action: sourceAndRemixReady ? 'Review' : 'Add source',
    },
    {
      label: 'GitHub is connected',
      done: Boolean(data.app.githubVerified || data.app.githubInstallationId),
      href: data.app.githubVerified ? `/maker/apps/${data.app.slug}/access#listing` : '/ship?type=app#github',
      action: data.app.githubVerified ? 'Connected' : 'Connect',
    },
  ]);
  const incomplete = $derived(checklist.filter((item) => !item.done));

  function compactNumber(value: number): string {
    return new Intl.NumberFormat('en', { notation: 'compact' }).format(value);
  }

  function formatDateTime(value: string | null | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  const sparkValues = $derived(data.health.opensByDay.map((d) => d.opens));
</script>

<svelte:head><title>Home · {data.app.name}</title></svelte:head>

<div class="health-home">
  <PageHeader eyebrow="Maker" crumb={data.app.name} title="App home">
    {#snippet actions()}
      <Button href={`/ship?type=app&update=${encodeURIComponent(data.app.slug)}`} variant="primary" size="sm">Ship new version</Button>
      <Button href={publicUrl} target="_blank" rel="noopener" variant="secondary" size="sm">Open</Button>
      <Button href={`/maker/apps/${data.app.slug}/access`} variant="secondary" size="sm">Share &amp; access</Button>
    {/snippet}
  </PageHeader>

  <Section eyebrow="Health metrics">
    {#snippet children()}
      <div class="stat-grid">
        <StatTile label="Opens" value={compactNumber(data.health.metrics.opens)} accent="sunset" values={sparkValues} />
        <StatTile label="Favorites" value={compactNumber(data.health.metrics.favorites)} accent="sage" />
        <StatTile label="Feedback" value={compactNumber(data.health.metrics.feedbackOpen)} accent="marigold" />
        <StatTile label="Events" value={compactNumber(data.health.metrics.events)} accent="cream" />
      </div>
      <div class="spark-row" aria-label="30-day opens sparkline">
        <Sparkline values={sparkValues} color="var(--lumen-sunset)" width={320} height={38} />
        <span class="spark-label">30 days · raw open events</span>
      </div>
    {/snippet}
  </Section>

  <Section eyebrow="What people say">
    {#snippet action()}
      <a class="section-link" href={`/maker/apps/${data.app.slug}/feedback`}>{data.health.metrics.feedbackOpen} open →</a>
    {/snippet}
    {#snippet children()}
      {#if data.health.topFeedback.length > 0}
        <ol class="feedback-list">
          {#each data.health.topFeedback as item (item.id)}
            <li class="feedback-item">
              <span class="feedback-votes">{item.voteCount}</span>
              <strong class="feedback-label">{item.label}</strong>
              <time class="feedback-time" datetime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
            </li>
          {/each}
        </ol>
      {:else}
        <EmptyState
          title="No feedback yet"
          body="Add the feedback widget and the first open items will appear here."
          actionLabel="Add widget"
          actionHref={`/maker/apps/${data.app.slug}/settings#sdk`}
        />
      {/if}
    {/snippet}
  </Section>

  <Section eyebrow="Usage">
    {#snippet action()}
      <a class="section-link" href={`/maker/apps/${data.app.slug}/analytics`}>View details →</a>
    {/snippet}
    {#snippet children()}
      {#if data.health.metrics.events > 0}
        <dl class="usage-dl">
          <div class="usage-item">
            <dt>Total events</dt>
            <dd>{data.health.metrics.events.toLocaleString()}</dd>
          </div>
          <div class="usage-item">
            <dt>Last event</dt>
            <dd>
              {data.health.latestEvent?.eventName ?? 'event'}
              {#if data.health.latestEvent?.createdAt}
                <span class="usage-time">{formatDateTime(data.health.latestEvent.createdAt)}</span>
              {/if}
            </dd>
          </div>
        </dl>
      {:else}
        <EmptyState
          title="No events yet"
          body="Open your live app once after adding the SDK."
          actionLabel="Add SDK"
          actionHref={`/maker/apps/${data.app.slug}/settings#sdk`}
        />
      {/if}
    {/snippet}
  </Section>

  {#if data.health.proof.show}
    <Section eyebrow="Proof">
      {#snippet action()}
        <a class="section-link" href={`/maker/apps/${data.app.slug}/proof`} aria-label="Open proof details">
          <span class="proof-glyphs">{data.health.proof.glyphs}</span>
          {data.health.proof.earned} of {data.health.proof.total} →
        </a>
      {/snippet}
      {#snippet children()}
        <p class="proof-body">Capability evidence earned from real device events.</p>
      {/snippet}
    </Section>
  {/if}

  {#if incomplete.length > 0}
    <Section eyebrow="To fix">
      {#snippet children()}
        <ol class="fix-list">
          {#each incomplete as item (item.label)}
            <li class="fix-item">
              <strong class="fix-label">{item.label}</strong>
              <a class="section-link" href={item.href}>{item.action} →</a>
            </li>
          {/each}
        </ol>
      {/snippet}
    </Section>
  {/if}
</div>

<style>
  .health-home {
    display: grid;
    gap: var(--space-lg);
    max-width: 1040px;
  }

  .stat-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-sm);
  }

  .spark-row {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    margin-top: var(--space-sm);
  }

  .spark-label {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  .section-link {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    color: var(--lumen-sunset);
    text-decoration: none;
    font-weight: 600;
  }

  .section-link:hover {
    text-decoration: underline;
  }

  /* Feedback list */
  .feedback-list {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .feedback-item {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) auto;
    gap: var(--space-sm);
    align-items: center;
    min-height: 48px;
    border-bottom: 1px solid var(--lumen-rule);
    font-size: var(--text-small);
  }

  .feedback-votes {
    font-family: var(--lumen-mono);
    color: var(--lumen-sunset);
    font-size: var(--text-caption);
  }

  .feedback-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .feedback-time {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    letter-spacing: 0.06em;
  }

  /* Usage DL */
  .usage-dl {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-sm);
    margin: 0;
  }

  .usage-item {
    border-top: 1px solid var(--lumen-rule);
    padding-top: var(--space-sm);
  }

  .usage-item dt {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  .usage-item dd {
    margin: 0.25rem 0 0;
    font-size: var(--text-body);
    font-weight: 700;
    color: var(--lumen-cream);
  }

  .usage-time {
    display: block;
    color: var(--lumen-tan);
    font-size: var(--text-caption);
    font-weight: 500;
    margin-top: 0.2rem;
  }

  /* Proof */
  .proof-glyphs {
    font-family: var(--lumen-mono);
    color: var(--lumen-sunset);
    letter-spacing: 0.08em;
  }

  .proof-body {
    margin: 0;
    font-size: var(--text-small);
    color: var(--lumen-tan);
  }

  /* Fix list */
  .fix-list {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .fix-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-sm);
    align-items: center;
    min-height: 48px;
    border-bottom: 1px solid var(--lumen-rule);
    font-size: var(--text-small);
  }

  .fix-label {
    color: var(--lumen-cream);
  }

  @media (max-width: 640px) {
    .stat-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .feedback-item {
      grid-template-columns: 34px minmax(0, 1fr);
    }

    .feedback-time {
      grid-column: 2;
      margin-top: -0.3rem;
    }

    .usage-dl {
      grid-template-columns: 1fr;
    }
  }
</style>
