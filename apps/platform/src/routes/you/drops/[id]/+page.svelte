<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageData } from './$types';
  import Countdown from '$lib/components/drops/Countdown.svelte';
  import { decodeKeyParam } from '$lib/drops/collect-create';
  import { loadDropKey } from '$lib/drops/local-keys';
  import {
    fetchAndDecryptResponses,
    readKeyMaterialFromHash,
    serializeResponsesForDownload,
    type DecryptedResponse,
  } from '$lib/drops/read-responses';
  import { parseResponse } from '$lib/drops/parse-response';

  let { data }: { data: PageData } = $props();

  // Map field id → creator label, so a structured reply renders `label → value`.
  // Falls back to the raw id when the schema has changed since the reply landed.
  const fieldLabels = $derived.by(() => {
    const map: Record<string, string> = {};
    for (const field of data.drop.fields ?? []) map[field.id] = field.label;
    return map;
  });

  /** Ordered [label, value] rows for a structured reply. */
  function structuredRows(values: Record<string, string>): Array<[string, string]> {
    return Object.entries(values).map(([id, value]) => [fieldLabels[id] ?? id, String(value)]);
  }

  // The read-link carries the read token + private key in the #fragment. Neither
  // is ever sent to the server; they fetch + decrypt the sealed feedback LOCALLY.
  // Unlike the board, this is single-author and private — there's no post form.
  let readToken = $state<string | null>(null);
  let privateKeyJwk = $state<JsonWebKey | null>(null);
  let keyMissing = $state(false);

  let responses = $state<DecryptedResponse[]>([]);
  let loading = $state(true);
  let loadError = $state('');

  async function refresh() {
    if (!privateKeyJwk) return;
    loading = true;
    try {
      responses = await fetchAndDecryptResponses({
        collectionId: data.drop.collectionId,
        privateKeyJwk,
        readToken,
      });
      loadError = '';
    } catch (err) {
      loadError = err instanceof Error ? err.message : 'Could not load your responses.';
    } finally {
      loading = false;
    }
  }

  function exportArchive() {
    const json = serializeResponsesForDownload(data.drop.id, responses);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.drop.id}-responses.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  onMount(() => {
    const material = readKeyMaterialFromHash(location.hash);
    readToken = material.rt;
    if (material.k) {
      try {
        privateKeyJwk = decodeKeyParam(material.k);
      } catch {
        privateKeyJwk = null;
      }
    }
    // Fall back to a locally-stored key (this device created the drop) so an
    // owner who's already saved their key doesn't strictly need the fragment.
    if (!privateKeyJwk) {
      void loadDropKey(data.drop.id).then((k) => {
        if (k) {
          privateKeyJwk = k;
          void refresh();
        } else {
          keyMissing = true;
          loading = false;
        }
      });
      return;
    }
    void refresh();
  });
</script>

<svelte:head>
  <title>{data.drop.prompt} · Your responses</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="read">
  <header class="read-head">
    <p class="eyebrow">Your responses</p>
    <h1>{data.drop.prompt}</h1>
    <Countdown expiresAt={data.drop.expiresAt} />
    <p class="muted count">{data.drop.responseCount} collected</p>
  </header>

  {#if keyMissing}
    <p class="notice" role="alert">
      These responses can only be read with your private read-link. Open the full
      link you were given (it ends in <code>#…</code>) on
      this device.
    </p>
  {:else}
    {#if loadError}<p class="error" role="alert">{loadError}</p>{/if}

    <div class="tools">
      <button type="button" class="ghost" onclick={() => void refresh()} disabled={loading}>
        {loading ? 'Loading…' : 'Refresh'}
      </button>
      <button type="button" class="ghost" onclick={exportArchive} disabled={responses.length === 0}>
        Export
      </button>
      <span class="foot">Decrypted in your browser — the server never sees it.</span>
    </div>

    {#if loading}
      <p class="muted">Reading your responses…</p>
    {:else if responses.length === 0}
      <p class="muted">No responses yet. Share your link to collect some.</p>
    {:else}
      <ul class="list">
        {#each responses as response (response.id)}
          {@const parsed = parseResponse(response.text)}
          <li class="item">
            {#if parsed.kind === 'structured'}
              <!-- Labels + values are creator/responder strings: Svelte text
                   interpolation escapes them; never use {@html} here. -->
              <dl class="fields">
                {#each structuredRows(parsed.values) as [label, value] (label)}
                  <dt class="field-label">{label}</dt>
                  <dd class="field-value">{value}</dd>
                {/each}
              </dl>
            {:else}
              <p class="item-text">{parsed.text}</p>
            {/if}
            <time class="item-when">{new Date(response.createdAt).toLocaleString()}</time>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</main>

<style>
  .read {
    min-height: 100dvh;
    margin: 0 auto;
    width: min(640px, 100%);
    display: grid;
    gap: 1rem;
    padding: 1.5rem;
    background: var(--bg, #0f0e0c);
  }
  .read-head { display: grid; gap: 0.4rem; }
  .eyebrow { margin: 0; font-size: var(--text-caption); letter-spacing: 0.04em; text-transform: uppercase; color: var(--ink-dim, #8a847a); }
  h1 { margin: 0; font-size: var(--text-title, 1.4rem); line-height: 1.3; }
  .count { margin: 0; }
  .tools { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
  .foot { font-size: var(--text-caption); color: var(--ink-dim, #8a847a); }
  .ghost { background: none; border: 1px solid var(--border-light, #2a2722); border-radius: 999px; padding: 0.35rem 0.9rem; cursor: pointer; color: inherit; font: inherit; }
  .ghost:disabled { opacity: 0.5; cursor: default; }
  .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
  .item { display: grid; gap: 0.3rem; padding: 0.9rem 1rem; border: 1px solid var(--border-light, #2a2722); border-radius: 12px; background: var(--surface, #1816130a); }
  .item-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .fields { margin: 0; display: grid; gap: 0.4rem; }
  .field-label { margin: 0; font-size: var(--text-caption); letter-spacing: 0.02em; color: var(--ink-dim, #8a847a); }
  .field-value { margin: 0 0 0.2rem; white-space: pre-wrap; overflow-wrap: anywhere; }
  .item-when { font-size: var(--text-caption); color: var(--ink-dim, #8a847a); }
  .muted { color: var(--ink-dim, #8a847a); }
  .notice { padding: 1rem; border: 1px solid var(--border-light, #2a2722); border-radius: 12px; }
  .error { color: var(--danger, #c0563a); }
</style>
