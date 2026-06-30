<script lang="ts">
  import Countdown from './Countdown.svelte';
  import { recentSlice, type RecentDropRow } from './recent-drops';

  type Drop = RecentDropRow & { title?: string | null; url?: string; expiresAt?: string };

  let {
    drops,
    oncopy,
    ondelete,
  }: {
    drops: readonly Drop[];
    oncopy: (drop: Drop) => void;
    /** Delete a Drop. When omitted, the per-row Delete control is hidden. */
    ondelete?: (drop: Drop) => void;
  } = $props();

  const recent = $derived(recentSlice(drops));

  // Two-step inline confirm: the first tap arms "Delete? · yes / no" for one row.
  let confirmingId = $state<string | null>(null);
  // Per-row "Link copied" confirmation, cleared after ~2s or on the next action.
  let copiedId = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyRow(drop: Drop) {
    if (copyTimer) clearTimeout(copyTimer);
    try {
      await navigator.clipboard.writeText(drop.url ?? '');
      copiedId = drop.id;
      copyTimer = setTimeout(() => (copiedId = null), 2000);
    } catch {
      copiedId = null;
    }
    // Let the page do any bookkeeping it owns.
    oncopy(drop);
  }

  function titleFor(drop: Drop): string {
    if (drop.title) return drop.title;
    try {
      return new URL(drop.url ?? '').pathname.split('/').filter(Boolean).at(-1)?.replace(/\.[^.]+$/, '') || 'Shipped item';
    } catch {
      return 'Shipped item';
    }
  }
</script>

<section class="recent" aria-labelledby="recent-title">
  <div class="recent-head">
    <p class="eyebrow" id="recent-title">Recent</p>
    <a class="your-drops" href="/you">Your shipped items ›</a>
  </div>

  {#if recent.length}
    <div class="recent-list" role="list">
      {#each recent as drop (drop.id)}
        <div class="recent-row" role="listitem">
          <span class="name">{titleFor(drop)}</span>
          {#if drop.expiresAt}
            <Countdown expiresAt={drop.expiresAt} />
          {/if}
          <a class="open" href={drop.url ?? '#'} target="_blank" rel="noopener">Open</a>
          <button type="button" onclick={() => copyRow(drop)}>Copy link</button>
          {#if copiedId === drop.id}
            <span class="copy-note" role="status">Link copied</span>
          {/if}
          {#if ondelete}
            {#if confirmingId === drop.id}
              <span class="confirm">
                <span class="confirm-q">Delete?</span>
                <button type="button" class="confirm-yes" onclick={() => { ondelete?.(drop); confirmingId = null; }}>yes</button>
                <button type="button" onclick={() => (confirmingId = null)}>no</button>
              </span>
            {:else}
              <button type="button" onclick={() => (confirmingId = drop.id)}>Delete</button>
            {/if}
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .recent {
    min-width: 0;
  }
  .recent-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--border-light);
  }
  .eyebrow {
    margin: 0;
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0;
    text-transform: uppercase;
  }
  .your-drops {
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0;
    text-decoration: none;
  }
  .your-drops:hover {
    color: var(--sunset);
  }
  .recent-list {
    display: grid;
    border-top: 1px solid var(--border-light);
  }
  .recent-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 44px;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border-light);
  }
  .name {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--text-body);
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
  .recent-row button,
  .recent-row .open {
    flex: none;
    min-height: 44px;
    padding: 0 0.7rem;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: var(--surface);
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-small);
    white-space: nowrap;
    cursor: pointer;
  }
  .recent-row .open {
    display: inline-flex;
    align-items: center;
    border-color: var(--sunset);
    color: var(--sunset);
    text-decoration: none;
  }
  .recent-row button:hover,
  .recent-row .open:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .recent-row button:focus-visible,
  .recent-row .open:focus-visible {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }
  .confirm {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
  .confirm-q {
    color: var(--text-light);
    font-size: var(--text-small);
    white-space: nowrap;
  }
  .copy-note {
    flex: none;
    color: var(--sage-highlight);
    font-size: var(--text-small);
    white-space: nowrap;
  }
  .confirm-yes:hover {
    color: var(--sunset);
  }
</style>
