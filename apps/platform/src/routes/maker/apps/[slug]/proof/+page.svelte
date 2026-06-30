<script lang="ts">
  import type { PageProps } from './$types';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  let { data }: PageProps = $props();
</script>

<div class="proof-page">
  <PageHeader
    eyebrow="Maker"
    crumb={data.app.slug}
    title="Runtime evidence"
  >
    {#snippet actions()}
      <Button href={`/maker/apps/${data.app.slug}`} variant="ghost" size="sm">← Back to home</Button>
    {/snippet}
  </PageHeader>

  <p class="lede">
    Capability Proof Badges aren't marketing claims. Each one is awarded
    only after the wrapper has observed the matching event from at least
    {data.badges[0]?.threshold ?? 3} distinct devices in real use.
  </p>

  <Section eyebrow="Capability badges">
    {#snippet children()}
      <div class="badges-grid">
        {#each data.badges as b (b.badge)}
          <article class="badge-card" class:earned={b.earned}>
            <header class="badge-head">
              <h2 class="badge-name">{b.badge}</h2>
              {#if b.earned}
                <Chip kind="live">earned</Chip>
              {:else}
                <Chip kind="neutral">pending</Chip>
              {/if}
            </header>
            <p class="badge-desc">{b.description}</p>

            <ul class="event-progress">
              {#each b.events as ev (ev.eventType)}
                <li class="ev-row">
                  <span class="ev-name"><code class="ev-code">{ev.eventType}</code></span>
                  <div class="bar-track" aria-label={`${ev.distinctDevices} of ${b.threshold} devices`}>
                    <div class="bar" class:bar-earned={b.earned} style:width="{Math.round(ev.pct * 100)}%"></div>
                  </div>
                  <span class="ev-count">
                    {ev.distinctDevices}<span class="ev-of">/{b.threshold}</span>
                  </span>
                </li>
              {/each}
            </ul>

            <footer class="badge-meta">
              <span>{b.windowDays}-day window</span>
              {#if b.earned && b.awardedAt}
                <span>· awarded {new Date(b.awardedAt).toLocaleDateString()}</span>
              {/if}
            </footer>
          </article>
        {/each}
      </div>
    {/snippet}
  </Section>
</div>

<style>
  .proof-page {
    display: grid;
    gap: var(--space-lg);
    max-width: 1040px;
  }

  .lede {
    color: var(--lumen-tan);
    max-width: 680px;
    margin: 0;
    font-size: var(--text-body);
    line-height: 1.55;
  }

  .badges-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: var(--space-lg);
  }

  .badge-card {
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    padding: var(--space-lg);
  }

  .badge-card.earned {
    border-color: rgba(168, 196, 145, 0.4);
    background: rgba(168, 196, 145, 0.04);
  }

  .badge-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    margin-bottom: var(--space-sm);
  }

  .badge-name {
    font-family: var(--lumen-mono);
    font-size: var(--text-body);
    margin: 0;
    letter-spacing: 0;
    color: var(--lumen-cream);
  }

  .badge-desc {
    color: var(--lumen-tan);
    font-size: var(--text-body);
    line-height: 1.55;
    margin: 0 0 var(--space-sm);
  }

  .event-progress {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .ev-row {
    display: grid;
    grid-template-columns: 1fr 80px 50px;
    align-items: center;
    gap: var(--space-sm);
    font-size: var(--text-small);
  }

  .ev-code {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-cream);
  }

  .bar-track {
    height: 6px;
    background: rgba(236, 227, 210, 0.08);
    border-radius: var(--lumen-r-pill);
    overflow: hidden;
  }

  .bar {
    height: 100%;
    background: var(--lumen-sunset);
    border-radius: var(--lumen-r-pill);
    transition: width 0.6s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .bar.bar-earned {
    background: var(--lumen-sage);
  }

  .ev-count {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    text-align: right;
    color: var(--lumen-tan);
  }

  .ev-of {
    color: var(--lumen-faint);
  }

  .badge-meta {
    margin-top: var(--space-sm);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-faint);
    display: flex;
    gap: 0.4rem;
  }
</style>
