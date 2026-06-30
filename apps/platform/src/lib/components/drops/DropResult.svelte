<!--
  DropResult — the "here's your link" reveal shown after an item is shipped.
  Extracted from routes/ship/+page.svelte (Phase 1). Pure presentation +
  copy/open actions; the page owns the create flow and passes the live URL.
-->
<script lang="ts">
  import Countdown from './Countdown.svelte';
  import { toQrSvg } from '$lib/drops/qr';
  import { humanizeTtl, splitDropKey } from '$lib/drops/humanize-ttl';

  let {
    url,
    deployMs = null,
    expiresAt = null,
    title = null,
    collect = null,
    oncopy,
    ondelete,
  }: {
    url: string;
    deployMs?: number | null;
    /** ISO expiry — drives the live countdown. */
    expiresAt?: string | null;
    /** Shipped item title — used as the native-share title. */
    title?: string | null;
    /**
     * When the Drop also collects responses, the links to surface. `addLink` is
     * where contributors respond (feedback) / the shared invite link (board);
     * `readLink` is the creator's secret read-link (feedback) / the same invite
     * link (board).
     */
    collect?: { mode: 'feedback' | 'board'; addLink: string; readLink: string } | null;
    /** Fired when the copy button is pressed (the page owns clipboard + status). */
    oncopy?: (url: string) => void;
    /** Fired on a confirmed delete (the page owns the request + state removal). */
    ondelete?: () => void;
  } = $props();

  // Two-step inline confirm for delete: first tap arms "Delete? · yes / no".
  let confirmingDelete = $state(false);

  // QR of the FULL link, including the `#key=` fragment — scanning it on a phone
  // opens (and decrypts) the Drop. Synchronous + SSR-safe, so render inline.
  const qrSvg = $derived(toQrSvg(url, { size: 168 }));

  // The payoff: the `#key=…` fragment is the visible proof of zero-knowledge —
  // rendered in the accent colour. Split so the prefix stays plain.
  const urlParts = $derived(splitDropKey(url));
  // "gone in {duration}" — derived from the Drop's own expiry.
  const ttlPhrase = $derived(humanizeTtl(expiresAt));

  // Native share, feature-detected. Falls back to the copy path when the
  // browser has no share sheet (most desktops).
  const canNativeShare = $derived(
    typeof navigator !== 'undefined' && typeof navigator.share === 'function',
  );
  let shareNote = $state('');
  let collectCopyNote = $state('');
  let copyNote = $state('');
  let copyNoteTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyMainLink() {
    if (copyNoteTimer) clearTimeout(copyNoteTimer);
    try {
      await navigator.clipboard.writeText(url);
      copyNote = 'Link copied';
      copyNoteTimer = setTimeout(() => (copyNote = ''), 2000);
    } catch {
      copyNote = 'Copy failed';
    }
    // Let the page do any bookkeeping it owns (e.g. local history).
    oncopy?.(url);
  }

  async function copyCollect(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      collectCopyNote = `${label} copied`;
    } catch {
      collectCopyNote = 'Copy failed';
    }
  }

  async function nativeShare() {
    shareNote = '';
    try {
      await navigator.share({ title: title ?? 'Shippie shipment', url });
    } catch (err) {
      // AbortError = the user dismissed the sheet; stay quiet. Otherwise copy.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      oncopy?.(url);
      shareNote = 'Share unavailable — link copied instead.';
    }
  }
</script>

