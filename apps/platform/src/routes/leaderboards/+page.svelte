<script lang="ts">
  import type { PageProps } from './$types';
  import IconOrMonogram from '$lib/components/marketplace/IconOrMonogram.svelte';
  import type { LeaderboardEntry } from '$server/db/queries/leaderboards';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>Leaderboards — Shippie</title>
  <meta name="description" content="What's moving across the marketplace — this week's trending apps, brand-new launches, and the highest-rated apps on Shippie." />
</svelte:head>

<div class="leaderboards wrap">
  <header class="leaderboards-head">
    <p class="kicker">Shippie</p>
    <h1>Leaderboards</h1>
    <p>
      A quick read on what people are opening, shipping, rating, and remixing across Shippie.
    </p>
  </header>

  {@render shelf('Trending this week', 'Most opens, last 7 days', data.trending, 'no apps with opens in the last 7 days yet')}
  {@render shelf('New this week', 'Launched in the last two weeks', data.rising, 'no new launches in the last two weeks')}
  {@render shelf('Remixable', 'Source + license published', data.remixable, 'no remixable apps yet')}
  {@render shelf('Popular with makers', 'Feedback, active users, opens, and favorites', data.makerPopular, 'no maker signals yet')}
  {@render shelf('Top-rated', '3+ ratings, highest average', data.rated, 'no apps with 3+ ratings yet')}
</div>

{#snippet shelf(title: string, subtitle: string, entries: LeaderboardEntry[], emptyLabel: string)}
  <section class="leaderboard-shelf">
    <header class="shelf-head">
      <h2>{title}</h2>
      <p>{subtitle}</p>
    </header>
    {#if entries.length === 0}
      <p class="empty">{emptyLabel}</p>
    {:else}
      <ol class="leader-list">
        {#each entries as e, index (e.slug)}
          <li>
            <a class="leader-row" href={`/apps/${e.slug}`}>
              <span class="rank">{index + 1}</span>
              <IconOrMonogram
                name={e.name ?? e.slug}
                slug={e.slug}
                iconUrl={e.icon}
                themeColor={e.themeColor}
                size={48}
              />
              <div class="row-copy">
                <h3>{e.name ?? e.slug}</h3>
                {#if e.taglineOrDesc}
                  <p>{e.taglineOrDesc}</p>
                {/if}
              </div>
              <span class="open-label">Open</span>
            </a>
          </li>
        {/each}
      </ol>
    {/if}
  </section>
{/snippet}

<style>
  .leaderboards {
    padding: clamp(1rem, 3vw, 2rem) 0 var(--space-3xl);
    max-width: 1080px;
    margin: 0 auto;
    display: grid;
    gap: clamp(1.3rem, 3vw, 2.2rem);
  }

  .leaderboards-head {
    display: grid;
    gap: 0.45rem;
    padding-bottom: clamp(1rem, 2.4vw, 1.35rem);
    border-bottom: 1px solid var(--line, var(--lumen-rule));
  }

  .kicker {
    color: var(--lumen-sunset, var(--sunset));
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: var(--text-caption);
    font-weight: 700;
    margin: 0;
  }

  .leaderboards-head h1 {
    margin: 0;
    color: var(--lumen-cream, var(--text));
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: clamp(2.1rem, 7vw, 4rem);
    line-height: 0.98;
    letter-spacing: 0;
  }

  .leaderboards-head p {
    color: var(--lumen-tan, var(--text-secondary));
    max-width: 44rem;
    line-height: 1.5;
    margin: 0;
  }

  .leaderboard-shelf {
    display: grid;
    gap: 0.9rem;
  }

  .shelf-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-md);
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--line, var(--lumen-rule));
  }

  .shelf-head h2 {
    color: var(--lumen-cream, var(--text));
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: clamp(1.15rem, 3vw, 1.55rem);
    line-height: 1.1;
    margin: 0;
    letter-spacing: 0;
  }

  .shelf-head p {
    color: var(--lumen-faint, var(--text-light));
    font-size: var(--text-small);
    margin: 0;
    text-align: right;
  }

  .empty {
    color: var(--lumen-faint, var(--text-light));
    font-size: var(--text-small);
    padding: 0.9rem 0;
    border-bottom: 1px solid var(--line, var(--lumen-rule));
    margin: 0;
  }

  .leader-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid color-mix(in srgb, var(--line, var(--lumen-rule)) 70%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--line, var(--lumen-rule)) 70%, transparent);
  }

  .leader-row {
    min-height: 76px;
    display: grid;
    grid-template-columns: 2ch auto minmax(0, 1fr) auto;
    gap: 0.85rem;
    align-items: center;
    padding: 0.7rem 0;
    border-bottom: 1px solid color-mix(in srgb, var(--line, var(--lumen-rule)) 70%, transparent);
    color: var(--lumen-cream, var(--text));
    text-decoration: none;
    transition: color 160ms var(--lumen-ease, ease);
  }

  li:last-child .leader-row {
    border-bottom: 0;
  }

  .leader-row:hover {
    color: var(--lumen-sunset, var(--sunset));
  }

  .rank,
  .open-label {
    color: var(--lumen-faint, var(--text-light));
    font-size: var(--text-small);
    font-variant-numeric: tabular-nums;
  }

  .row-copy {
    min-width: 0;
    display: grid;
    gap: 0.2rem;
  }

  .row-copy h3 {
    font-size: var(--text-body);
    font-weight: 700;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-copy p {
    margin: 0;
    color: var(--lumen-tan, var(--text-secondary));
    font-size: var(--text-small);
    line-height: 1.4;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .open-label {
    min-height: 34px;
    display: inline-flex;
    align-items: center;
    padding-inline: 0.75rem;
    border: 1px solid color-mix(in srgb, var(--line, var(--lumen-rule)) 78%, transparent);
    border-radius: var(--sg-r-btn, 10px);
    background: var(--matte-fill, rgba(255, 255, 255, 0.03));
  }

  @media (max-width: 640px) {
    .leaderboards {
      padding-inline: var(--mobile-page-gutter, 1rem) var(--mobile-page-gutter-right, 1rem);
    }

    .shelf-head {
      display: grid;
      gap: 0.25rem;
    }

    .shelf-head p {
      text-align: left;
    }

    .leader-row {
      grid-template-columns: 2ch auto minmax(0, 1fr);
    }

    .open-label {
      display: none;
    }
  }
</style>
