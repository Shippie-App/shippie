<script lang="ts">
  import { enhance } from '$app/forms';
  import { browser } from '$app/environment';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import type { ActionData, PageData } from './$types';
  import { normaliseMnemonic, wordCount, initialPhraseState, type PhraseStep } from './phrase-login';
  import { toQrSvg } from '$lib/drops/qr';

  // Defer Vault import to browser only — it uses WebCrypto + IndexedDB.
  // Using separate references avoids the private-constructor generic constraint issue.
  let vaultCreate: typeof import('@shippie/vault').Vault.create | null = null;
  let vaultRestore: typeof import('@shippie/vault').Vault.restore | null = null;
  let validateMnemonicFn: ((m: string) => boolean) | null = null;

  // Vault instance returned by create(), carried to proveToShell after save-gate.
  // Using 'any' here to avoid importing the private-constructor Vault class type at module scope.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pendingVault: any = null;

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let submitting = $state(false);

  // ── Phrase flow state ────────────────────────────────────────────────────
  let phraseStep = $state<PhraseStep>('idle');
  let phraseInput = $state('');
  let newPhrase = $state('');
  let savedConfirmed = $state(false);
  let phraseError = $state('');

  // Validation derived state
  const normalisedInput = $derived(normaliseMnemonic(phraseInput));
  const inputWordCount = $derived(wordCount(normalisedInput));

  function checkMnemonic(phrase: string): boolean {
    return validateMnemonicFn ? validateMnemonicFn(phrase) : false;
  }

  const inputValid = $derived(inputWordCount === 12 && checkMnemonic(normalisedInput));

  // QR SVG for the new phrase (only generated once phrase is known)
  const newPhraseQrSvg = $derived(newPhrase ? toQrSvg(newPhrase, { size: 200 }) : '');

  onMount(async () => {
    if (browser) {
      const mod = await import('@shippie/vault');
      vaultCreate = mod.Vault.create.bind(mod.Vault);
      vaultRestore = mod.Vault.restore.bind(mod.Vault);
      validateMnemonicFn = mod.validateMnemonic;
    }
  });

  const copy = $derived.by(() => {
    if (data.intent === 'admin') {
      return {
        eyebrow: 'Admin',
        lede: 'Reviews, moderation, audit logs, and platform health.',
        panelTitle: 'Continue to Admin',
        strip: ['Protected', 'Admin only'],
      };
    }
    if (data.intent === 'maker') {
      return {
        eyebrow: 'Maker',
        lede: 'Manage apps, deploys, feedback, and access.',
        panelTitle: 'Continue to Maker',
        strip: ['Apps', 'Deploys'],
      };
    }
    return {
      eyebrow: 'Account',
      lede: 'Use this device as-is, or add a phrase when you want backup, restore, and sync.',
      panelTitle: 'Sign in',
      strip: ['This device', 'Phrase sync'],
    };
  });

  // ── Phrase flow handlers ─────────────────────────────────────────────────

  async function handleRestorePhrase() {
    if (!vaultRestore || !inputValid) return;
    phraseStep = 'working';
    phraseError = '';
    try {
      const vault = await vaultRestore(normalisedInput);
      const result = await vault.proveToShell();
      if (result.ok) {
        phraseStep = 'done';
        await goto(data.returnTo ?? '/apps');
      } else {
        phraseError = 'Authentication failed. Please try again.';
        phraseStep = 'enter-phrase';
      }
    } catch (err) {
      phraseError = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      phraseStep = 'enter-phrase';
    }
  }

  async function handleCreateAnonymous() {
    if (!vaultCreate) return;
    phraseStep = 'working';
    phraseError = '';
    try {
      const { vault, mnemonic } = await vaultCreate();
      pendingVault = vault;
      newPhrase = mnemonic;
      phraseStep = 'show-new-phrase';
    } catch (err) {
      phraseError = err instanceof Error ? err.message : 'Could not set up your phrase.';
      phraseStep = 'idle';
    }
  }

  async function handleConfirmSaved() {
    if (!pendingVault) return;
    phraseStep = 'working';
    phraseError = '';
    try {
      const result = await pendingVault.proveToShell();
      if (result.ok) {
        phraseStep = 'done';
        await goto(data.returnTo ?? '/apps');
      } else {
        phraseError = 'Authentication failed. Please try again.';
        phraseStep = 'show-new-phrase';
      }
    } catch (err) {
      phraseError = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      phraseStep = 'show-new-phrase';
    }
  }

  function resetPhraseFlow() {
    phraseStep = 'idle';
    phraseInput = '';
    newPhrase = '';
    savedConfirmed = false;
    phraseError = '';
    pendingVault = null;
  }
