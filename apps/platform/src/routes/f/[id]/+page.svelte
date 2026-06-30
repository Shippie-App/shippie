<script lang="ts">
  import type { PageData } from './$types';
  import { sealSubmission } from '$lib/collections/sealed-collection-client';
  import { buildResponsePlaintext } from '$lib/drops/respond-payload';
  import Countdown from '$lib/components/drops/Countdown.svelte';

  let { data }: { data: PageData } = $props();

  const fields = $derived(data.fields ?? null);
  const structured = $derived(!!fields && fields.length > 0);

  // Free-text path (no creator fields).
  let text = $state('');
  // Structured path — one value per field id.
  let values = $state<Record<string, string>>({});

  let sending = $state(false);
  let done = $state(false);
  let errorText = $state('');

  // Send is allowed when: structured (validity is enforced at build time by
  // buildResponsePlaintext, which throws on an empty required field) and not
  // already sending/done; OR free-text with non-empty content.
  const canSend = $derived(
    !sending && !done && (structured || text.trim().length > 0),
  );

  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (!canSend) return;
    sending = true;
    errorText = '';
    try {
      // Build the plaintext: structured → {v:1,values}; free-text → raw string.
      // A required-but-empty field throws here (last guard) before any sealing.
      const plaintext = buildResponsePlaintext(fields, structured ? values : text.trim());
      // Seal the response to the creator's public key IN THE BROWSER — only the
      // ciphertext blob ever leaves this page. Shippie can't read it.
      const blob = await sealSubmission({
        collectorPublicKeyB64: data.publicKeyB64,
        collectionId: data.collectionId,
        plaintext,
      });
      const res = await fetch('./respond', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ blob }),
      });
      if (!res.ok) {
        let message = "That didn't go through — please try again.";
        if (res.status === 410) message = 'This link is no longer collecting responses.';
        else if (res.status === 429) message = "You've sent a response recently — please try again later.";
        else if (res.status === 413) message = 'That response is too long.';
        throw new Error(message);
      }
      done = true;
      text = '';
      values = {};
    } catch (err) {
      errorText = err instanceof Error ? err.message : 'Something went wrong.';
    } finally {
      sending = false;
    }
  }
</script>

<svelte:head>
  <title>{data.prompt}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="respond">
  <div class="card">
    <h1>{data.prompt}</h1>
    <p class="subtitle">Only the host can read it.</p>
    {#if done}
      <p class="thanks">Sent. Thank you.</p>
    {:else}
      <form onsubmit={send}>
        {#if structured && fields}
          <div class="fields">
            {#each fields as field (field.id)}
              <label class="field">
                <!-- Labels are creator-authored: Svelte text interpolation
                     escapes them; never use {@html} here. -->
                <span class="field-label">
                  {field.label}{#if field.required}<span class="req" aria-hidden="true"> *</span>{/if}
                </span>
                {#if field.type === 'longtext'}
                  <textarea
                    bind:value={values[field.id]}
                    rows="4"
                    required={field.required}
                    maxlength="40000"
                  ></textarea>
                {:else if field.type === 'choice'}
                  <select bind:value={values[field.id]} required={field.required}>
                    <option value="" disabled selected>Choose…</option>
                    {#each field.options ?? [] as option (option)}
                      <option value={option}>{option}</option>
                    {/each}
                  </select>
                {:else}
                  <input
                    type="text"
                    bind:value={values[field.id]}
                    required={field.required}
                    maxlength="2000"
                  />
                {/if}
              </label>
            {/each}
          </div>
        {:else}
          <label>
            <span class="visually-hidden">Your response</span>
            <textarea
              bind:value={text}
              placeholder="Type your response…"
              rows="6"
              aria-label="Your response"
              maxlength="40000"
            ></textarea>
          </label>
        {/if}
        <div class="actions">
          <button class="primary" type="submit" disabled={!canSend}>
            {sending ? 'Sending' : 'Send →'}
          </button>
          <Countdown expiresAt={data.expiresAt} />
        </div>
        {#if errorText}<p class="error" role="alert">{errorText}</p>{/if}
        <p class="foot">Encrypted before it leaves this browser.</p>
      </form>
    {/if}
  </div>
</main>

<style>
  .respond {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 1.5rem;
    background: var(--bg);
  }
  .card {
    width: min(560px, 100%);
    display: grid;
    gap: 0.75rem;
    padding: 0;
    background: transparent;
  }
  h1 { margin: 0; font-size: var(--text-title); line-height: 1.3; }
  .subtitle { margin: 0; font-size: var(--text-small); color: var(--text-secondary); line-height: 1.45; }
  textarea { width: 100%; box-sizing: border-box; resize: vertical; }
  form > label textarea {
    min-height: 150px;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: inherit;
    font: inherit;
  }
  .fields { display: grid; gap: 0.9rem; }
  .field { display: grid; gap: 0.3rem; }
  .field-label { font-size: var(--text-caption); color: var(--text-light); }
  .req { color: var(--sunset); }
  .field input,
  .field select,
  .field textarea {
    width: 100%;
    box-sizing: border-box;
    min-height: 44px;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: inherit;
    font: inherit;
  }
  .field textarea { resize: vertical; }
  .actions { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .primary {
    min-height: var(--touch-min, 44px);
    padding: 0 1.1rem;
    border: 1px solid var(--sunset);
    border-radius: var(--sg-r-btn);
    background: var(--sunset);
    color: var(--sg-sunset-ink);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .primary:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .foot { margin: 0; font-size: var(--text-caption); color: var(--text-light); }
  .thanks { margin: 0; }
  .error { color: var(--danger); }
  .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
