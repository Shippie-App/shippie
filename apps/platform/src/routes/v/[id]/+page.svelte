<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { Vault } from '@shippie/vault';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  type Status = 'working' | 'done' | 'error';

  let status = $state<Status>('working');
  let errorMessage = $state('');

  onMount(async () => {
    const transferId = data.id;
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    const key = params.get('k');

    if (!key) {
      errorMessage = 'This link is missing its key.';
      status = 'error';
      return;
    }

    try {
      await Vault.redeemTransfer(transferId, key);
      status = 'done';
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('expired') || msg.includes('already used')) {
        errorMessage =
          'This link has expired or was already used — ask your other device for a fresh one.';
      } else {
        errorMessage = "Something went wrong. Check your connection and try again.";
      }
      status = 'error';
    }
  });
</script>

<svelte:head>
  <title>Sign in · Shippie</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="redeem">
  <div class="card">
    {#if status === 'working'}
      <p class="eyebrow">Device transfer</p>
      <p class="message">Bringing your apps over…</p>
      <span class="dots" aria-label="Loading">
        <span></span><span></span><span></span>
      </span>
    {:else if status === 'done'}
      <p class="eyebrow">Device transfer</p>
      <h1 class="check">✓ You're signed in</h1>
      <p class="message">Your apps and data are ready on this device.</p>
      <button class="primary" onclick={() => goto('/apps')}>Open your apps</button>
    {:else}
      <p class="eyebrow">Device transfer</p>
      <h1 class="heading">Sign in failed</h1>
      <p class="message error-text">{errorMessage}</p>
      <p class="hint">Try again on your other device.</p>
    {/if}
  </div>
</main>

<style>
  .redeem {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    background: var(--bg, #0f0e0c);
  }

  .card {
    width: min(400px, 100%);
    display: grid;
    gap: 0.85rem;
    padding: 2rem 1.75rem;
    border: 1px solid var(--border-light, #2a2722);
    border-radius: var(--sg-r-card, 12px);
    background: var(--matte-fill, #151310);
  }

  .eyebrow {
    margin: 0;
    font-size: var(--text-caption, 0.72rem);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-dim, #8a847a);
  }

  h1,
  .heading,
  .check {
    margin: 0;
    font-size: var(--text-title, 1.4rem);
    line-height: 1.25;
  }

  .check {
    color: var(--success, #4caf50);
  }

  .message {
    margin: 0;
    color: var(--ink-body, #ccc8c0);
    line-height: 1.5;
  }

  .error-text {
    color: var(--danger, #c0563a);
  }

  .hint {
    margin: 0;
    font-size: var(--text-caption, 0.72rem);
    color: var(--ink-dim, #8a847a);
  }

  .primary {
    align-self: start;
    min-height: var(--touch-min, 44px);
    padding: 0 1.25rem;
    border: 1px solid var(--sunset, #d4632a);
    border-radius: var(--sg-r-btn, 8px);
    background: var(--sunset, #d4632a);
    color: var(--sg-sunset-ink, #fff);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
  }

  .primary:hover {
    opacity: 0.88;
  }

  /* Animated loading dots */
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
    background: var(--ink-dim, #8a847a);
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
</style>
