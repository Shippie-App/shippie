<script lang="ts">
  import {
    publicKindLabel,
    type AppKind,
    type PublicKindStatus,
  } from '$lib/types/app-kind';

  interface Props {
    /** The platform's detected kind. Public truth — never `declaredKind`. */
    kind: AppKind | null | undefined;
    status: PublicKindStatus | null | undefined;
    compact?: boolean;
  }

  let { kind, status, compact = false }: Props = $props();

  const resolvedKind = $derived<AppKind>(kind ?? 'cloud');
  const resolvedStatus = $derived<PublicKindStatus>(status ?? 'estimated');
  const label = $derived(publicKindLabel(resolvedKind, resolvedStatus));
  const showBadge = $derived(kind !== null && kind !== undefined);

  const tooltip = $derived.by(() => {
    if (resolvedStatus === 'confirmed') {
      return `${label} — verified by runtime proof from real devices.`;
    }
    if (resolvedStatus === 'disputed') {
      return `${label} — the maker has filed a dispute; review pending.`;
    }
    if (resolvedKind === 'local') {
      return 'Works offline. Your data stays on this device.';
    }
    if (resolvedKind === 'connected') {
      return 'Your data stays on this device. Connects for live information.';
    }
    return 'Needs internet. Data is stored by the app maker or third-party services.';
  });
</script>

{#if showBadge}
  <span
    class="kind-badge kind-{resolvedKind} status-{resolvedStatus} {compact ? 'compact' : ''}"
    title={tooltip}
  >
    <span class="dot" aria-hidden="true"></span>
    {label}
  </span>
{/if}

<style>
  .kind-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    border: 1px solid var(--lumen-rule);
    color: var(--lumen-faint);
    border-radius: var(--lumen-r-md);
  }
  .kind-badge.compact {
    padding: 2px 8px;
    font-size: var(--text-caption);
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }
  /* Local — sage. Same colour token used elsewhere for "verified runtime proof". */
  .kind-local {
    color: var(--lumen-sage);
    border-color: rgba(122, 154, 110, 0.5);
  }
  /* Connected — sunset orange. It reads better than marigold at compact sizes. */
  .kind-connected {
    color: var(--lumen-sunset);
    border-color: rgba(232, 96, 60, 0.55);
  }
  /* Cloud — neutral. We don't penalise; we describe. */
  .kind-cloud {
    color: var(--lumen-faint);
    border-color: var(--lumen-rule);
  }
  /* Confirmed status fills the badge — same visual weight as proven
   * capability badges so they read as a single "earned" tier. */
  .kind-badge.status-confirmed {
    color: var(--lumen-canvas);
  }
  .kind-local.status-confirmed {
    background: var(--lumen-sage);
    border-color: var(--lumen-sage);
  }
  .kind-connected.status-confirmed {
    background: var(--lumen-sunset);
    border-color: var(--lumen-sunset);
    color: var(--lumen-canvas);
  }
  .kind-cloud.status-confirmed {
    background: var(--lumen-faint);
    border-color: var(--lumen-faint);
  }
  .status-disputed {
    opacity: 0.7;
    font-style: italic;
  }
</style>
