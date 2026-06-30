<script lang="ts">
  import { onMount } from 'svelte';
  import {
    getLocalApp,
    localProfileAvailable,
    markSaved,
    recordAppOpen,
    setFavorite,
    type LocalAppProfile,
    type LocalAppState,
  } from '$lib/client/local-profile';
  import { cachedSlugs, ensureAppOffline, offlineStatuses } from '$lib/stores/cached-slugs';
  import { hydrateLauncherMemory, saveAppToDock } from '$lib/stores/launcher-memory';

  let {
    slug,
    name,
    appUrl,
    showFavorite = true,
    variant = 'default',
    showStatus = true,
  }: {
    slug: string;
    name: string;
    appUrl: string;
    showFavorite?: boolean;
    variant?: 'default' | 'inline';
    showStatus?: boolean;
  } = $props();

  let profile = $state<LocalAppProfile | null>(null);
  let saving = $state(false);
  let message = $state('');

  onMount(() => {
    hydrateLauncherMemory();
  });

  $effect(() => {
    if (!localProfileAvailable()) return;
    void (async () => {
      profile = await recordAppOpen({ slug, name, url: appUrl });
      const current = await getLocalApp(slug);
      if (current) profile = current;
      refreshOfflineStatus();
    })();
  });

  async function toggleFavorite() {
    if (!profile) return;
    profile = await setFavorite(slug, !profile.favorite);
  }

  async function saveToDevice() {
    if (!profile || saving) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      message = 'Reconnect to save offline';
      return;
    }
    saving = true;
    message = 'Saving';
    try {
      const state = await saveOfflineState();
      if (state === 'offline_ready') {
        saveAppToDock(slug);
        profile = await markSaved(slug, state);
        message = 'Saved offline';
      } else {
        profile = await markSaved(slug, state);
        message = state === 'partial' ? 'Refresh needed' : 'Save failed';
      }
    } catch {
      profile = await markSaved(slug, 'broken_cache');
      message = 'Save failed';
    } finally {
      saving = false;
    }
  }

  function refreshOfflineStatus() {
    if (!profile) return;
    const status = $offlineStatuses[slug];
    const state = $cachedSlugs.has(slug) || status?.state === 'saved' ? 'offline_ready' : null;
    if (state && state !== profile.state) {
      void markSaved(slug, state).then((next) => {
        if (next) profile = next;
      });
    }
  }

  function stateLabel(state: LocalAppState | undefined): string {
    if (state === 'offline_ready') return 'Saved';
    if (state === 'partial') return 'Needs refresh';
    if (state === 'saved') return 'Saved';
    if (state === 'stale') return 'Update available';
    if (state === 'broken_cache') return 'Needs repair';
    return 'Not saved yet';
  }

  function saveButtonLabel(state: LocalAppState | undefined): string {
    if (saving) return 'Saving';
    if (state === 'offline_ready' || state === 'saved') return 'Saved';
    if (state === 'partial') return 'Refresh';
    if (state === 'broken_cache') return 'Repair';
    return 'Save offline';
  }

  async function saveOfflineState(): Promise<LocalAppState> {
    const result = await ensureAppOffline(slug);
    if (result?.state === 'saved') return 'offline_ready';
    if (result?.state === 'partial') return 'partial';
    return 'broken_cache';
  }
</script>

<div class="local-actions" class:inline={variant === 'inline'} aria-label="Save this app">
  {#if profile}
    {#if showFavorite}
      <button type="button" class:active={profile.favorite} onclick={toggleFavorite}>
        {profile.favorite ? 'Saved' : 'Save'}
      </button>
    {/if}
    <button type="button" class="primary" onclick={saveToDevice} disabled={saving || !profile}>
      {saveButtonLabel(profile.state)}
    </button>
    {#if showStatus}
      <span>{message || stateLabel(profile.state)}</span>
    {/if}
  {:else}
    <button type="button" class="primary" disabled>Save</button>
  {/if}
</div>

<style>
  .local-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin-top: 0.75rem;
  }
  .local-actions.inline {
    margin-top: 0;
  }
  button {
    min-height: var(--touch-min, 44px);
    border: 1px solid var(--line);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: var(--text);
    padding: 0.55rem 0.8rem;
    font: inherit;
    font-size: var(--text-small);
    font-weight: 600;
    cursor: pointer;
    transition:
      background 160ms var(--sg-ease-smooth),
      border-color 160ms var(--sg-ease-smooth),
      color 160ms var(--sg-ease-smooth),
      transform 160ms var(--sg-ease-spring);
  }
  button:active:not(:disabled) { transform: scale(0.97); }
  .local-actions.inline button {
    min-height: 44px;
    border-color: var(--line);
    background: var(--matte-fill);
    color: var(--text);
    padding: 0 1.25rem;
    font: inherit;
    font-weight: 600;
    font-size: var(--text-small);
  }
  .local-actions.inline button:hover,
  .local-actions.inline button:focus-visible {
    background: var(--matte-fill-hover);
    border-color: var(--line-hi);
    color: var(--sunset);
  }
  button.primary,
  button.active {
    background: var(--matte-fill-hover);
    color: var(--text);
    border-color: var(--line-hi);
  }
  .local-actions.inline button.primary,
  .local-actions.inline button.active {
    background: var(--matte-fill);
    color: var(--text);
    border-color: var(--line);
  }
  button:disabled {
    opacity: 0.65;
    cursor: progress;
  }
  span {
    font-size: var(--text-small);
    color: var(--text-light);
  }
</style>
