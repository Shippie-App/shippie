<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import type { PageData } from './$types';
  import Countdown from '$lib/components/drops/Countdown.svelte';
  import {
    fetchAndDecryptPins,
    readBoardKeyMaterialFromHash,
    sealBoardPin,
    serializePinsForDownload,
    type BoardPin,
  } from '$lib/drops/board-pins';
  import { decodeKeyParam } from '$lib/drops/collect-create';
  import { loadDropKey } from '$lib/drops/local-keys';

  let { data }: { data: PageData } = $props();

  // The invite link carries the read token + group private key in the #fragment.
  // Neither is ever sent to the server; they decrypt the wall locally.
  let readToken = $state<string | null>(null);
  let privateKeyJwk = $state<JsonWebKey | null>(null);
  let keyMissing = $state(false);

  let pins = $state<BoardPin[]>([]);
  let loading = $state(true);
  let loadError = $state('');

  let text = $state('');
  let posting = $state(false);
  let postError = $state('');

  // UI-convenience gate ONLY — not an access control. We show the moderation
  // controls (remove pin / close board / export) when THIS browser holds the
  // board private key locally, so we don't clutter every contributor's screen
  // with buttons they typically won't use. The actual authorization happens
  // server-side on the read token carried in the invite link (see
  // /api/collections/[id]/[submissionId] DELETE + the close endpoint): anyone
  // with the read token can moderate regardless of what this UI renders.
  let isOwner = $state(false);
  let closing = $state(false);
  let closed = $state(false);
  let modError = $state('');

  let timer: ReturnType<typeof setInterval> | null = null;

  const canPost = $derived(text.trim().length > 0 && !posting && Boolean(privateKeyJwk));

  async function refresh() {
    if (!privateKeyJwk) return;
    try {
      pins = await fetchAndDecryptPins({
        collectionId: data.collectionId,
        privateKeyJwk,
        readToken,
      });
      loadError = '';
    } catch (err) {
      loadError = err instanceof Error ? err.message : 'Could not load the board.';
    } finally {
      loading = false;
    }
  }

  async function post(event: SubmitEvent) {
    event.preventDefault();
    if (!canPost || !privateKeyJwk) return;
    posting = true;
    postError = '';
    try {
      // Seal the pin to the board's single group key IN THE BROWSER — only the
      // ciphertext blob ever leaves this page. Shippie can't read it.
      const blob = await sealBoardPin({
        groupPublicKeyB64: data.publicKeyB64,
        collectionId: data.collectionId,
        text: text.trim(),
      });
      const res = await fetch('./pin', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ blob }),
      });
      if (!res.ok) {
        let message = "That didn't go through — please try again.";
        if (res.status === 410) message = 'This board is no longer accepting pins.';
        else if (res.status === 429) message = "You're posting too fast — please wait a moment.";
        else if (res.status === 413) message = 'That pin is too long.';
        throw new Error(message);
      }
      text = '';
      await refresh();
    } catch (err) {
      postError = err instanceof Error ? err.message : 'Something went wrong.';
    } finally {
      posting = false;
    }
  }

  async function removePin(submissionId: string) {
    if (!readToken) return;
    modError = '';
    try {
      const res = await fetch(
        `/api/collections/${encodeURIComponent(data.collectionId)}/${encodeURIComponent(submissionId)}`,
        { method: 'DELETE', headers: { 'x-collection-read-token': readToken } },
      );
      if (!res.ok) throw new Error(`Couldn't remove that pin (error ${res.status}).`);
      await refresh();
    } catch (err) {
      modError = err instanceof Error ? err.message : 'Could not remove the pin.';
    }
  }

  async function closeBoard() {
    if (!readToken || closing) return;
    if (!confirm('Close this board? No new pins can be added. Existing pins stay readable.')) return;
    closing = true;
    modError = '';
    try {
      const res = await fetch(`/api/collections/${encodeURIComponent(data.collectionId)}`, {
        method: 'DELETE',
        headers: { 'x-collection-read-token': readToken },
      });
      if (!res.ok) throw new Error(`Couldn't close the board (error ${res.status}).`);
      closed = true;
    } catch (err) {
      modError = err instanceof Error ? err.message : 'Could not close the board.';
    } finally {
      closing = false;
    }
  }

  function exportArchive() {
    const json = serializePinsForDownload(data.dropId, pins);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `board-${data.dropId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  onMount(() => {
    const material = readBoardKeyMaterialFromHash(location.hash);
    readToken = material.rt;
    if (material.k) {
      try {
        privateKeyJwk = decodeKeyParam(material.k);
      } catch {
        privateKeyJwk = null;
      }
    }
    if (!privateKeyJwk) {
      keyMissing = true;
      loading = false;
      return;
    }
    // Owner = this browser created the board (holds the local private key).
    void loadDropKey(data.dropId).then((k) => (isOwner = k != null));
    void refresh();
    // Poll no faster than every 45s — the wall is collaborative but low-churn.
    timer = setInterval(() => void refresh(), 45_000);
  });

  onDestroy(() => {
    if (timer) clearInterval(timer);
  });
</script>

<svelte:head>
  <title>{data.prompt} · Shippie board</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="board">
  <header class="board-head">
    <p class="eyebrow">Sealed board</p>
    <h1>{data.prompt}</h1>
    <Countdown expiresAt={data.expiresAt} />
  </header>

  {#if keyMissing}
    <p class="notice" role="alert">
      Ask for the full invite link. It ends in <code>#…</code>.
    </p>
  {:else}
    <form class="pin-form" onsubmit={post}>
      <label>
        <span class="visually-hidden">Add to the board</span>
        <textarea
          bind:value={text}
          placeholder="Add a pin…"
          rows="3"
          aria-label="Add to the board"
          maxlength="40000"
        ></textarea>
      </label>
      <div class="actions">
        <button class="primary" type="submit" disabled={!canPost}>
          {posting ? 'Posting' : 'Add pin'}
        </button>
        <span class="foot">Sealed in this browser.</span>
      </div>
      {#if postError}<p class="error" role="alert">{postError}</p>{/if}
    </form>

    {#if isOwner}
      <div class="owner-tools">
        <span class="owner-tag">Your board</span>
        <button type="button" class="ghost" onclick={exportArchive} disabled={pins.length === 0}>Export archive</button>
        <button type="button" class="ghost danger" onclick={closeBoard} disabled={closing || closed}>
          {closed ? 'Board closed' : closing ? 'Closing…' : 'Close board'}
        </button>
      </div>
      {#if modError}<p class="error" role="alert">{modError}</p>{/if}
    {/if}

    {#if loadError}<p class="error" role="alert">{loadError}</p>{/if}

    {#if loading}
      <p class="muted">Loading the board…</p>
    {:else if pins.length === 0}
      <p class="muted">No pins yet — be the first.</p>
    {:else}
      <ul class="wall">
        {#each pins as pin (pin.id)}
          <li class="pin">
            <p class="pin-text">{pin.text}</p>
            <div class="pin-foot">
              <time class="pin-when">{new Date(pin.createdAt).toLocaleString()}</time>
              {#if isOwner}
                <button type="button" class="pin-remove" onclick={() => removePin(pin.id)}>Remove</button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</main>

<style>
  .board {
    min-height: 100dvh;
    margin: 0 auto;
    width: min(640px, 100%);
    display: grid;
    gap: 1rem;
    padding: 1.5rem;
    background: var(--bg, #0f0e0c);
  }
  .board-head { display: grid; gap: 0.4rem; }
  .eyebrow { margin: 0; font-size: var(--text-caption); letter-spacing: 0.04em; text-transform: uppercase; color: var(--ink-dim, #8a847a); }
  h1 { margin: 0; font-size: var(--text-title, 1.4rem); line-height: 1.3; }
  .pin-form { display: grid; gap: 0.6rem; padding: 0; }
  textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--border-light, #2a2722);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: inherit;
    font: inherit;
  }
  .actions { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .primary,
  .ghost {
    min-height: var(--touch-min, 44px);
    padding: 0 1rem;
    border-radius: var(--sg-r-btn);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .primary {
    border: 1px solid var(--sunset);
    background: var(--sunset);
    color: var(--sg-sunset-ink);
  }
  .primary:disabled,
  .ghost:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .ghost {
    border: 1px solid var(--border-light, #2a2722);
    background: transparent;
    color: inherit;
  }
  .foot { font-size: var(--text-caption); color: var(--ink-dim, #8a847a); }
  .wall { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
  .pin { display: grid; gap: 0.3rem; padding: 0.9rem 0; border-top: 1px solid var(--border-light, #2a2722); background: transparent; }
  .pin-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .pin-foot { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
  .pin-when { font-size: var(--text-caption); color: var(--ink-dim, #8a847a); }
  .pin-remove { background: none; border: none; padding: 0; font-size: var(--text-caption); color: var(--danger, #c0563a); cursor: pointer; }
  .owner-tools { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
  .owner-tag { font-size: var(--text-caption); letter-spacing: 0.04em; text-transform: uppercase; color: var(--ink-dim, #8a847a); }
  .danger { color: var(--danger, #c0563a); }
  .muted { color: var(--ink-dim, #8a847a); }
  .notice { padding: 1rem 0; border-top: 1px solid var(--border-light, #2a2722); border-bottom: 1px solid var(--border-light, #2a2722); }
  .error { color: var(--danger, #c0563a); }
  .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
