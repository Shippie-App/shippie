<script lang="ts">
  import RecoverySheet from './RecoverySheet.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  type RecoveryAction = 'add-device' | 'move-phone' | 'recovery-card' | 'restore';

  interface Props {
    installedAppsCount: number;
    totalRows: number;
    onRecoveryAction: (action: RecoveryAction) => void;
    recoveryStatus: string;
  }

  const {
    installedAppsCount,
    totalRows,
    onRecoveryAction,
    recoveryStatus,
  }: Props = $props();

  let sheetOpen = $state(false);

  function pick(action: RecoveryAction) {
    sheetOpen = false;
    onRecoveryAction(action);
  }

  const deviceSummary = $derived(
    `This device has ${installedAppsCount} app${installedAppsCount === 1 ? '' : 's'} and ${totalRows} local item${totalRows === 1 ? '' : 's'}. Shippie can count them, not read them.`,
  );

  const moveOptions: Array<{ action: RecoveryAction; label: string; meta: string }> = [
    { action: 'move-phone', label: 'Move to a new phone', meta: 'Pass your apps and data to another device.' },
    { action: 'restore', label: 'Restore a backup', meta: 'Bring back an encrypted copy you saved.' },
    { action: 'recovery-card', label: 'Recovery card', meta: 'Keep a paper fallback for later.' },
  ];
</script>

<Section eyebrow="Move" index="01">
  {#snippet children()}
    <p class="section-title">Use this when you get a new phone, set up another device, or restore a backup.</p>

    <Button variant="primary" onclick={() => (sheetOpen = true)}>
      Move or recover →
    </Button>

    <div class="move-list" aria-label="Move and recovery options">
      {#each moveOptions as opt (opt.action)}
        <ArtifactRow
          name={opt.label}
          kind="neutral"
          meta={opt.meta}
        />
      {/each}
    </div>

    <p class="device-summary">{deviceSummary}</p>

    {#if recoveryStatus}
      <p class="status" role="status">{recoveryStatus}</p>
    {/if}
  {/snippet}
</Section>

<RecoverySheet open={sheetOpen} onPick={pick} onClose={() => (sheetOpen = false)} />

<style>
  .section-title {
    margin: 0 0 var(--space-md);
    color: var(--text-secondary);
    line-height: 1.55;
    font-size: var(--text-small);
  }

  .move-list {
    display: grid;
    gap: 2px;
    margin-top: var(--space-md);
  }

  .device-summary {
    margin: 0;
    color: var(--lumen-faint);
    font-size: var(--text-small);
    line-height: 1.55;
  }

  .status {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.55;
  }
</style>
