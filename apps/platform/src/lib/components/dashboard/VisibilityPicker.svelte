<script lang="ts">
  import { invalidate } from '$app/navigation';
  import { toast } from '$lib/stores/toast';

  type Scope = 'public' | 'unlisted' | 'private' | 'team';

  let { slug, initial, organizationId = null }: { slug: string; initial: Scope; organizationId?: string | null } = $props();

  let scope = $state<Scope>('public');
  let saving = $state(false);
  let error = $state<string | null>(null);

  $effect(() => {
    scope = initial;
  });

  const options = $derived([
    { value: 'public', label: 'Public', blurb: 'Listed in Apps and leaderboards.' },
    { value: 'unlisted', label: 'Unlisted', blurb: 'Anyone with the URL can open. Not listed.' },
    { value: 'private', label: 'Private', blurb: 'Invitees only. Hidden from search.' },
    ...((organizationId || scope === 'team' || initial === 'team')
      ? [{ value: 'team' as const, label: 'Team', blurb: 'Visible to members of the owning team.' }]
      : []),
  ] satisfies Array<{ value: Scope; label: string; blurb: string }>);

  async function onChange(next: Scope) {
    if (next === scope) return;
    error = null;
    saving = true;
    const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/visibility`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        visibility_scope: next,
        ...(next === 'team' && organizationId ? { organization_id: organizationId } : {}),
      }),
    });
    saving = false;
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      error = j.error ?? 'Save failed';
      toast.push({ kind: 'error', message: error });
      return;
    }
    const j = await res.json().catch(() => ({ metadata_synced: true })) as { metadata_synced?: boolean; visibility_scope?: string };
    scope = (j.visibility_scope as typeof scope) ?? next;
    if (j.metadata_synced === false) {
      toast.push({ kind: 'warning', message: `Visibility set to ${next}. May take 30 s to go live.` });
    } else {
      toast.push({ kind: 'success', message: `Visibility set to ${next}.` });
    }
    // In-tab invalidate only — cross-tab marketplace updates would need
    // BroadcastChannel, which conflicts with the iframe-fanout decision
    // recorded in project_open_unification memory. Don't reach for it here.
    void invalidate('app:apps');
  }
</script>

<div class="picker">
  {#each options as opt (opt.value)}
    <label class:active={scope === opt.value}>
      <input
        type="radio"
        name="visibility"
        value={opt.value}
        checked={scope === opt.value}
        disabled={saving}
        onchange={() => onChange(opt.value)}
      />
      <div>
        <strong>{opt.label}</strong>
        <p>{opt.blurb}</p>
      </div>
    </label>
  {/each}
  {#if error}
    <p class="error">{error}</p>
  {/if}
</div>

<style>
  .picker { display: flex; flex-direction: column; gap: 0.5rem; }
  label {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    padding: 0.875rem 1rem;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    cursor: pointer;
  }
  label.active { border-color: var(--sunset); background: rgba(232,96,60,0.04); }
  label p { margin: 2px 0 0 0; font-size: var(--text-small); color: var(--text-secondary); }
  .error { color: var(--danger); font-size: var(--text-small); margin: 0; }
  input[type='radio'] { margin-top: 4px; }
</style>
