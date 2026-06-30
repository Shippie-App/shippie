<script lang="ts">
  import { Vault, validateMnemonic } from '@shippie/vault';

  type Status = 'idle' | 'working' | 'done' | 'error';

  let phrase = $state('');
  let status = $state<Status>('idle');

  // Normalize whitespace: collapse runs of whitespace to single spaces and trim.
  function normalise(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim();
  }

  const normalised = $derived(normalise(phrase));
  const isValid = $derived(normalised.length > 0 && validateMnemonic(normalised));

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!isValid) return;
    status = 'working';
    try {
      await Vault.restore(normalised);
      status = 'done';
    } catch {
      status = 'error';
    }
  }
</script>

<svelte:head>
  <title>Sign in with your phrase · Shippie</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="restore">
  <section class="restore-panel" aria-labelledby="restore-title">
    {#if status === 'idle' || status === 'error'}
      <p class="eyebrow">Recovery phrase</p>
      <h1 id="restore-title" class="heading">Sign in with your phrase</h1>
      <p class="message">Restore this device with your 12-word phrase. Your phrase is checked here, not sent to Shippie.</p>

      <form onsubmit={handleSubmit}>
        <label class="label">
          <span class="visually-hidden">Recovery phrase</span>
          <textarea
            bind:value={phrase}
            oninput={(e) => { phrase = (e.currentTarget as HTMLTextAreaElement).value; }}
            placeholder="Enter your 12-word recovery phrase"
            rows="3"
            autocomplete="off"
            autocapitalize="none"
            spellcheck={false}
            aria-label="Recovery phrase"
            aria-describedby="validity-hint privacy-note"
            class:valid={normalised.length > 0 && isValid}
            class:invalid={normalised.length > 0 && !isValid}
          ></textarea>
        </label>

        {#if normalised.length > 0}
          <p
            id="validity-hint"
            class="validity-hint"
            class:valid={isValid}
            class:invalid={!isValid}
            role="status"
            aria-live="polite"
          >
            {isValid ? 'Valid phrase' : 'Not a valid 12-word phrase yet'}
          </p>
        {:else}
          <span id="validity-hint"></span>
        {/if}

        {#if status === 'error'}
          <p class="error-msg" role="alert">
            That phrase wasn't valid — check the words and spacing.
          </p>
        {/if}

        <button class="primary" type="submit" disabled={!isValid}>
          Sign in
        </button>
      </form>

      <p id="privacy-note" class="privacy">Use this only on a device you trust. You can manage access later in You.</p>
    {:else if status === 'working'}
      <p class="eyebrow">Recovery phrase</p>
      <h1 id="restore-title" class="heading">Signing in</h1>
      <p class="message">Checking the phrase and opening your vault on this device.</p>
      <span class="dots" aria-label="Loading">
        <span></span><span></span><span></span>
      </span>
    {:else}
      <p class="eyebrow">Recovery phrase</p>
      <h1 id="restore-title" class="check">You're signed in</h1>
      <p class="message">Your apps and data will restore as you open them.</p>
      <a class="primary" href="/apps">Open your apps</a>
    {/if}
  </section>
</main>

<style>
  .restore {
    min-height: 100dvh;
    display: grid;
    align-items: center;
    justify-content: center;
    padding: calc(var(--safe-top, 0px) + 1.5rem) max(1.25rem, var(--safe-right, 0px))
      calc(var(--safe-bottom, 0px) + 1.5rem) max(1.25rem, var(--safe-left, 0px));
    background: var(--lumen-canvas, var(--bg, #0f0e0c));
    color: var(--lumen-cream, var(--text));
  }

  .restore-panel {
    width: min(100%, 520px);
    display: grid;
    gap: 0.95rem;
    padding: clamp(1.25rem, 4vw, 2rem) 0;
    border-top: 1px solid var(--line, var(--lumen-rule));
    border-bottom: 1px solid var(--line, var(--lumen-rule));
  }

  .eyebrow {
    margin: 0;
    font-size: var(--text-caption, 0.72rem);
    font-weight: 700;
    color: var(--lumen-sunset, var(--sunset));
  }

  .heading {
    margin: 0;
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: clamp(2rem, 7vw, 3.25rem);
    line-height: 1;
    letter-spacing: 0;
  }

  .check {
    margin: 0;
    font-family: var(--lumen-ui, system-ui, sans-serif);
    font-size: clamp(2rem, 7vw, 3.25rem);
    line-height: 1;
    letter-spacing: 0;
    color: var(--lumen-sage, var(--success));
  }

  .message {
    margin: 0;
    max-width: 36rem;
    color: var(--lumen-tan, var(--text-secondary));
    line-height: 1.5;
  }

  form {
    display: grid;
    gap: 0.75rem;
    margin-top: 0.15rem;
  }

  .label {
    display: block;
  }

  textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    min-height: 112px;
    padding: 0.85rem 0.95rem;
    border: 1px solid color-mix(in srgb, var(--lumen-rule) 82%, transparent);
    border-radius: var(--sg-r-btn, 13px);
    background: var(--matte-fill, #151310);
    color: inherit;
    font: inherit;
    line-height: 1.45;
    transition: border-color 120ms var(--lumen-ease), background 120ms var(--lumen-ease);
  }

  textarea:focus-visible {
    outline: 2px solid var(--lumen-sunset, var(--sunset));
    outline-offset: 2px;
    border-color: var(--lumen-sunset, var(--sunset));
  }

  textarea.valid {
    border-color: var(--lumen-sage, var(--success));
  }

  textarea.invalid {
    border-color: var(--danger, #c0563a);
  }

  .validity-hint {
    margin: 0;
    font-size: var(--text-caption, 0.72rem);
    color: var(--lumen-faint, var(--text-light));
  }

  .validity-hint.valid {
    color: var(--lumen-sage, var(--success));
  }

  .validity-hint.invalid {
    color: var(--danger, #c0563a);
  }

  .error-msg {
    margin: 0;
    font-size: var(--text-caption, 0.72rem);
    color: var(--danger, #c0563a);
  }

  .primary {
    align-self: start;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: var(--touch-min, 44px);
    padding: 0 1rem;
    border: 1px solid var(--lumen-sunset, var(--sunset));
    border-radius: var(--sg-r-btn, 13px);
    background: var(--lumen-sunset, var(--sunset));
    color: var(--lumen-sunset-ink, #1a0f0a);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
    transition: background 120ms var(--lumen-ease), border-color 120ms var(--lumen-ease);
  }

  .primary:hover {
    background: var(--lumen-sunset-hi, var(--sunset-hover));
    border-color: var(--lumen-sunset-hi, var(--sunset-hover));
  }

  .primary:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .privacy {
    margin: 0;
    font-size: var(--text-caption, 0.72rem);
    color: var(--lumen-faint, var(--text-light));
    line-height: 1.5;
  }

  .dots {
    display: flex;
    gap: 0.35rem;
    align-items: center;
  }

  .dots span {
    display: block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--lumen-sunset, var(--sunset));
    animation: pulse 1.2s ease-in-out infinite;
  }

  .dots span:nth-child(2) {
    animation-delay: 0.2s;
  }

  .dots span:nth-child(3) {
    animation-delay: 0.4s;
  }

  @keyframes pulse {
    0%, 80%, 100% { opacity: 0.3; transform: scale(0.85); }
    40% { opacity: 1; transform: scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .dots span {
      animation: none;
      opacity: 1;
    }
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
</style>
