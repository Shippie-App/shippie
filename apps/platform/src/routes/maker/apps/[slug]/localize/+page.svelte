<script lang="ts" module>
  function describeTransform(name: string): string {
    switch (name) {
      case 'supabase-basic-queries':
        return 'Replace Supabase client CRUD calls with shippie.local.db.* — your tables become local SQLite, no server.';
      case 'supabase-storage-to-local-files':
        return 'Replace Supabase Storage uploads with shippie.local.files.* — photos stay on the device.';
      case 'authjs-to-local-identity':
        return 'Strip Auth.js / NextAuth and use Shippie Local Identity — one user per device, no login flow.';
      default:
        return 'Source-migration transform — review the diff before applying.';
    }
  }
</script>

<script lang="ts">
  import type { PageProps } from './$types';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>Localize — Shippie</title>
</svelte:head>

<PageHeader eyebrow="Maker" crumb={data.app?.slug} title="Localize" />

{#if !data.deploy}
  <Section eyebrow="Status">
    <EmptyState
      title="No deploys yet"
      body="Push your code first; localize offers appear after the next deploy report."
    />
  </Section>
{:else if data.kind?.public === 'local'}
  <Section eyebrow="Status">
    <div class="card success">
      <h3>Already local</h3>
      <p>Shippie classified this app as <strong>{data.kind.public}</strong>. Nothing to change.</p>
    </div>
  </Section>
{:else if data.offers.length === 0}
  <Section eyebrow="Status">
    <EmptyState
      title="No localize offers found"
      body="Shippie classified this app as {data.kind?.public ?? 'connected'}, but couldn't detect a Supabase / Firebase / Auth.js pattern it can transform."
    >
      {#snippet actions()}
        <p class="caveat">
          We currently support: Supabase basic CRUD, Supabase Storage, Auth.js / NextAuth sessions.
          Firebase Firestore + more land later.
        </p>
      {/snippet}
    </EmptyState>
  </Section>
{:else}
  <Section eyebrow="Transformations">
    <p class="intro">
      Shippie detected {data.offers.length} transformation{data.offers.length === 1 ? '' : 's'} that
      would move this app onto Shippie primitives. Review the diff before applying.
    </p>

    <div class="offers">
      {#each data.offers as offer}
        <article class="card offer">
          <header class="offer-head">
            <h3>{offer.transform}</h3>
            <span class="counts">
              {offer.fileChangeCount} file{offer.fileChangeCount === 1 ? '' : 's'} modified ·
              {offer.newFileCount} new
            </span>
          </header>

          <p class="effect">{describeTransform(offer.transform)}</p>

          {#if offer.sampleFiles.length > 0}
            <div class="sample">
              <p>Sample files:</p>
              <ul>
                {#each offer.sampleFiles as file}<li><code>{file}</code></li>{/each}
              </ul>
            </div>
          {/if}

          {#if offer.warnings.length > 0}
            <div class="warnings">
              <p>Notes:</p>
              <ul>
                {#each offer.warnings as w}<li>{w}</li>{/each}
              </ul>
            </div>
          {/if}

          <div class="actions">
            <Button variant="ghost" disabled>Diff preview unavailable</Button>
            <Button variant="primary" disabled>Manual review required</Button>
          </div>
          <p class="caveat">
            This launch view is preview-only. Rebuild the app locally after reviewing the suggested changes.
          </p>
        </article>
      {/each}
    </div>
  </Section>
{/if}

<style>
  .card {
    background: var(--surface);
    border: 1px solid var(--border-light);
    border-radius: var(--sg-r-md);
    padding: 1.25rem 1.5rem;
  }
  .card h3 {
    margin: 0 0 0.5rem 0;
  }
  .success {
    border-color: rgba(61, 139, 92, 0.3);
    background: rgba(61, 139, 92, 0.04);
  }
  .success p {
    margin: 0.25rem 0;
  }
  .intro {
    color: var(--text-secondary);
    margin: 0 0 var(--space-md);
  }
  .offers {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .offer-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 0.5rem;
  }
  .offer-head h3 {
    font-family: var(--font-mono);
    font-size: var(--text-body);
    margin: 0;
  }
  .counts {
    font-size: var(--text-small);
    color: var(--text-light);
  }
  .effect {
    color: var(--text-secondary);
    margin: 0.5rem 0;
  }
  .sample, .warnings {
    margin-top: 0.75rem;
    font-size: var(--text-body);
  }
  .sample p, .warnings p {
    margin: 0 0 0.25rem 0;
    color: var(--text-secondary);
  }
  .sample ul, .warnings ul {
    margin: 0;
    padding-left: 1.25rem;
    color: var(--text-light);
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  .caveat {
    margin-top: 0.5rem;
    font-size: var(--text-small);
    color: var(--text-light);
    font-style: italic;
  }
</style>
