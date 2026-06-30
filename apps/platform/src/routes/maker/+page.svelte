<script lang="ts">
  import { invalidate, invalidateAll } from '$app/navigation';
  import { toast } from '$lib/stores/toast';
  import IdentityModal from '$lib/components/maker/IdentityModal.svelte';
  import { publicUrlFor } from '$lib/maker/share';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import StatTile from '$lib/components/ui/StatTile.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  const apps = $derived(data.recentApps);
  const demo = $derived(data.demoDiagnostics);
  const privateCount = $derived(data.counts.private);
  const liveCount = $derived(data.counts.live);

  let kebabOpen = $state<string | null>(null);
  let identityTarget = $state<typeof apps[0] | null>(null);

  function toggleKebab(e: MouseEvent, slug: string) {
    e.stopPropagation();
    kebabOpen = kebabOpen === slug ? null : slug;
  }

  function openIdentity(app: typeof apps[0]) {
    identityTarget = app;
    kebabOpen = null;
  }

  function closeKebab() {
    kebabOpen = null;
  }

  async function changeVisibility(slug: string, next: string) {
    const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/visibility`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visibility_scope: next }),
    });
    if (!res.ok) {
      toast.push({ kind: 'error', message: 'Visibility change failed.' });
      return;
    }
    const j = (await res.json()) as { metadata_synced?: boolean };
    if (j.metadata_synced === false) {
      toast.push({ kind: 'warning', message: `Set to ${next}. May take 30 s to propagate.` });
    } else {
      toast.push({ kind: 'success', message: `Set to ${next}.` });
    }
    // Only catalog/visibility state changed — refresh just the loads
    // tagged `app:apps` rather than every load on the page.
    await invalidate('app:apps');
  }

  async function shareApp(slug: string) {
    const url = publicUrlFor(slug);
    const nav = navigator as Navigator & {
      share?: (data: { url: string }) => Promise<void>;
      clipboard?: Clipboard;
    };
    if (typeof nav.share === 'function') {
      await nav.share({ url }).catch(() => {});
    } else {
      await nav.clipboard?.writeText(url).catch(() => {});
      toast.push({ kind: 'success', message: 'Link copied.' });
    }
    kebabOpen = null;
  }

  function deployStatus(s: string | null | undefined): 'live' | 'neutral' | 'shareable' | 'expiring' {
    if (s === 'success') return 'live';
    if (s === 'building') return 'expiring';
    if (s === 'failed') return 'shareable';
    return 'neutral';
  }
</script>

<svelte:head>
  <title>Maker · Shippie</title>
</svelte:head>

<svelte:window onclick={closeKebab} />

<PageHeader
  eyebrow="Maker"
  title="Maker"
>
  {#snippet actions()}
    <a href="/ship?type=app" class="new-link">Ship an app</a>
  {/snippet}
</PageHeader>

<p class="lede">Apps, deploys, feedback.</p>

<!-- Stats row -->
<div class="stats-grid">
  <StatTile label="Apps" value={String(data.counts.total)} accent="cream" />
  <StatTile label="Live" value={String(liveCount)} accent="sage" />
  <StatTile label="Private" value={String(privateCount)} accent="marigold" />
</div>

{#if data.counts.total > 0}
  <Section eyebrow="Recent">
    {#snippet action()}
      <a href="/maker/apps" class="view-all-link" aria-label="View all apps">View all →</a>
    {/snippet}
    {#snippet children()}
      <div class="artifact-list">
        {#each apps.slice(0, 8) as app (app.id)}
          <div class="artifact-wrap">
            <ArtifactRow
              name={app.name}
              kind={deployStatus(app.latestDeployStatus)}
              meta="shippie.app/{app.slug}"
              href={`/maker/apps/${app.slug}`}
            >
              {#snippet actions()}
                <select
                  class="vis-select"
                  value={app.visibilityScope}
                  onchange={(e) => changeVisibility(app.slug, (e.target as HTMLSelectElement).value)}
                  aria-label={`Visibility for ${app.name}`}
                  onclick={(e) => e.stopPropagation()}
                >
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="private">Private</option>
                </select>
                <div class="kebab-wrap">
                  <button type="button" class="kebab" onclick={(e) => toggleKebab(e, app.slug)} aria-label={`Actions for ${app.name}`}>⋮</button>
                  {#if kebabOpen === app.slug}
                    <div class="kebab-menu" role="menu">
                      <a href={`/${app.slug}`} target="_blank" rel="noopener" role="menuitem">Open</a>
                      <a href={`/ship?type=app&update=${encodeURIComponent(app.slug)}`} role="menuitem">Ship new version</a>
                      <button type="button" onclick={() => shareApp(app.slug)} role="menuitem">Share</button>
                      <button type="button" onclick={() => openIdentity(app)} role="menuitem">Edit identity</button>
                      <a href={`/maker/apps/${app.slug}`} role="menuitem">Manage</a>
                    </div>
                  {/if}
                </div>
              {/snippet}
            </ArtifactRow>
          </div>
        {/each}
      </div>
    {/snippet}
  </Section>
{:else}
  <EmptyState
    title="Ship or claim your first app."
    body="Maker only shows apps attached to this account."
  >
    {#snippet actions()}
      <Button href="/ship?type=app" variant="primary">Ship an app</Button>
      {#if data.user.isAdmin}
        <Button href="/admin" variant="secondary">Admin</Button>
      {/if}
    {/snippet}
    {#snippet children()}
      {#if data.user.isAdmin}
        <Disclosure summary="Account diagnostics">
          {#snippet children()}
            <div class="diagnostic-grid">
              <div class="diag-cell">
                <span class="diag-label">Email</span>
                <strong class="diag-val">{data.authStatus.email}</strong>
              </div>
              <div class="diag-cell">
                <span class="diag-label">User id</span>
                <strong class="diag-val">{data.authStatus.userId}</strong>
              </div>
              <div class="diag-cell">
                <span class="diag-label">Environment</span>
                <strong class="diag-val">{data.authStatus.environment}</strong>
              </div>
            </div>
            {#if demo.rows.length === 0}
              <p class="diag-note">No seeded demo app rows were found in this database.</p>
            {:else}
              <p class="diag-note">
                Demo rows: {demo.rows.map((row) => row.slug).join(', ')}.
                {demo.ownedSlugs.length === 0 ? 'None are owned by this account.' : `Owned here: ${demo.ownedSlugs.join(', ')}.`}
              </p>
            {/if}
          {/snippet}
        </Disclosure>
      {/if}
    {/snippet}
  </EmptyState>
{/if}

<form method="POST" action="/auth/logout" class="logout">
  <Button type="submit" variant="ghost">Sign out</Button>
</form>

{#if identityTarget}
  <IdentityModal
    slug={identityTarget.slug}
    name={identityTarget.name}
    themeColor={identityTarget.themeColor}
    isRemix={Boolean(identityTarget.parentAppId)}
    onClose={() => identityTarget = null}
    onSaved={async (newSlug, newName) => {
      identityTarget = null;
      await invalidateAll();
      void newSlug; void newName;
    }}
  />
{/if}

<style>
  .lede {
    margin: 0.5rem 0 1.25rem;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .stats-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin-bottom: 1.5rem;
  }

  .view-all-link {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-sunset);
    text-decoration: none;
  }

  .new-link {
    display: inline-flex;
    align-items: center;
    padding: 0.5rem 1rem;
    background: var(--lumen-sunset);
    color: var(--lumen-bg, #100C09);
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
    font-weight: 600;
    border-radius: var(--lumen-r-btn);
    text-decoration: none;
    white-space: nowrap;
  }

  .artifact-list {
    display: grid;
    gap: 0.15rem;
  }

  .artifact-wrap {
    border-bottom: 1px solid var(--lumen-rule);
  }

  .artifact-wrap:last-child {
    border-bottom: none;
  }

  .vis-select {
    padding: 0.25rem 0.5rem;
    background: rgba(237, 228, 211, 0.04);
    border: 1px solid var(--lumen-rule);
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    border-radius: var(--lumen-r-sm);
    cursor: pointer;
  }

  .kebab-wrap {
    position: relative;
  }

  .kebab {
    background: none;
    border: none;
    color: var(--lumen-tan);
    font-size: 1.1rem;
    cursor: pointer;
    padding: 0.25rem 0.5rem;
    min-height: var(--touch-min, 44px);
    display: inline-flex;
    align-items: center;
  }

  .kebab-menu {
    position: absolute;
    right: 0;
    top: 100%;
    z-index: 50;
    background: rgba(20, 17, 13, 0.96);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    display: flex;
    flex-direction: column;
    min-width: 148px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
	    backdrop-filter: blur(var(--glass-blur, 4px));
  }

  .kebab-menu a,
  .kebab-menu button {
    padding: 0.6rem 1rem;
    text-decoration: none;
    color: var(--lumen-cream);
    font-size: var(--text-small);
    background: none;
    border: none;
    border-bottom: 1px solid var(--lumen-rule);
    text-align: left;
    cursor: pointer;
    font-family: inherit;
    display: block;
    width: 100%;
  }

  .kebab-menu a:last-child,
  .kebab-menu button:last-child {
    border-bottom: 0;
  }

  .kebab-menu a:hover,
  .kebab-menu button:hover {
    color: var(--lumen-sunset);
  }

  .diagnostic-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin-bottom: 0.75rem;
  }

  .diag-cell {
    display: grid;
    gap: 0.3rem;
    padding: 0.6rem;
    background: rgba(237, 228, 211, 0.03);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-sm);
  }

  .diag-label {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  .diag-val {
    font-size: var(--text-small);
    color: var(--lumen-cream);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .diag-note {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .logout {
    margin-top: 2rem;
  }

  @media (max-width: 640px) {
    .stats-grid {
      grid-template-columns: 1fr;
    }

    .diagnostic-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
