<script lang="ts">
  import { enhance } from '$app/forms';
  import { onMount, tick } from 'svelte';
  import type { PageData, ActionData } from './$types';
  import {
    buildSecuritySetupPayload,
    createSecurityPhrase,
    requestPhraseChallenge,
    validSecurityPhrase,
    type SecuritySetupPayload,
  } from './security-client';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  type SetupStep = 'intro' | 'primary' | 'backup' | 'review' | 'done';
  type SetupFields = {
    primaryAccountId: string;
    primarySigningPubkey: string;
    primaryEncryptionPubkey: string;
    primaryNonce: string;
    primarySig: string;
    backupAccountId: string;
    backupSigningPubkey: string;
    backupEncryptionPubkey: string;
    backupNonce: string;
    backupSig: string;
  };

  const emptyFields = (): SetupFields => ({
    primaryAccountId: '',
    primarySigningPubkey: '',
    primaryEncryptionPubkey: '',
    primaryNonce: '',
    primarySig: '',
    backupAccountId: '',
    backupSigningPubkey: '',
    backupEncryptionPubkey: '',
    backupNonce: '',
    backupSig: '',
  });

  let setupStep = $state<SetupStep>('intro');
  let setupForm = $state<HTMLFormElement | null>(null);
  let setupAvailable = $state(false);
  let setupBusy = $state(false);
  let setupError = $state('');
  let setupStatus = $state('');
  let setupWarning = $state('');
  let primaryPhrase = $state('');
  let backupPhrase = $state('');
  let primaryWritten = $state(false);
  let backupWritten = $state(false);
  let backupUnderstood = $state(false);
  let fields = $state<SetupFields>(emptyFields());
  let persistPrimaryPhrase: ((phrase: string) => Promise<void>) | null = null;

  const primaryWords = $derived(primaryPhrase ? primaryPhrase.split(' ') : []);
  const backupWords = $derived(backupPhrase ? backupPhrase.split(' ') : []);
  const complete = $derived(data.setupDone || form?.ok || setupStep === 'done');

  onMount(async () => {
    try {
      const mod = await import('@shippie/vault');
      persistPrimaryPhrase = async (phrase: string) => mod.defaultStorage().set(phrase);
      setupAvailable = Boolean(globalThis.crypto?.subtle);
      if (!setupAvailable) setupError = 'This browser cannot run secure phrase setup.';
    } catch {
      setupError = 'This browser could not load secure phrase setup.';
    }
  });

  function resetSetup() {
    setupStep = 'intro';
    setupBusy = false;
    setupError = '';
    setupStatus = '';
    setupWarning = '';
    primaryPhrase = '';
    backupPhrase = '';
    primaryWritten = false;
    backupWritten = false;
    backupUnderstood = false;
    fields = emptyFields();
  }

  function startSetup() {
    if (!setupAvailable || setupBusy) return;
    setupError = '';
    setupStatus = '';
    setupWarning = '';
    fields = emptyFields();
    primaryPhrase = createSecurityPhrase();
    backupPhrase = '';
    primaryWritten = false;
    backupWritten = false;
    backupUnderstood = false;
    setupStep = 'primary';
  }

  function continueToBackup() {
    if (!primaryWritten || !validSecurityPhrase(primaryPhrase)) {
      setupError = 'Write down your Shippie phrase before continuing.';
      return;
    }
    setupError = '';
    backupPhrase = createSecurityPhrase();
    backupWritten = false;
    backupUnderstood = false;
    setupStep = 'backup';
  }

  function continueToReview() {
    if (!backupWritten || !backupUnderstood || !validSecurityPhrase(backupPhrase)) {
      setupError = 'Write down the spare phrase before continuing.';
      return;
    }
    setupError = '';
    setupStep = 'review';
  }

  function flattenPayload(payload: SecuritySetupPayload): SetupFields {
    return {
      primaryAccountId: payload.primary.accountId,
      primarySigningPubkey: payload.primary.signingPubkey,
      primaryEncryptionPubkey: payload.primary.encryptionPubkey,
      primaryNonce: payload.primary.nonce,
      primarySig: payload.primary.sig,
      backupAccountId: payload.backup.accountId,
      backupSigningPubkey: payload.backup.signingPubkey,
      backupEncryptionPubkey: payload.backup.encryptionPubkey,
      backupNonce: payload.backup.nonce,
      backupSig: payload.backup.sig,
    };
  }

  function friendlySetupError(error: unknown): string {
    const key = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
    if (key.includes('invalid_phrase')) return 'One phrase is invalid. Start again and generate fresh phrases.';
    if (key.includes('phrases_must_differ') || key.includes('primary_backup_must_differ')) {
      return 'Your phrase and spare phrase must be different. Start again to generate a fresh pair.';
    }
    if (key.includes('challenge_failed')) return 'Shippie could not prepare phrase setup. Try again.';
    if (key.includes('challenge_missing_nonce')) return 'Shippie returned an incomplete setup check. Try again.';
    if (key.includes('missing_fields')) return 'The setup was incomplete. Try again.';
    if (key.includes('bad_account_id')) return 'This phrase setup did not match. Start again.';
    if (key.includes('bad_primary_signature') || key.includes('bad_backup_signature')) {
      return 'Shippie could not verify one of the phrases. Try again.';
    }
    if (key.includes('already_linked')) return 'Back up & sync is already linked to another phrase setup.';
    if (key.includes('not_admin')) return 'Sign in as the owner before changing Back up & sync.';
    return 'Setup could not finish. Try again.';
  }

  async function completeSetup() {
    if (setupBusy) return;
    if (!setupForm || !persistPrimaryPhrase) {
      setupError = 'This browser is not ready for phrase setup yet.';
      return;
    }
    if (!primaryWritten || !backupWritten || !backupUnderstood) {
      setupError = 'Confirm both phrases are written down before finishing.';
      return;
    }

    setupBusy = true;
    setupError = '';
    setupStatus = 'Preparing phrase setup...';
    setupWarning = '';

    try {
      const payload = await buildSecuritySetupPayload({
        primaryPhrase,
        backupPhrase,
        requestChallenge: requestPhraseChallenge,
      });
      fields = flattenPayload(payload);
      setupStatus = 'Approving this browser...';
      await tick();
      setupForm.requestSubmit();
    } catch (err) {
      setupBusy = false;
      setupStatus = '';
      setupError = friendlySetupError(err);
    }
  }
