<script lang="ts">
  import type { ActionData, PageData } from './$types';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  function formatDate(value: string | null): string {
    if (!value) return 'unknown';
    const numeric = Number(value);
    const date = Number.isFinite(numeric)
      ? new Date(numeric > 1_000_000_000_000 ? numeric : numeric * 1000)
      : new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  function surfaceLabel(value: string | null): string {
    switch (value) {
      case 'pwa':
        return 'PWA';
      case 'mobile_web':
        return 'Mobile browser';
      case 'desktop_web':
        return 'Desktop browser';
      case 'web':
        return 'Web';
      default:
        return 'Browser';
    }
  }
</script>

<svelte:head>
  <title>Access · Shippie</title>
</svelte:head>

<main class="access-page wrap">
  <PageHeader
    eyebrow="You"
    title="Access"
  >
    {#snippet actions()}
      <Button variant="secondary" size="sm" href="/you">← You</Button>
    {/snippet}
  </PageHeader>

  <p class="lede">Browsers, PWAs, and CLI tokens for <strong>{data.userEmail}</strong>.</p>

  <div class="head-actions">
    <Button variant="primary" size="sm" href="/auth/receive?return_to=%2Fyou%2Faccess">Add device</Button>
    <Button variant="secondary" size="sm" href="/auth/continue?return_to=%2Fyou%2Faccess">Approve a code</Button>
  </div>

  {#if form?.error}
    <p class="form-error" role="alert">{form.error}</p>
  {/if}
  {#if form?.ok}
    <p class="form-ok" role="status">Access updated.</p>
  {/if}

  <div class="sections">
    <Section eyebrow="Web sessions">
      {#snippet action()}
        <span class="count-badge">{data.sessions.length}</span>
      {/snippet}
      {#snippet children()}
        {#if data.sessions.length === 0}
          <EmptyState title="No active sessions." body="Add a device to keep access nearby." />
        {:else}
          <div class="artifact-list">
            {#each data.sessions as session (session.id)}
              <ArtifactRow
                name={session.client_name ?? 'Shippie browser'}
                kind={session.id === data.currentSessionId ? 'live' : 'neutral'}
                meta="{surfaceLabel(session.client_surface)} · {formatDate(session.last_seen_at)}"
                placard="exp {formatDate(session.expires_at)}"
              >
                {#snippet actions()}
                  {#if session.id === data.currentSessionId}
                    <Chip kind="live">Current</Chip>
                  {/if}
                  <form method="POST" action="?/revokeSession">
                    <input type="hidden" name="session_id" value={session.id} />
                    <Button variant={session.id === data.currentSessionId ? 'danger' : 'secondary'} size="sm" type="submit">
                      {session.id === data.currentSessionId ? 'Sign out here' : 'Revoke'}
                    </Button>
                  </form>
                {/snippet}
              </ArtifactRow>
            {/each}
          </div>
        {/if}
      {/snippet}
    </Section>

    <Section eyebrow="CLI tokens">
      {#snippet action()}
        <span class="count-badge">{data.cliTokens.length}</span>
      {/snippet}
      {#snippet children()}
        {#if data.cliTokens.length === 0}
          <EmptyState title="No active CLI tokens." body="Create one from the CLI when needed." />
        {:else}
          <div class="artifact-list">
            {#each data.cliTokens as token (token.id)}
              <ArtifactRow
                name={token.client_name}
                kind="neutral"
                meta="Last used {formatDate(token.last_used_at)}"
                placard={token.expires_at ? `exp ${formatDate(token.expires_at)}` : 'no expiry'}
              >
                {#snippet actions()}
                  <form method="POST" action="?/revokeCli">
                    <input type="hidden" name="token_id" value={token.id} />
                    <Button variant="secondary" size="sm" type="submit">Revoke</Button>
                  </form>
                {/snippet}
              </ArtifactRow>
            {/each}
          </div>
        {/if}
      {/snippet}
    </Section>
  </div>
</main>

<style>
  .access-page {
    min-height: 100dvh;
    padding-top: calc(var(--safe-top, 0px) + var(--space-lg));
    padding-bottom: calc(var(--safe-bottom, 0px) + var(--space-3xl));
  }

  .lede {
    margin: var(--space-sm) 0 var(--space-md);
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .head-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm);
    margin-bottom: var(--space-xl);
  }

  .form-error,
  .form-ok {
    padding: var(--space-sm) var(--space-md);
    border: 1px solid;
    margin-bottom: var(--space-md);
    font-size: var(--text-small);
    border-radius: var(--lumen-r-sm);
  }

  .form-error {
    color: var(--lumen-rust);
    border-color: rgba(212, 69, 46, 0.4);
    background: rgba(212, 69, 46, 0.06);
  }

  .form-ok {
    color: var(--lumen-sage);
    border-color: rgba(168, 196, 145, 0.4);
    background: rgba(168, 196, 145, 0.06);
  }

  .sections {
    display: grid;
    gap: var(--space-2xl);
  }

  .count-badge {
    font-family: var(--lumen-mono);
    font-size: 10px;
    letter-spacing: 0.12em;
    color: var(--lumen-tan);
  }

  .artifact-list {
    display: grid;
    gap: 2px;
  }

  .artifact-list form {
    display: contents;
  }
</style>