</script>

<svelte:head>
  <title>Sign in · Shippie</title>
</svelte:head>

<main class="page">
  <header class="topbar" aria-label="Shippie sign in">
    <a href="/apps" class="brand" aria-label="Open Shippie Apps">
      <img src="/__shippie-pwa/icon.svg" alt="" width="24" height="24" aria-hidden="true" />
      <span>shippie</span>
    </a>
    <a class="skip-top" href="/apps">{data.requiresAccount ? 'Back to Apps' : 'Skip'}</a>
  </header>

  <div class="card-wrap">
    <section class="card" aria-labelledby="login-title">
      <p class="eyebrow">{copy.eyebrow}</p>
      <h1 id="login-title">{copy.panelTitle}</h1>
      <p class="lede">{copy.lede}</p>

      {#if form?.error}
        <div class="error" role="alert">{form.error}</div>
      {/if}
      {#if form?.success}
        <div class="ok" role="status">
          Check your email — we sent a magic link to <strong>{form.email}</strong>.
          {#if data.devMode}<br /><span class="dim">Dev mode: the link also printed to your terminal.</span>{/if}
        </div>
      {/if}

      {#if phraseStep === 'idle'}
        <!-- ── Default sign-in options ── -->
        {#if data.githubEnabled}
          <form method="POST" action="?/github" class="oauth">
            <button type="submit" class="btn-oauth">
              <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                <path fill="currentColor" d="M8 .2a8 8 0 0 0-2.5 15.6c.4.1.5-.2.5-.4v-1.4c-2.2.5-2.7-1-2.7-1-.4-.9-.9-1.2-.9-1.2-.7-.5.1-.5.1-.5.8.1 1.2.8 1.2.8.7 1.2 1.9.9 2.4.7.1-.5.3-.9.5-1.1-1.8-.2-3.6-.9-3.6-3.9 0-.9.3-1.6.8-2.1-.1-.2-.4-1 .1-2.1 0 0 .7-.2 2.2.8a7.6 7.6 0 0 1 4 0c1.5-1 2.2-.8 2.2-.8.4 1.1.2 1.9.1 2.1.5.6.8 1.3.8 2.1 0 3-1.8 3.7-3.6 3.9.3.3.6.8.6 1.6V15.4c0 .2.1.5.5.4A8 8 0 0 0 8 .2Z"/>
              </svg>
              Continue with GitHub
            </button>
          </form>
          <div class="divider"><span>or</span></div>
        {/if}

        <form method="POST" action="?/email" use:enhance={() => {
          submitting = true;
          return async ({ update }) => {
            await update();
            submitting = false;
          };
        }}>
          <label class="field">
            <span>Email</span>
            <input
              type="email"
              name="email"
              required
              autocomplete="email"
              placeholder="you@example.com"
            />
          </label>
          <button type="submit" class="btn--primary" disabled={submitting}>
            {submitting ? 'Sending…' : 'Send magic link'}
          </button>
        </form>

        <a class="code-link" href={`/auth/receive?return_to=${encodeURIComponent(data.returnTo)}`}>
          Use a one-time code instead
        </a>

        <div class="divider phrase-divider"><span>or</span></div>

        <!-- ── Phrase entry point ── -->
        <div class="phrase-options">
          <button class="btn-phrase" onclick={() => { phraseStep = 'enter-phrase'; }}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
              <rect x="1" y="4" width="14" height="9" rx="1.5"/>
              <path d="M4 8h8M4 11h5"/>
            </svg>
            Continue with phrase
          </button>
          <button class="btn-anon" onclick={handleCreateAnonymous}>
            Set up phrase
          </button>
        </div>

        {#if !data.requiresAccount}
          <a class="continue-without" href={data.continueTo}>Continue on this device</a>
        {/if}

      {:else if phraseStep === 'enter-phrase'}
        <!-- ── Restore from phrase ── -->
        <div class="phrase-panel" aria-label="Restore with phrase">
          <p class="phrase-hint">Enter your phrase to restore Shippie on this device.</p>

          {#if phraseError}
            <div class="error" role="alert">{phraseError}</div>
          {/if}

          <label class="field">
            <span>Shippie phrase</span>
            <textarea
              class="phrase-textarea"
              placeholder="word1 word2 word3 … (12 words)"
              autocomplete="off"
              autocapitalize="none"
              spellcheck={false}
              bind:value={phraseInput}
              rows="3"
            ></textarea>
          </label>

          <div class="phrase-status" aria-live="polite">
            {#if phraseInput.length > 0}
              {#if inputWordCount < 12}
                <span class="status-dim">{inputWordCount}/12 words</span>
              {:else if inputValid}
                <span class="status-ok">✓ Valid phrase</span>
              {:else}
                <span class="status-err">✗ Phrase not recognised — check for typos</span>
              {/if}
            {/if}
          </div>

          <button
            class="btn--primary"
            disabled={!inputValid}
            onclick={handleRestorePhrase}
          >
            Continue with phrase
          </button>
          <button class="btn-back" onclick={resetPhraseFlow}>← Back</button>
        </div>

      {:else if phraseStep === 'show-new-phrase'}
        <!-- ── Show new phrase once, save gate ── -->
        <div class="phrase-panel" aria-label="Your Shippie phrase">
          <p class="phrase-hint">
            This is your Shippie phrase. <strong>Save it somewhere safe</strong> — it is how you restore on another device. Shippie never stores it.
          </p>

          {#if phraseError}
            <div class="error" role="alert">{phraseError}</div>
          {/if}

          <div class="phrase-reveal" aria-label="Shippie phrase">
            {#each newPhrase.split(' ') as word, i}
              <span class="phrase-word">
                <span class="phrase-word-num">{i + 1}</span>{word}
              </span>
            {/each}
          </div>

          {#if newPhraseQrSvg}
            <details class="phrase-qr-wrap">
              <summary class="phrase-qr-toggle">Save as QR code</summary>
              <div class="phrase-qr" aria-label="QR code of Shippie phrase">
                {@html newPhraseQrSvg}
              </div>
              <p class="phrase-qr-hint">Scan with a trusted device or print and store securely.</p>
            </details>
          {/if}

          <label class="phrase-confirm-label">
            <input
              type="checkbox"
              bind:checked={savedConfirmed}
            />
            I've saved my phrase
          </label>

          <button
            class="btn--primary"
            disabled={!savedConfirmed}
            onclick={handleConfirmSaved}
          >
            I saved it — continue
          </button>
          <button class="btn-back" onclick={resetPhraseFlow}>← Start over</button>
        </div>

      {:else if phraseStep === 'working'}
        <div class="phrase-working" role="status" aria-live="polite">
          <span class="spinner" aria-hidden="true"></span>
          <span>Setting up your phrase…</span>
        </div>

      {:else if phraseStep === 'error'}
        <div class="error" role="alert">{phraseError}</div>
        <button class="btn-back" onclick={resetPhraseFlow}>← Back</button>
      {/if}
    </section>

    <div class="local-strip" aria-label="Account summary">
      {#each copy.strip as label}
        <span>{label}</span>
      {/each}
    </div>
  </div>
</main>

<style>
  .page {
    min-height: 100svh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    padding: calc(var(--safe-top, 0px) + 1rem) calc(1.25rem + var(--safe-right, 0px))
      calc(var(--safe-bottom, 0px) + 1.5rem) calc(1.25rem + var(--safe-left, 0px));
    background: var(--bg);
    color: var(--text);
  }
  .topbar {
    min-height: 48px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .brand,
  .skip-top,
  .code-link,
  .continue-without {
    text-decoration: none;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--touch-min, 44px);
    color: inherit;
  }
  .brand img {
    display: block;
    flex-shrink: 0;
  }
  .brand span {
    font-family: var(--font-heading);
    font-size: var(--text-subhead);
    font-weight: 700;
    letter-spacing: 0;
  }
  .skip-top {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    color: var(--text-light);
    font-size: var(--text-body);
  }
  .skip-top:hover {
    color: var(--text);
  }

  .card-wrap {
    flex: 1;
    width: 100%;
    max-width: 420px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1.25rem;
    padding: 1.5rem 0;
  }
  .card {
    display: grid;
    gap: 0.8rem;
  }
  .eyebrow {
    margin: 0;
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  h1 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: var(--text-title);
    line-height: 1.05;
    letter-spacing: 0;
  }
  .lede {
    margin: 0 0 0.35rem;
    color: var(--text-secondary);
    font-size: var(--text-body);
    line-height: 1.5;
  }
  .oauth {
    margin: 0;
  }
  .btn-oauth {
    width: 100%;
    min-height: 50px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-btn);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-oauth:hover {
    background: var(--surface-alt);
    border-color: var(--sunset);
  }
  .divider {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .divider::before,
  .divider::after {
    content: '';
    flex: 1;
    border-top: 1px solid var(--border-light);
  }
  .divider span {
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-light);
  }
  .phrase-divider {
    margin-top: 0.2rem;
  }
  form {
    display: grid;
    gap: 0.6rem;
    margin: 0;
  }
  .field {
    display: grid;
    gap: 0.4rem;
  }
  .field span {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  input[type='email'] {
    width: 100%;
    height: 50px;
    padding: 0 1rem;
    background: var(--surface);
    border: 1px solid var(--border-light);
    color: var(--text);
    font-size: var(--text-body);
    outline: none;
    border-radius: var(--sg-r-btn);
    box-sizing: border-box;
  }
  input[type='email']:focus {
    border-color: var(--sunset);
  }
  .btn--primary {
    min-height: 50px;
    width: 100%;
    border: 0;
    background: var(--sunset);
    color: var(--bg);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
    border-radius: var(--sg-r-btn);
  }
  .btn--primary:hover {
    filter: brightness(1.06);
  }
  .btn--primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .code-link,
  .continue-without {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: var(--text-body);
  }
  .code-link {
    color: var(--sunset);
    font-weight: 600;
  }
  .continue-without {
    color: var(--text-light);
  }
  .continue-without:hover {
    color: var(--text);
  }
  .error,
  .ok {
    padding: 0.8rem 1rem;
    font-size: var(--text-small);
    line-height: 1.4;
    border: 1px solid;
    border-radius: var(--sg-r-btn);
  }
  .error {
    border-color: var(--danger);
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 8%, transparent);
  }
  .ok {
    border-color: var(--sage-leaf);
    color: var(--sage-leaf);
    background: color-mix(in srgb, var(--sage-leaf) 8%, transparent);
  }
  .dim {
    color: var(--text-secondary);
    font-size: var(--text-caption);
  }
  .local-strip {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.4rem;
  }
  .local-strip span {
    min-height: 28px;
    display: inline-flex;
    align-items: center;
    padding: 0 0.6rem;
    border: 1px solid var(--border-light);
    color: var(--text-light);
    font-family: var(--font-body);
    font-size: var(--text-caption);
    letter-spacing: 0;
    text-transform: none;
    border-radius: var(--sg-r-pill);
  }
  @media (max-width: 640px) {
    h1 {
      font-size: var(--text-title);
    }
  }

  /* ── Phrase options (idle state) ── */
  .phrase-options {
    display: grid;
    gap: 0.5rem;
  }
  .btn-phrase {
    width: 100%;
    min-height: 50px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-btn);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-phrase:hover {
    background: var(--surface-alt);
    border-color: var(--sunset);
  }
  .btn-anon {
    width: 100%;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: var(--text-light);
    border: 0;
    border-radius: var(--sg-r-btn);
    font: inherit;
    font-size: var(--text-body);
    cursor: pointer;
  }
  .btn-anon:hover {
    color: var(--text);
  }

  /* ── Phrase panel (enter-phrase / show-new-phrase) ── */
  .phrase-panel {
    display: grid;
    gap: 0.75rem;
  }
  .phrase-hint {
    margin: 0;
    font-size: var(--text-small);
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .phrase-textarea {
    width: 100%;
    min-height: 80px;
    padding: 0.75rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border-light);
    color: var(--text);
    font-size: var(--text-body);
    font-family: var(--font-mono);
    line-height: 1.6;
    outline: none;
    border-radius: var(--sg-r-btn);
    resize: vertical;
    box-sizing: border-box;
  }
  .phrase-textarea:focus {
    border-color: var(--sunset);
  }
  .phrase-status {
    min-height: 1.2em;
    font-size: var(--text-small);
  }
  .status-dim {
    color: var(--text-light);
  }
  .status-ok {
    color: var(--sage-leaf);
  }
  .status-err {
    color: var(--danger);
  }
  .btn-back {
    background: transparent;
    border: 0;
    color: var(--text-light);
    font: inherit;
    font-size: var(--text-small);
    cursor: pointer;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    padding: 0;
  }
  .btn-back:hover {
    color: var(--text);
  }

  /* ── New phrase reveal grid ── */
  .phrase-reveal {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.35rem;
    padding: 0.85rem;
    background: var(--surface);
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-btn);
    user-select: all;
  }
  .phrase-word {
    display: flex;
    align-items: baseline;
    gap: 0.3rem;
    font-family: var(--font-mono);
    font-size: var(--text-small);
    color: var(--text);
  }
  .phrase-word-num {
    color: var(--text-light);
    font-size: var(--text-caption);
    min-width: 1.4em;
    text-align: right;
  }

  /* ── QR toggle ── */
  .phrase-qr-wrap {
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-btn);
    overflow: hidden;
  }
  .phrase-qr-toggle {
    padding: 0.6rem 0.85rem;
    font-size: var(--text-small);
    color: var(--text-light);
    cursor: pointer;
    list-style: none;
    user-select: none;
  }
  .phrase-qr-toggle:hover {
    color: var(--text);
  }
  .phrase-qr {
    display: flex;
    justify-content: center;
    padding: 1rem;
    color: var(--text);
  }
  .phrase-qr :global(svg) {
    display: block;
    max-width: 200px;
  }
  .phrase-qr-hint {
    margin: 0;
    padding: 0 0.85rem 0.75rem;
    font-size: var(--text-caption);
    color: var(--text-light);
    text-align: center;
  }

  /* ── Save confirmation checkbox ── */
  .phrase-confirm-label {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    font-size: var(--text-small);
    color: var(--text-secondary);
    cursor: pointer;
    min-height: 44px;
  }
  .phrase-confirm-label input[type='checkbox'] {
    width: 18px;
    height: 18px;
    accent-color: var(--sunset);
    cursor: pointer;
    flex-shrink: 0;
  }

  /* ── Working spinner ── */
  .phrase-working {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem 0;
    color: var(--text-secondary);
    font-size: var(--text-body);
  }
  .spinner {
    display: inline-block;
    width: 18px;
    height: 18px;
    border: 2px solid var(--border-light);
    border-top-color: var(--sunset);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
</style>