</script>

<svelte:head>
  <title>Back up & sync · Shippie</title>
</svelte:head>

<main>
  {#if complete}
    <section class="security-panel">
      <p class="eyebrow">Back up &amp; sync</p>
      <h1>Back up &amp; sync is on.</h1>
      <p class="lede">
        Your phrase can restore Shippie on another device. Shippie cannot see your phrase or app data.
      </p>
      {#if setupWarning}
        <p class="status warning" role="status">{setupWarning}</p>
      {/if}
      <a class="action" href="/you">Back to You</a>
    </section>
  {:else}
    <section class="security-panel">
      <p class="eyebrow">Back up &amp; sync</p>
      <h1>Set up your Shippie phrase.</h1>
      <p class="lede">
        Stay on this device, or add a phrase when you want backup, restore, and cross-device sync.
        Shippie cannot read your phrase or the data inside your apps.
      </p>

      <div class="flow-list" aria-label="Security setup checklist">
        <article class:active={setupStep === 'primary'} class:done={setupStep === 'backup' || setupStep === 'review'} class="flow-row">
          <span class="flow-mark">1</span>
          <div>
            <h2>Your phrase</h2>
            <p>Write it down. Use it to sign in and restore Shippie on another device.</p>
          </div>
        </article>
        <article class:active={setupStep === 'backup'} class:done={setupStep === 'review'} class="flow-row">
          <span class="flow-mark">2</span>
          <div>
            <h2>Spare phrase</h2>
            <p>Keep this separately in case your main phrase and devices are lost.</p>
          </div>
        </article>
        <article class:active={setupStep === 'review'} class="flow-row">
          <span class="flow-mark">3</span>
          <div>
            <h2>This device</h2>
            <p>This browser is approved during setup so you can keep working here.</p>
          </div>
        </article>
      </div>

      {#if setupError || form?.error}
        <p class="status error" role="alert">{setupError || friendlySetupError(form?.error)}</p>
      {/if}
      {#if setupStatus}
        <p class="status progress" role="status">{setupStatus}</p>
      {/if}

      {#if setupStep === 'intro'}
        <div class="setup-pane">
          <h2>One setup. Two phrases to save.</h2>
          <p>
            Your Shippie phrase is the method. Shippie also gives you a spare phrase for emergencies.
            We cannot read or reset either phrase.
          </p>
          <button type="button" onclick={startSetup} disabled={!setupAvailable || setupBusy}>
            {setupAvailable ? 'Set up phrase' : 'Preparing phrase setup...'}
          </button>
        </div>
      {:else if setupStep === 'primary'}
        <div class="setup-pane">
          <p class="step-label">Your phrase</p>
          <h2>Write down your phrase.</h2>
          <p>This phrase restores your Shippie and signs in on another device. It will also be saved on this browser after setup.</p>
          <div class="phrase-grid" aria-label="Shippie phrase">
            {#each primaryWords as word, index}
              <span><strong>{index + 1}</strong>{word}</span>
            {/each}
          </div>
          <label class="check-row">
            <input type="checkbox" bind:checked={primaryWritten} />
            <span>I have written down my Shippie phrase.</span>
          </label>
          <div class="button-row">
            <button type="button" class="ghost" onclick={resetSetup} disabled={setupBusy}>Start over</button>
            <button type="button" onclick={continueToBackup} disabled={!primaryWritten || setupBusy}>
              Continue
            </button>
          </div>
        </div>
      {:else if setupStep === 'backup'}
        <div class="setup-pane">
          <p class="step-label">Spare phrase</p>
          <h2>Save the spare phrase separately.</h2>
          <p>
            Use this only if your phrase and devices are lost. Shippie never stores it, and it disappears after setup.
          </p>
          <div class="phrase-grid" aria-label="Spare phrase">
            {#each backupWords as word, index}
              <span><strong>{index + 1}</strong>{word}</span>
            {/each}
          </div>
          <label class="check-row">
            <input type="checkbox" bind:checked={backupWritten} />
            <span>I have written down the spare phrase offline.</span>
          </label>
          <label class="check-row">
            <input type="checkbox" bind:checked={backupUnderstood} />
            <span>I understand Shippie cannot recover either phrase.</span>
          </label>
          <div class="button-row">
            <button type="button" class="ghost" onclick={() => (setupStep = 'primary')} disabled={setupBusy}>Back</button>
            <button type="button" onclick={continueToReview} disabled={!backupWritten || !backupUnderstood || setupBusy}>
              Review setup
            </button>
          </div>
        </div>
      {:else if setupStep === 'review'}
        <div class="setup-pane">
          <p class="step-label">Final check</p>
          <h2>Turn on Back up &amp; sync.</h2>
          <div class="review-list">
            <p><span>Your phrase</span><strong>Written down and saved here</strong></p>
            <p><span>Spare phrase</span><strong>Written offline only</strong></p>
            <p><span>This device</span><strong>Approved now</strong></p>
          </div>
          <p class="fineprint">
            After this, your phrase is the way to restore Shippie. Keep both phrases private; Shippie cannot read or reset them.
          </p>
          <div class="button-row">
            <button type="button" class="ghost" onclick={() => (setupStep = 'backup')} disabled={setupBusy}>Back</button>
            <button type="button" onclick={completeSetup} disabled={setupBusy}>
              {setupBusy ? 'Turning on...' : 'Turn on Back up & sync'}
            </button>
          </div>
        </div>
      {/if}

      <form
        bind:this={setupForm}
        class="hidden-setup-form"
        method="POST"
        action="?/setup"
        aria-hidden="true"
        use:enhance={() => {
          return async ({ result, update }) => {
            if (result.type === 'success') {
              try {
                if (!persistPrimaryPhrase) throw new Error('storage_not_ready');
                await persistPrimaryPhrase(primaryPhrase);
              } catch {
                setupWarning =
                  'Setup finished, but this browser could not save your phrase locally. Use your written phrase if you need to sign in again.';
              }
              await update();
              primaryPhrase = '';
              backupPhrase = '';
              fields = emptyFields();
              setupStatus = '';
              setupBusy = false;
              setupStep = 'done';
              return;
            }

            await update();
            setupBusy = false;
            setupStatus = '';
            setupError = friendlySetupError(result.type === 'failure' ? result.data?.error : result.type);
          };
        }}
      >
        <input type="hidden" name="primaryAccountId" value={fields.primaryAccountId} />
        <input type="hidden" name="primarySigningPubkey" value={fields.primarySigningPubkey} />
        <input type="hidden" name="primaryEncryptionPubkey" value={fields.primaryEncryptionPubkey} />
        <input type="hidden" name="primaryNonce" value={fields.primaryNonce} />
        <input type="hidden" name="primarySig" value={fields.primarySig} />
        <input type="hidden" name="backupAccountId" value={fields.backupAccountId} />
        <input type="hidden" name="backupSigningPubkey" value={fields.backupSigningPubkey} />
        <input type="hidden" name="backupEncryptionPubkey" value={fields.backupEncryptionPubkey} />
        <input type="hidden" name="backupNonce" value={fields.backupNonce} />
        <input type="hidden" name="backupSig" value={fields.backupSig} />
      </form>
    </section>
  {/if}
</main>

<style>
  main {
    min-height: 100dvh;
    padding: calc(var(--safe-top, 0px) + var(--space-2xl)) clamp(1rem, 5vw, 2rem)
      calc(var(--safe-bottom, 0px) + var(--space-3xl));
    color: var(--text);
    background: var(--bg);
  }

  .security-panel {
    width: min(100%, 720px);
    margin: 0 auto;
    padding-top: var(--space-md);
  }

  .eyebrow {
    margin: 0 0 var(--space-sm);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--sunset);
  }

  h1 {
    max-width: 15ch;
    margin: 0;
    font-family: var(--font-heading);
    font-size: clamp(2.8rem, 7vw, 4.8rem);
    line-height: 0.98;
    letter-spacing: 0;
  }

  .lede {
    max-width: 46rem;
    margin: var(--space-md) 0 0;
    color: var(--text-secondary);
    font-size: var(--text-lede);
    line-height: 1.45;
  }

  .flow-list {
    display: grid;
    margin-top: var(--space-xl);
    border-top: 1px solid var(--border-light);
  }

  .flow-row {
    display: grid;
    grid-template-columns: 2.25rem minmax(0, 1fr);
    gap: var(--space-md);
    align-items: start;
    padding: var(--space-md) 0;
    border-bottom: 1px solid var(--border-light);
  }

  .flow-row.active .flow-mark,
  .flow-row.done .flow-mark {
    border-color: color-mix(in srgb, var(--sunset) 36%, var(--border-light));
    background: color-mix(in srgb, var(--sunset) 10%, transparent);
  }

  .flow-row.done .flow-mark::after {
    content: '';
    width: 0.4rem;
    height: 0.7rem;
    border: solid currentColor;
    border-width: 0 1.5px 1.5px 0;
    transform: rotate(45deg);
  }

  .flow-row.done .flow-mark {
    color: var(--success, #2e7d5b);
    font-size: 0;
  }

  .flow-mark {
    display: inline-grid;
    width: 2.25rem;
    height: 2.25rem;
    place-items: center;
    border: 1px solid var(--border-light);
    border-radius: var(--lumen-r-pill);
    color: var(--sunset);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.04em;
  }

  .setup-pane {
    margin-top: var(--space-xl);
    padding-top: var(--space-lg);
    border-top: 1px solid var(--border-light);
  }

  .setup-pane h2 {
    max-width: 22ch;
    font-size: clamp(1.8rem, 4.5vw, 3rem);
    line-height: 1;
  }

  .setup-pane p {
    max-width: 44rem;
    margin: var(--space-sm) 0 0;
    color: var(--text-secondary);
    font-size: var(--text-body);
    line-height: 1.52;
  }

  .step-label {
    margin: 0 0 var(--space-sm) !important;
    font-family: var(--font-mono);
    font-size: var(--text-caption) !important;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--sunset) !important;
  }

  .phrase-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.55rem;
    margin-top: var(--space-lg);
  }

  .phrase-grid span {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.7rem 0.75rem;
    border: 1px solid var(--border-light);
    border-radius: var(--lumen-r-sm);
    background: color-mix(in srgb, var(--paper, var(--bg)) 74%, transparent);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: var(--text-small);
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .phrase-grid strong {
    flex: 0 0 auto;
    color: var(--text-light);
    font-size: var(--text-caption);
    font-weight: 600;
  }

  .check-row {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    margin-top: var(--space-md);
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.5;
    cursor: pointer;
  }

  .check-row input {
    width: 1.1rem;
    height: 1.1rem;
    margin-top: 0.1rem;
    accent-color: var(--sunset);
  }

  .button-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.7rem;
    margin-top: var(--space-lg);
  }

  .review-list {
    display: grid;
    margin-top: var(--space-lg);
    border-top: 1px solid var(--border-light);
  }

  .review-list p {
    max-width: none;
    display: flex;
    justify-content: space-between;
    gap: var(--space-md);
    margin: 0;
    padding: var(--space-sm) 0;
    border-bottom: 1px solid var(--border-light);
    font-size: var(--text-small);
  }

  .review-list span {
    color: var(--text-light);
  }

  .review-list strong {
    color: var(--text);
    font-weight: 650;
    text-align: right;
  }

  h2 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: var(--text-subhead);
    letter-spacing: 0;
  }

  .flow-row p,
  .fineprint {
    margin: 0.2rem 0 0;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.55;
  }

  form {
    margin-top: var(--space-lg);
  }

  .hidden-setup-form {
    display: none;
  }

  button,
  .action {
    min-height: var(--touch-min, 44px);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 1.05rem;
    border: 1px solid var(--sunset);
    border-radius: var(--lumen-r-pill);
    background: var(--sunset);
    color: #fff;
    font: inherit;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    text-decoration: none;
    cursor: pointer;
    transition:
      transform var(--sg-fast, 120ms) ease,
      border-color var(--sg-fast, 120ms) ease,
      background var(--sg-fast, 120ms) ease;
  }

  .ghost {
    background: transparent;
    color: var(--text);
    border-color: var(--border-light);
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.68;
    background: transparent;
    color: var(--text-light);
    border-color: var(--border-light);
  }

  button:not(:disabled):hover,
  .action:hover {
    transform: translateY(-1px);
  }

  button:focus-visible,
  .action:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--sunset) 42%, transparent);
    outline-offset: 3px;
  }

  .status {
    margin: var(--space-lg) 0 0;
    padding: var(--space-sm) var(--space-md);
    border: 1px solid var(--border-light);
    border-radius: var(--lumen-r-sm);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .error {
    color: var(--danger, #b43f2a);
  }

  .warning {
    color: var(--sunset);
  }

  .progress {
    color: var(--text-secondary);
  }

  .fineprint {
    max-width: 44rem;
  }

  @media (max-width: 640px) {
    h1 {
      max-width: 13ch;
    }

    .flow-row {
      grid-template-columns: 1fr;
      gap: var(--space-sm);
    }

    .phrase-grid {
      grid-template-columns: 1fr;
    }

    .review-list p {
      display: grid;
      gap: 0.25rem;
    }

    .review-list strong {
      text-align: left;
    }
  }
</style>