<div class="live-reveal">
  <p class="live-head">
    ✓ Your private link is live{deployMs != null ? ` · took ${(deployMs / 1000).toFixed(1)}s` : ''}
  </p>
  <a class="live-url" href={url} target="_blank" rel="noreferrer"
    >{urlParts.prefix}{#if urlParts.key}<span class="key">{urlParts.key}</span>{/if}</a
  >
  <div class="share-grid">
    <div class="qr" aria-label="Scan to open this shipped item">
      {@html qrSvg}
    </div>
    <div class="share-side">
      <div class="live-actions">
        {#if canNativeShare}
          <button type="button" class="primary" onclick={nativeShare}>Share…</button>
        {/if}
        <button type="button" class="ghost" onclick={copyMainLink}>Copy link</button>
        <a class="ghost" href={url} target="_blank" rel="noreferrer">Open it</a>
        {#if ondelete}
          {#if confirmingDelete}
            <span class="confirm">
              <span class="confirm-q">Delete?</span>
              <button type="button" class="ghost" onclick={() => { ondelete?.(); confirmingDelete = false; }}>yes</button>
              <button type="button" class="ghost" onclick={() => (confirmingDelete = false)}>no</button>
            </span>
          {:else}
            <button type="button" class="ghost" onclick={() => (confirmingDelete = true)}>Delete</button>
          {/if}
        {/if}
      </div>
      {#if copyNote}
        <p class="share-note" role="status">{copyNote}</p>
      {/if}
      {#if shareNote}
        <p class="share-note" role="status">{shareNote}</p>
      {/if}
      <p class="qr-hint">Scan the code to open it on a phone — the key travels in the link.</p>
      {#if expiresAt}
        <Countdown {expiresAt} />
      {/if}
    </div>
  </div>
  <ul class="proof">
    <li>The key lives in this link, not on our servers. We never see what's inside.</li>
    <li>Gone in {ttlPhrase}. Nothing left behind.</li>
    <li>Opens in any browser. No account, no app.</li>
  </ul>

  {#if collect && collect.mode === 'board'}
    <div class="collect-block">
      <p class="collect-head">Shared board — everyone with the invite link reads and adds</p>
      <a class="live-url" href={collect.addLink} target="_blank" rel="noreferrer">{collect.addLink}</a>
      <div class="live-actions">
        <button type="button" class="ghost" onclick={() => copyCollect(collect!.addLink, 'Invite link')}>Copy invite link</button>
        <a class="ghost" href={collect.addLink} target="_blank" rel="noreferrer">Open the board</a>
      </div>
      <p class="collect-warn">
        The invite link IS the key. Save it now — anyone you send it to can read and post, and
        if you lose it the board can't be recovered.
      </p>
      {#if collectCopyNote}<p class="share-note" role="status">{collectCopyNote}</p>{/if}
    </div>
  {:else if collect}
    <div class="collect-block">
      <p class="collect-head">Responses on — share this to collect sealed replies</p>
      <a class="live-url" href={collect.addLink} target="_blank" rel="noreferrer">{collect.addLink}</a>
      <div class="live-actions">
        <button type="button" class="ghost" onclick={() => copyCollect(collect!.addLink, 'Add link')}>Copy add link</button>
        <a class="ghost" href={collect.addLink} target="_blank" rel="noreferrer">Open it</a>
      </div>
      <p class="collect-warn">
        Save your private read-link — it's the only way to read responses, and Shippie can't
        recover it. Don't share it: anyone with it reads every reply.
      </p>
      <button type="button" class="primary" onclick={() => copyCollect(collect!.readLink, 'Private read-link')}>
        Copy your private read-link
      </button>
      {#if collectCopyNote}<p class="share-note" role="status">{collectCopyNote}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .live-reveal {
    display: grid;
    gap: 0.6rem;
    padding: 0.95rem;
    border: 1px solid var(--border-light);
    background: var(--surface);
  }
  .live-head {
    margin: 0;
    color: var(--sage-highlight);
    font-size: var(--text-small);
    line-height: 1.4;
  }
  .live-url {
    min-width: 0;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
    text-decoration: none;
  }
  .live-url:hover {
    color: var(--sunset);
  }
  .live-url .key {
    color: var(--sunset);
  }
  .live-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: center;
  }
  .share-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.95rem;
    align-items: flex-start;
  }
  .qr {
    flex: none;
    display: block;
    line-height: 0;
    padding: 0.5rem;
    border: 1px solid var(--border-light);
    background: var(--surface);
  }
  .qr :global(svg) {
    display: block;
    width: 168px;
    height: 168px;
  }
  .share-side {
    display: grid;
    gap: 0.55rem;
    align-content: start;
    min-width: 180px;
    flex: 1 1 180px;
  }
  .primary {
    min-height: 44px;
    border: 1px solid var(--sunset);
    border-radius: var(--r-row, 11px);
    background: var(--sunset);
    color: var(--bg-pure);
    padding: 0 1rem;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .primary:hover {
    background: var(--sunset);
    filter: brightness(1.05);
  }
  .qr-hint,
  .share-note {
    margin: 0;
    color: var(--text-light);
    font-size: var(--text-caption);
    line-height: 1.45;
  }
  .ghost {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: transparent;
    color: var(--text-secondary);
    padding: 0 0.9rem;
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .ghost:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .confirm {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
  }
  .confirm-q {
    color: var(--text-light);
    font-size: var(--text-small);
    white-space: nowrap;
  }
  .proof {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.3rem;
    color: var(--text-light);
    font-size: var(--text-caption);
    line-height: 1.5;
  }
  .collect-block {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.4rem;
    padding: 0.85rem;
    border: 1px solid var(--border-light);
    background: var(--surface-raised, var(--surface));
  }
  .collect-head {
    margin: 0;
    color: var(--sage-highlight);
    font-size: var(--text-small);
    line-height: 1.4;
  }
  .collect-warn {
    margin: 0;
    color: var(--text-light);
    font-size: var(--text-caption);
    line-height: 1.45;
  }
</style>
