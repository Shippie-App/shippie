<!--
  Minimal per-app Trust Ledger timeline (5A).

  Reads the local Trust Ledger via the host singleton, decrypts the
  last 24h of rows for the requested slug, and renders a read-only
  timeline. No revoke controls (those land in 5B). No cross-app view
  (that's the Trust Center in 5B).

  SSR-safe: the server returns the chrome + slug; the client hydrates
  and reads IDB after mount.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import { getLedger } from '$lib/trust-ledger/host';
  import type { LedgerRow } from '@shippie/trust-ledger';

  const slug = $derived($page.params.slug ?? '');
  let rows = $state<LedgerRow[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let egressVisibility = $state<'full' | 'bridge-only' | 'unknown'>('unknown');

  onMount(async () => {
    try {
      const ledger = await getLedger();
      if (!ledger) {
        error = 'Trust Ledger is unavailable in this environment.';
        loading = false;
        return;
      }
      const since = Date.now() - 24 * 3600 * 1000;
      const result = await ledger.readApp(slug, { since, limit: 500 });
      rows = result;
      const visibility = result.find((r) => r.egress_visibility)?.egress_visibility;
      egressVisibility = visibility ?? 'unknown';
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      loading = false;
    }
  });

  function formatTs(ts: number): string {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function formatBytes(n: number | undefined): string {
    if (!n) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }
</script>

<svelte:head>
  <title>Trust Ledger — {slug} — Shippie</title>
  <meta name="description" content="Per-app activity recorded on this device." />
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="trust-page">
  <header class="trust-header">
    <p class="eyebrow">Trust &amp; access</p>
    <h1>Trust Ledger</h1>
    <p class="trust-slug">{slug}</p>
    <p class="trust-lead">The activity behind this app's Trust &amp; access summary — recorded and encrypted on your device.</p>
    {#if egressVisibility === 'bridge-only'}
      <p class="trust-banner trust-banner--bridge-only">
        This app runs on its own origin. Shippie records what passes through the bridge;
        activity that stays inside the app is not enumerable here.
      </p>
    {/if}
  </header>

  <section class="trust-body">
    <h2>Last 24 hours</h2>

    {#if loading}
      <p class="trust-empty">Reading the local ledger…</p>
    {:else if error}
      <p class="trust-empty trust-empty--error">{error}</p>
    {:else if rows.length === 0}
      <p class="trust-empty">No activity recorded for {slug} in the last 24 hours.</p>
    {:else}
      <ol class="trust-list">
        {#each rows as row (row.id)}
          <li class="trust-row trust-row--{row.outcome}">
            <span class="trust-ts">{formatTs(row.ts)}</span>
            <span class="trust-summary">{row.summary}</span>
            {#if row.target_host}
              <span class="trust-host">{row.target_host}</span>
            {/if}
            {#if row.bytes_in || row.bytes_out}
              <span class="trust-bytes">
                {#if row.bytes_out}↑ {formatBytes(row.bytes_out)}{/if}
                {#if row.bytes_in}↓ {formatBytes(row.bytes_in)}{/if}
              </span>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}
  </section>

  <footer class="trust-footer">
    <p>This ledger lives on your device and is encrypted with a key derived from your Vault.</p>
  </footer>
</main>

<style>
  .trust-page {
    max-width: 720px;
    margin: 0 auto;
    padding: calc(var(--safe-top, 0px) + var(--space-2xl)) clamp(1rem, 5vw, 2rem)
      calc(var(--safe-bottom, 0px) + var(--space-3xl));
    color: var(--text);
    overflow-x: clip;
  }

  .trust-header {
    display: grid;
    gap: var(--space-sm);
    margin-bottom: var(--space-xl);
  }

  .eyebrow {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--sunset);
  }

  .trust-header h1 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: clamp(3.2rem, 10vw, 5.8rem);
    line-height: 0.92;
    letter-spacing: 0;
  }

  .trust-slug {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-small);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }

  .trust-lead {
    margin: 0;
    max-width: 56ch;
    font-size: var(--text-small);
    line-height: 1.55;
    color: var(--text-secondary);
  }

  .trust-banner {
    margin: var(--space-xs) 0 0;
    padding: var(--space-sm) var(--space-md);
    border-radius: var(--lumen-r-sm);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .trust-banner--bridge-only {
    background: var(--surface);
    border: 1px solid var(--border-light);
    color: var(--text-secondary);
  }

  .trust-body {
    padding-top: var(--space-lg);
    border-top: 1px solid var(--border-light);
  }

  .trust-body h2 {
    margin: 0 0 var(--space-sm);
    font-family: var(--font-heading);
    font-size: var(--text-subhead);
    font-weight: 500;
    letter-spacing: 0;
    color: var(--text);
  }

  .trust-empty {
    margin: 0;
    color: var(--text-secondary);
  }

  .trust-empty--error {
    color: var(--danger, #b43f2a);
  }

  .trust-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border-light);
  }

  .trust-row {
    min-width: 0;
    display: grid;
    grid-template-columns: 3.5rem 1fr auto auto;
    gap: var(--space-sm);
    padding: var(--space-sm) 0;
    border-bottom: 1px solid var(--border-light);
    font-size: var(--text-small);
    align-items: baseline;
  }

  .trust-row--denied {
    color: var(--danger, #b43f2a);
  }

  .trust-row--fail-closed {
    color: var(--danger, #b43f2a);
  }

  .trust-ts {
    font-family: var(--font-mono);
    color: var(--text-secondary);
  }

  .trust-summary {
    word-break: break-word;
  }

  .trust-host {
    font-family: var(--font-mono);
    font-size: var(--text-small);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }

  .trust-bytes {
    font-family: var(--font-mono);
    font-size: var(--text-small);
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .trust-footer {
    margin-top: var(--space-xl);
    padding-top: var(--space-lg);
    border-top: 1px solid var(--border-light);
    font-size: var(--text-small);
    color: var(--text-secondary);
  }

  .trust-footer p {
    margin: 0;
  }

  @media (max-width: 640px) {
    .trust-row {
      grid-template-columns: 3.5rem minmax(0, 1fr);
      align-items: start;
    }

    .trust-host,
    .trust-bytes {
      grid-column: 2;
    }
  }
</style>
