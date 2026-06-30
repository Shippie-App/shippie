<script lang="ts">
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const ogTitle = $derived(data.maker.displayName ?? `@${data.maker.username}`);
  const ogDescription = $derived(
    data.maker.headline ?? data.maker.bio?.split('\n')[0] ?? 'Maker on Shippie'
  );

  function kindLabel(kind: string | null): string {
    if (kind === 'local') return 'Local';
    if (kind === 'connected') return 'Connected';
    if (kind === 'cloud') return 'Cloud';
    return 'Verifying';
  }
</script>

<svelte:head>
  <title>{data.maker.displayName ?? `@${data.maker.username}`} · Shippie</title>
  <meta
    name="description"
    content={data.maker.headline ?? data.maker.bio ?? `Apps by @${data.maker.username} on Shippie`}
  />
  <meta property="og:title" content={ogTitle} />
  <meta property="og:description" content={ogDescription} />
  <meta property="og:site_name" content="Shippie" />
  <meta property="og:image" content="https://shippie.app/og-image.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary" />
</svelte:head>

<main class="maker-page">
  <div class="maker-shell">
    <a class="back-link" href="/apps">Browse apps</a>

    <header class="maker-head">
      <div class="avatar">
        {#if data.maker.avatarUrl}
          <img src={data.maker.avatarUrl} alt="" />
        {:else}
          <span>{(data.maker.displayName ?? data.maker.username ?? 'S').slice(0, 1).toUpperCase()}</span>
        {/if}
      </div>

      <div class="maker-copy">
        <p class="kicker">Maker</p>
        <h1>{data.maker.displayName ?? `@${data.maker.username}`}</h1>
        <div class="maker-meta">
          <span>@{data.maker.username}</span>
          {#if data.maker.verifiedMaker}<span class="verified">Verified maker</span>{/if}
          {#if data.maker.location}<span>{data.maker.location}</span>{/if}
        </div>
        {#if data.maker.headline}<p class="headline">{data.maker.headline}</p>{/if}
        {#if data.maker.bio}<p class="bio">{data.maker.bio}</p>{/if}
      </div>
    </header>

    {#if data.links.length > 0}
      <nav class="maker-links" aria-label="Maker links">
        {#each data.links as link (link.href)}
          <a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>
        {/each}
      </nav>
    {/if}

    <section class="apps-section" aria-labelledby="maker-apps-title">
      <div class="section-row">
        <div>
          <p class="kicker">Apps</p>
          <h2 id="maker-apps-title">{data.apps.length} public {data.apps.length === 1 ? 'app' : 'apps'}</h2>
        </div>
        {#if data.apps.length > 0}
          <p>Published by {data.maker.displayName ?? `@${data.maker.username}`}.</p>
        {/if}
      </div>

      {#if data.apps.length > 0}
        <ul class="app-list" role="list">
          {#each data.apps as app (app.slug)}
            <li>
              <a class="app-row" href={`/apps/${app.slug}`} aria-label={`Open ${app.name}`}>
                <span class="icon" style={`--accent:${app.themeColor ?? '#E8603C'}`}>
                  {#if app.iconUrl}
                    <img src={app.iconUrl} alt="" />
                  {:else}
                    {app.name.slice(0, 2).toUpperCase()}
                  {/if}
                </span>
                <span class="app-copy">
                  <strong>{app.name}</strong>
                  <span>{app.tagline ?? app.description ?? `${app.name} on Shippie`}</span>
                </span>
                <span class="app-stats">
                  {kindLabel(app.currentDetectedKind)} · {app.category}
                  <small>{app.installCount.toLocaleString()} opens · {app.upvoteCount.toLocaleString()} upvotes</small>
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="empty">
          <h3>No public apps yet</h3>
          <p>This maker has not published anything public on Shippie.</p>
        </div>
      {/if}
    </section>
  </div>
</main>

<style>
  .maker-page {
    min-height: 100dvh;
    padding: calc(var(--nav-height, 0px) + var(--safe-top, 0px) + 1rem) 0
      calc(5rem + var(--safe-bottom, 0px));
    background: var(--surface, #0f0d0a);
    color: var(--lumen-cream, #ede4d3);
  }

  .maker-shell {
    width: min(100% - 2rem, 980px);
    margin: 0 auto;
    display: grid;
    gap: clamp(1.25rem, 3vw, 2rem);
  }

  .back-link,
  .maker-links a {
    color: var(--lumen-tan, #cbbba5);
    text-decoration: none;
  }

  .back-link {
    justify-self: start;
    min-height: var(--touch-min, 44px);
    display: inline-flex;
    align-items: center;
    padding-inline: 0.8rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule, #3d352b) 82%, transparent);
    border-radius: var(--sg-r-btn, 10px);
    background: var(--matte-fill, rgba(255, 255, 255, 0.03));
    font-size: var(--text-small, 0.92rem);
  }

  .back-link:hover,
  .maker-links a:hover,
  .app-row:hover {
    border-color: var(--line-hi, color-mix(in srgb, var(--lumen-sunset, #e8603c) 45%, var(--lumen-rule, #3d352b)));
    background: var(--matte-fill-hover, rgba(255, 255, 255, 0.05));
    color: var(--lumen-cream, #ede4d3);
  }

  .maker-head {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: clamp(1rem, 3vw, 1.6rem);
    align-items: start;
    padding-bottom: clamp(1rem, 3vw, 1.5rem);
    border-bottom: 1px solid var(--lumen-rule, #3d352b);
  }

  .avatar,
  .icon {
    display: grid;
    place-items: center;
    overflow: hidden;
    background: var(--accent, var(--lumen-sunset, #e8603c));
    color: var(--lumen-sunset-ink, #0f0d0a);
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-weight: 800;
  }

  .avatar {
    width: clamp(64px, 12vw, 92px);
    height: clamp(64px, 12vw, 92px);
    border-radius: var(--sg-r-btn, 10px);
    font-size: clamp(1.45rem, 4vw, 2.2rem);
  }

  .avatar img,
  .icon img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .maker-copy {
    min-width: 0;
    display: grid;
    gap: 0.6rem;
  }

  .kicker {
    margin: 0;
    color: var(--lumen-sunset, #e8603c);
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: var(--text-caption, 0.76rem);
    font-weight: 700;
  }

  h1,
  h2,
  h3,
  p {
    letter-spacing: 0;
  }

  h1 {
    margin: 0;
    color: var(--lumen-cream, #ede4d3);
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: clamp(2rem, 7vw, 4rem);
    line-height: 0.98;
    overflow-wrap: anywhere;
  }

  .maker-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    color: var(--lumen-tan, #cbbba5);
    font-size: var(--text-small, 0.92rem);
  }

  .maker-meta span {
    min-height: 26px;
    display: inline-flex;
    align-items: center;
    padding-inline: 0.65rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule, #3d352b) 76%, transparent);
    border-radius: var(--sg-r-pill, 999px);
    background: color-mix(in srgb, var(--matte-fill, rgba(255, 255, 255, 0.03)) 80%, transparent);
  }

  .maker-meta .verified {
    color: var(--lumen-marigold, #e8c547);
    border-color: color-mix(in srgb, var(--lumen-marigold, #e8c547) 32%, var(--lumen-rule, #3d352b));
  }

  .headline,
  .bio,
  .section-row p,
  .app-copy span,
  .app-stats,
  .empty p {
    color: var(--lumen-tan, #cbbba5);
  }

  .headline {
    max-width: 48rem;
    margin: 0.3rem 0 0;
    font-size: clamp(1.05rem, 2.6vw, 1.55rem);
    line-height: 1.28;
  }

  .bio {
    max-width: 46rem;
    margin: 0;
    line-height: 1.55;
    white-space: pre-wrap;
  }

  .maker-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }

  .maker-links a {
    min-height: 38px;
    display: inline-flex;
    align-items: center;
    padding-inline: 0.8rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule, #3d352b) 82%, transparent);
    border-radius: var(--sg-r-btn, 10px);
    background: var(--matte-fill, rgba(255, 255, 255, 0.03));
    font-size: var(--text-small, 0.92rem);
  }

  .apps-section {
    display: grid;
    gap: 1rem;
  }

  .section-row {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    align-items: end;
    padding-bottom: 0.9rem;
    border-bottom: 1px solid var(--lumen-rule, #3d352b);
  }

  .section-row h2 {
    margin: 0.15rem 0 0;
    color: var(--lumen-cream, #ede4d3);
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: clamp(1.2rem, 4vw, 1.75rem);
    line-height: 1.1;
  }

  .section-row p {
    max-width: 20rem;
    margin: 0;
    text-align: right;
    font-size: var(--text-small, 0.92rem);
    line-height: 1.4;
  }

  .app-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid color-mix(in srgb, var(--lumen-rule, #3d352b) 70%, transparent);
    border-bottom: 1px solid color-mix(in srgb, var(--lumen-rule, #3d352b) 70%, transparent);
  }

  .app-row {
    min-height: 88px;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) minmax(140px, 210px);
    gap: 0.9rem;
    align-items: center;
    padding: 0.75rem 0;
    border-bottom: 1px solid color-mix(in srgb, var(--lumen-rule, #3d352b) 70%, transparent);
    color: inherit;
    text-decoration: none;
  }

  li:last-child .app-row {
    border-bottom: 0;
  }

  .icon {
    width: 48px;
    height: 48px;
    border-radius: var(--sg-r-btn, 10px);
    font-size: var(--text-small, 0.92rem);
  }

  .app-copy {
    min-width: 0;
    display: grid;
    gap: 0.25rem;
  }

  .app-copy strong {
    color: var(--lumen-cream, #ede4d3);
    font-size: var(--text-body, 1rem);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .app-copy span {
    display: -webkit-box;
    overflow: hidden;
    font-size: var(--text-small, 0.92rem);
    line-height: 1.4;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .app-stats {
    display: grid;
    gap: 0.25rem;
    justify-items: end;
    text-align: right;
    font-size: var(--text-small, 0.92rem);
  }

  .app-stats small {
    color: var(--lumen-faint, #8d806f);
    font-size: var(--text-caption, 0.76rem);
  }

  .empty {
    display: grid;
    gap: 0.35rem;
    padding: 1rem 0;
  }

  .empty h3,
  .empty p {
    margin: 0;
  }

  @media (max-width: 700px) {
    .maker-page {
      padding-top: calc(var(--safe-top, 0px) + 0.85rem);
    }

    .maker-shell {
      width: auto;
      padding-inline: var(--mobile-page-gutter, 1rem) var(--mobile-page-gutter-right, 1rem);
    }

    .maker-head,
    .app-row,
    .section-row {
      grid-template-columns: 1fr;
    }

    .maker-head {
      gap: 0.9rem;
    }

    .section-row {
      display: grid;
      align-items: start;
    }

    .section-row p,
    .app-stats {
      justify-items: start;
      text-align: left;
    }

    .app-row {
      grid-template-columns: auto minmax(0, 1fr);
    }

    .app-stats {
      grid-column: 2;
    }
  }
</style>
