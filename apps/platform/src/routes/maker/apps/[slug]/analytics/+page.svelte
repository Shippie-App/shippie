<script lang="ts">
  import type { PageData } from './$types';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import StatTile from '$lib/components/ui/StatTile.svelte';
  import Sparkline from '$lib/components/ui/Sparkline.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';

  let { data }: { data: PageData } = $props();

  const statusCopy = {
    receiving: 'Receiving aggregate events',
    waiting: 'Waiting for first event',
    unavailable: 'Analytics unavailable',
  } as const;

  const maxDaily = $derived(Math.max(1, ...data.analytics.daily.map((row) => row.events)));
  const maxDevice = $derived(Math.max(1, ...data.analytics.deviceSplit.map((row) => row.count)));

  // Sparkline values for the daily summary StatTile
  const dailyValues = $derived(data.analytics.daily.map((row) => row.events));

  function n(value: number | null | undefined): string {
    return Number(value ?? 0).toLocaleString();
  }

  function pct(value: number, max: number): number {
    return Math.max(4, Math.round((Number(value || 0) / max) * 100));
  }

  function formatDateTime(value: string | null | undefined): string {
    if (!value) return 'None yet';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }
</script>

<svelte:head><title>Analytics · {data.app.name}</title></svelte:head>

<div class="analytics-page">
  <PageHeader eyebrow="Maker" crumb={data.app.name} title="Analytics">
    {#snippet actions()}
      <Button href={`/maker/apps/${data.app.slug}`} variant="ghost" size="sm">← Back to home</Button>
    {/snippet}
  </PageHeader>

  <Disclosure summary="Privacy boundary — what gets recorded">
    {#snippet children()}
      <p class="privacy-intro">
        <strong>Anonymous aggregate usage only.</strong>
        Makers see counts by day, event type, and coarse device class. Session tokens are counted
        server-side and never shown.
      </p>
      <ul class="privacy-list">
        <li><strong>Recorded:</strong> event names, install/open counts, anonymous session counts, and coarse mobile/tablet/desktop split.</li>
        <li><strong>Never shown:</strong> session IDs, device hashes, user IDs, IP addresses, URLs, referrers, or event payload timelines.</li>
        <li><strong>Never collected here:</strong> form contents, files, photos, voice memos, notes, or anything typed inside the app.</li>
        <li>Failed SDK batches stay on the user's device and retry without opening another data path.</li>
      </ul>
    {/snippet}
  </Disclosure>

  <Section eyebrow="Analytics health">
    {#snippet children()}
      <h2 class="health-status">{statusCopy[data.analytics.health]}</h2>
      <p class="health-lede">
        Last {data.analytics.rangeDays} days for <strong>{data.app.name}</strong>. These numbers are
        useful for product decisions without becoming a user trail.
      </p>
    {/snippet}
  </Section>

  <Section eyebrow="Aggregate metrics">
    {#snippet children()}
      <div class="stats-grid" aria-label="Aggregate analytics metrics">
        <StatTile
          label="Total events"
          value={n(data.analytics.summary.totalEvents)}
          accent="sage"
          values={dailyValues}
        />
        <StatTile
          label="Opens"
          value={n(data.analytics.summary.openEvents)}
          accent="sunset"
        />
        <StatTile
          label="Installs"
          value={n(data.analytics.summary.installAccepts)}
          accent="marigold"
        />
        <StatTile
          label="Anon sessions"
          value={n(data.analytics.summary.anonymousSessions)}
          accent="cream"
        />
        <StatTile
          label="Active days"
          value={n(data.analytics.summary.activeDays)}
          accent="sage"
        />
        <StatTile
          label="Last received"
          value={formatDateTime(data.analytics.summary.latestAt)}
          accent="cream"
        />
      </div>
    {/snippet}
  </Section>

  <div class="two-col">
    <Section eyebrow="Daily shape">
      {#snippet children()}
        <p class="panel-note">Aggregate event volume; no per-session sequence.</p>
        {#if data.analytics.daily.length > 0}
          <div class="spark-panel" aria-label="30-day daily sparkline">
            <Sparkline values={dailyValues} color="var(--lumen-sage)" width={280} height={60} />
          </div>
          <div class="bars-list" role="list">
            {#each data.analytics.daily as row (row.day)}
              <div class="bar-row" role="listitem">
                <time class="bar-time">{row.day}</time>
                <div class="bar-track" aria-label={`${row.events} events`}>
                  <span class="bar-fill" style:width="{pct(row.events, maxDaily)}%"></span>
                </div>
                <strong class="bar-val">{n(row.events)}</strong>
              </div>
            {/each}
          </div>
        {:else}
          <EmptyState title="No aggregate events" body="No events in this window." />
        {/if}
      {/snippet}
    </Section>

    <Section eyebrow="Device split">
      {#snippet children()}
        <p class="panel-note">Coarse class from app opens: mobile, tablet, desktop.</p>
        {#if data.analytics.deviceSplit.length > 0}
          <div class="device-list" role="list">
            {#each data.analytics.deviceSplit as row (row.deviceClass)}
              <div class="device-row" role="listitem">
                <span class="device-label">{row.deviceClass}</span>
                <div class="bar-track" aria-label={`${row.count} ${row.deviceClass} opens`}>
                  <span class="bar-fill" style:width="{pct(row.count, maxDevice)}%"></span>
                </div>
                <strong class="bar-val">{n(row.count)}</strong>
              </div>
            {/each}
          </div>
        {:else}
          <EmptyState title="No device data yet" body="No open events with device class yet." />
        {/if}
      {/snippet}
    </Section>
  </div>

  <Section eyebrow="Event mix">
    {#snippet children()}
      <p class="panel-note">Most common accepted event names, grouped across the window.</p>
      {#if data.analytics.eventMix.length > 0}
        <ul class="event-list">
          {#each data.analytics.eventMix as row (row.eventName)}
            <li class="event-item">
              <code class="event-name">{row.eventName}</code>
              <strong class="event-count">{n(row.count)}</strong>
            </li>
          {/each}
        </ul>
      {:else}
        <EmptyState title="No event names yet" />
      {/if}
    {/snippet}
  </Section>
</div>

<style>
  .analytics-page {
    display: grid;
    gap: var(--space-lg);
    max-width: 1040px;
  }

  /* Health status */
  .health-status {
    font-family: var(--lumen-serif);
    font-size: var(--text-heading);
    font-weight: 300;
    margin: 0 0 var(--space-sm);
    color: var(--lumen-cream);
  }

  .health-lede {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.55;
  }

  .health-lede strong {
    color: var(--lumen-cream);
  }

  /* Privacy */
  .privacy-intro {
    margin: 0 0 var(--space-sm);
    font-size: var(--text-small);
    line-height: 1.55;
    color: var(--lumen-tan);
  }

  .privacy-intro strong {
    color: var(--lumen-cream);
  }

  .privacy-list {
    padding-left: var(--space-md);
    display: grid;
    gap: var(--space-xs);
    font-size: var(--text-small);
    line-height: 1.55;
    color: var(--lumen-tan);
    margin: 0;
  }

  /* Stats grid */
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-sm);
  }

  /* Two-col layout */
  .two-col {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-md);
  }

  .panel-note {
    margin: 0 0 var(--space-sm);
    color: var(--lumen-faint);
    font-size: var(--text-small);
  }

  /* Sparkline panel */
  .spark-panel {
    margin-bottom: var(--space-sm);
  }

  /* Bars */
  .bars-list,
  .device-list {
    display: grid;
    gap: 0.7rem;
  }

  .bar-row,
  .device-row {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr) 56px;
    gap: var(--space-sm);
    align-items: center;
  }

  .device-row {
    grid-template-columns: 86px minmax(0, 1fr) 56px;
  }

  .bar-time {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    letter-spacing: 0.06em;
  }

  .device-label {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .bar-track {
    height: 9px;
    border: 1px solid var(--lumen-rule);
    min-width: 0;
    border-radius: var(--lumen-r-sm);
    overflow: hidden;
  }

  .bar-fill {
    display: block;
    height: 100%;
    background: var(--lumen-sunset);
  }

  .bar-val {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
    text-align: right;
  }

  /* Event list */
  .event-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-xs);
  }

  .event-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-md);
    align-items: center;
    border-top: 1px solid var(--lumen-rule);
    padding: var(--space-sm) 0;
  }

  .event-name {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-cream);
    overflow-wrap: anywhere;
  }

  .event-count {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
  }

  @media (max-width: 1024px) {
    .stats-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .two-col {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 640px) {
    .stats-grid {
      grid-template-columns: 1fr;
    }

    .bar-row,
    .device-row {
      grid-template-columns: 1fr;
    }
  }
</style>
