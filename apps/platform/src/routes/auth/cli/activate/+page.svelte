<script lang="ts">
  import { enhance } from '$app/forms';
  import EntryNav from '$lib/components/layout/EntryNav.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let submitting = $state(false);
</script>

<svelte:head>
  <title>Activate CLI · Shippie</title>
</svelte:head>

<main class="page">
  <div class="shell">
    <EntryNav actions={[{ href: '/ship?type=app', label: 'Ship an app' }]} />

    <section class="intro" aria-labelledby="cli-title">
      <p class="eyebrow">Device approval</p>
      <h1 id="cli-title">Activate the CLI</h1>
      <p class="lede">
        Enter the code from your terminal. Approving links your CLI to
        <strong>{data.userEmail}</strong>.
      </p>
    </section>

    {#if form?.error}
      <div class="error" role="alert">{form.error}</div>
    {/if}
    {#if form?.success}
      <div class="ok" role="status">
        Approved. You can return to your terminal — the CLI will pick up the token within a few seconds.
      </div>
    {/if}

    <form method="POST" use:enhance={() => {
      submitting = true;
      return async ({ update }) => {
        await update();
        submitting = false;
      };
    }}>
      <label class="field">
        <span class="sr-only">User code</span>
        <input
          type="text"
          name="user_code"
          required
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          maxlength="20"
          value={data.prefilledCode ?? ''}
          placeholder="BCDF-GHJK"
        />
      </label>
      <button type="submit" class="btn btn--primary btn--block" disabled={submitting}>
        {submitting ? 'Approving…' : 'Approve CLI'}
      </button>
    </form>

    <p class="hint">Codes expire 15 minutes after the CLI requests them.</p>
    <a class="continue-link" href="/apps">Return to Apps</a>
  </div>
</main>

<style>
  .page {
    min-height: 100svh;
    min-height: 100dvh;
    padding: calc(var(--safe-top, 0px) + 1rem) 1.25rem calc(var(--safe-bottom, 0px) + 2rem);
    background: var(--bg);
    color: var(--text);
  }
  .shell {
    width: 100%;
    max-width: 30rem;
    min-height: calc(100svh - var(--safe-top, 0px) - var(--safe-bottom, 0px) - 3rem);
    min-height: calc(100dvh - var(--safe-top, 0px) - var(--safe-bottom, 0px) - 3rem);
    margin: 0 auto;
    display: grid;
    align-content: start;
    gap: 1.1rem;
  }
  .intro {
    display: grid;
    gap: 0.8rem;
    margin-top: clamp(2rem, 14vh, 6rem);
    padding-top: 1rem;
    border-top: 2px solid var(--sunset, #E8603C);
  }
  .eyebrow {
    margin: 0;
    color: var(--text-light);
    font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }
  h1 {
    font-family: var(--font-heading, 'Source Serif 4', Georgia, serif);
    font-size: var(--text-display);
    line-height: 0.98;
    letter-spacing: 0;
    margin: 0;
  }
  .lede { color: var(--text-secondary); line-height: 1.55; margin: 0; }
  .field { display: block; }
  input[type='text'] {
    width: 100%;
    height: 56px;
    padding: 0 1.25rem;
    background: transparent;
    border: 1px solid var(--border-light);
    color: inherit;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: var(--text-subhead);
    letter-spacing: 0.15em;
    text-align: center;
    text-transform: uppercase;
    outline: none;
    border-radius: var(--sg-r-md);
    box-sizing: border-box;
  }
  input[type='text']:focus { border-color: var(--sunset); }
  /* Submit button uses canonical .btn .btn--primary .btn--block; only
     the form-flow spacing override stays local. */
  form button.btn { margin-top: 0.5rem; }
  .hint {
    text-align: center;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: var(--text-caption);
    color: var(--text-secondary);
    margin: 0;
  }
  .continue-link {
    min-height: var(--touch-min, 44px);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--sunset, #E8603C);
    font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    text-decoration: none;
  }
  .error, .ok {
    padding: 0.875rem 1rem;
    font-size: var(--text-small);
    line-height: 1.4;
    border: 1px solid;
  }
  .error { border-color: var(--danger); color: var(--danger); background: rgba(180,63,42,0.05); }
  .ok { border-color: var(--success); color: var(--success); background: rgba(46,125,91,0.05); }
  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
  }
  @media (max-width: 640px) {
    .page {
      padding: calc(var(--safe-top, 0px) + 0.75rem) 1rem calc(var(--safe-bottom, 0px) + 1.25rem);
    }
    .intro {
      margin-top: 1.5rem;
    }
  }
</style>
