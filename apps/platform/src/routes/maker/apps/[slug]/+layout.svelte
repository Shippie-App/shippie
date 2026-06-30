<script lang="ts" module>
  import type { ComponentProps } from 'svelte';
  import type ChipComponent from '$lib/components/ui/Chip.svelte';

  type ChipKind = ComponentProps<typeof ChipComponent>['kind'];

  function statusChip(status: string | null): { label: string; kind: ChipKind } {
    switch (status) {
      case 'success':
        return { label: 'Live', kind: 'live' };
      case 'building':
        return { label: 'Building', kind: 'expiring' };
      case 'failed':
        return { label: 'Failed', kind: 'danger' };
      case 'needs_secrets':
        return { label: 'Needs secrets', kind: 'expiring' };
      default:
        return { label: 'Draft', kind: 'neutral' };
    }
  }
</script>

<script lang="ts">
  import { page } from '$app/stores';
  import type { LayoutData } from './$types';
  import MakerShareSheet from '$components/maker/MakerShareSheet.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';
  import { isAppLive, publicUrlFor, shareStateFor } from '$lib/maker/share';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  const live = $derived(isAppLive(data.app));
  const share = $derived(shareStateFor(data.app));
  const status = $derived(statusChip(data.app.latestDeployStatus));
  const appRoot = $derived(`/maker/apps/${data.app.slug}`);
  const pathname = $derived($page.url.pathname);
  const homeActive = $derived(
    pathname === appRoot ||
      pathname.startsWith(`${appRoot}/analytics`) ||
      pathname.startsWith(`${appRoot}/proof`) ||
      pathname.startsWith(`${appRoot}/deploys`),
  );
  const feedbackActive = $derived(pathname.startsWith(`${appRoot}/feedback`));
  const accessActive = $derived(pathname.startsWith(`${appRoot}/access`) || pathname.startsWith(`${appRoot}/profile`));
  const settingsActive = $derived(
    pathname.startsWith(`${appRoot}/settings`) ||
      pathname.startsWith(`${appRoot}/enhancements`) ||
      pathname.startsWith(`${appRoot}/localize`),
  );
  let shareOpen = $state(false);
</script>

<header class="header">
  <div class="title-row">
    <div class="title">
      <span class="swatch" style:background={data.app.themeColor}></span>
      <div class="title-text">
        <h1>{data.app.name}</h1>
        <Chip kind={status.kind}>{status.label}</Chip>
      </div>
    </div>
    <div class="title-actions">
      {#if live}
        <Button variant="open" size="sm" href={publicUrlFor(data.app.slug)} target="_blank" rel="noreferrer">
          Open
        </Button>
      {/if}
      {#if share.kind === 'public'}
        <Button variant="secondary" size="sm" onclick={() => (shareOpen = true)}>Share</Button>
      {:else if share.kind === 'invite'}
        <Button variant="secondary" size="sm" href={share.href}>Share</Button>
      {:else}
        <Button variant="secondary" size="sm" disabled aria-label={share.reason}>{share.reason}</Button>
      {/if}
    </div>
  </div>
  <p class="lede">{data.app.tagline ?? data.app.slug + '.shippie.app'}</p>
  <nav class="tabs" aria-label="App sections">
    <a href={appRoot} class:active={homeActive}>Home</a>
    <a href={`${appRoot}/feedback`} class:active={feedbackActive}>Feedback</a>
    <a href={`${appRoot}/access`} class:active={accessActive}>Share &amp; Access</a>
    <a href={`${appRoot}/settings`} class:active={settingsActive}>Settings</a>
  </nav>
</header>

{#if share.kind === 'public'}
  <MakerShareSheet
    open={shareOpen}
    url={share.url}
    title={`Share ${data.app.name}`}
    onClose={() => (shareOpen = false)}
  />
{/if}

{@render children()}

<style>
  .header { margin-bottom: 1rem; }
  .title-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 1rem;
    align-items: center;
  }
  .title { min-width: 0; display: flex; align-items: center; gap: 0.75rem; }
  .swatch { width: 30px; height: 30px; flex-shrink: 0; border-radius: var(--r-row, 11px); }
  .title-text { min-width: 0; display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
  h1 { font-family: var(--font-heading); font-size: var(--text-display); line-height: 1; margin: 0; letter-spacing: 0; }
  .lede { color: var(--text-secondary); margin: 0.25rem 0 0 0; }
  .title-actions { display: inline-flex; gap: 0.5rem; }
  .tabs {
    display: flex;
    gap: 0.35rem;
    border-bottom: 1px solid var(--line);
    margin-top: 1rem;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
  .tabs::-webkit-scrollbar { height: 0; }
  .tabs a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    padding: 0 0.55rem;
    color: var(--text-light);
    text-decoration: none;
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    font-size: var(--text-small);
    font-weight: 500;
    transition: color 160ms var(--lumen-ease), border-color 160ms var(--lumen-ease);
  }
  .tabs a.active { color: var(--sunset); border-bottom-color: var(--sunset); }
  .tabs a:hover { color: var(--text); }
  @media (max-width: 640px) {
    .title { align-items: flex-start; gap: 0.6rem; }
    .title-row { grid-template-columns: 1fr; gap: 0.65rem; }
    .title-actions { width: 100%; }
    .title-actions :global(.btn) { flex: 1; }
    .swatch { width: 20px; height: 20px; margin-top: 0.15rem; }
    h1 { font-size: var(--text-title); line-height: 1.08; }
    .tabs {
      gap: 0.35rem;
      margin: 1rem -1rem 0;
      padding: 0 1rem;
      border-bottom: 0;
      scrollbar-width: none;
    }
    .tabs a {
      min-height: var(--touch-min, 44px);
      flex: 0 0 auto;
      padding: 0 0.8rem;
      border: 1px solid var(--line);
      border-radius: var(--sg-r-btn);
      margin-bottom: 0;
      white-space: nowrap;
    }
    .tabs a.active {
      background: var(--sunset);
      border-color: var(--sunset);
      color: var(--lumen-sunset-ink);
    }
  }
</style>
