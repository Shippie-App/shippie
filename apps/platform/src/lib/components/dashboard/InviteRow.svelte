<script lang="ts">
  let { slug, invite }: {
    slug: string;
    invite: {
      id: string;
      token: string;
      kind: string;
      maxUses: number | null;
      usedCount: number;
      expiresAt: string | null;
    };
  } = $props();

  let busy = $state(false);
  let revoked = $state(false);
  let error = $state<string | null>(null);
  let confirmingRevoke = $state(false);
  let confirmTimer: number | undefined;

  async function revoke() {
    if (!confirmingRevoke) {
      confirmingRevoke = true;
      error = null;
      if (confirmTimer) window.clearTimeout(confirmTimer);
      confirmTimer = window.setTimeout(() => {
        confirmingRevoke = false;
        confirmTimer = undefined;
      }, 7000);
      return;
    }

    if (confirmTimer) window.clearTimeout(confirmTimer);
    confirmTimer = undefined;
    confirmingRevoke = false;
    busy = true;
    error = null;
    const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/invites/${invite.id}`, {
      method: 'DELETE',
    });
    busy = false;
    if (res.ok) {
      revoked = true;
    } else {
      error = 'Failed to revoke';
    }
  }

  const inviteUrl = $derived(`/invite/${invite.token}`);
</script>

{#if !revoked}
  <div class="row">
    <span class="kind">{invite.kind}</span>
    <a href={inviteUrl} class="url">{inviteUrl}</a>
    <span class="meta">
      {invite.usedCount}{#if invite.maxUses != null}/{invite.maxUses}{/if} used
      {#if invite.expiresAt} · expires {new Date(invite.expiresAt).toLocaleDateString()}{/if}
    </span>
    <button onclick={revoke} disabled={busy}>{busy ? 'Revoking…' : confirmingRevoke ? 'Tap again' : 'Revoke'}</button>
    {#if error}<span class="error">{error}</span>{/if}
    {#if confirmingRevoke}<span class="warning" role="status">Revokes immediately.</span>{/if}
  </div>
{/if}

<style>
  .row {
    display: grid;
    grid-template-columns: auto 1fr auto auto;
    gap: 0.75rem;
    align-items: center;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    font-size: var(--text-small);
  }
  .kind { font-family: ui-monospace, monospace; font-size: var(--text-caption); padding: 2px 8px; background: rgba(255,255,255,0.06); border-radius: var(--r-row, 11px); }
  .url { font-family: ui-monospace, monospace; color: var(--sunset); text-decoration: none; }
  .url:hover { text-decoration: underline; }
  .meta { color: var(--text-secondary); font-family: ui-monospace, monospace; font-size: var(--text-caption); }
  button { background: transparent; border: 1px solid var(--border-light); color: inherit; padding: 4px 12px; border-radius: var(--r-row, 11px); cursor: pointer; font-size: var(--text-caption); }
  .error { color: var(--danger); font-size: var(--text-caption); }
  .warning { color: var(--danger); font-size: var(--text-caption); grid-column: 1 / -1; }
</style>
