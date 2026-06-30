<script lang="ts">
  import { onMount } from 'svelte';
  import { replaceState } from '$app/navigation';
  import type { ContainerApp, LocalRow } from '$lib/container/state';
  import type { AppReceipt } from '@shippie/app-package-contract';
  import DevicesPane from './DevicesPane.svelte';
  import AppsPane from './AppsPane.svelte';
  import BackupPane from './BackupPane.svelte';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Segmented from '$lib/components/ui/Segmented.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  type RecoveryAction = 'add-device' | 'move-phone' | 'recovery-card' | 'restore';
  type Pane = 'devices' | 'apps' | 'backup';

  interface Props {
    installedAppsCount: number;
    totalRows: number;
    triggerAppName: string | null;
    onDismissTrigger: () => void;
    onRecoveryAction: (action: RecoveryAction) => void;
    recoveryStatus: string;
    installedApps: ContainerApp[];
    receiptsByApp: Record<string, AppReceipt>;
    rowsByApp: Record<string, LocalRow[]>;
    recoveredReceipts: Array<{ appId: string; receipt: AppReceipt }>;
    onOpenApp: (id: string) => void;
    onClearData: (id: string) => void;
    onUninstall: (id: string) => void;
    onImportPackageForReceipt: (appId: string) => void;
    onForgetRecoveredReceipt: (appId: string) => void;
    onExportReceipts: () => void;
    receiptExport: string;
    dataTrustLine: (app: ContainerApp) => string;
    backupPassphrase: string;
    backupError: string;
    backupExport: string;
    onCreateBackup: () => void;
    restorePayload: string;
    restorePassphrase: string;
    restoreStatus: string;
    onRestore: () => void;
  }

  let {
    installedAppsCount,
    totalRows,
    triggerAppName,
    onDismissTrigger,
    onRecoveryAction,
    recoveryStatus,
    installedApps,
    receiptsByApp,
    rowsByApp,
    recoveredReceipts,
    onOpenApp,
    onClearData,
    onUninstall,
    onImportPackageForReceipt,
    onForgetRecoveredReceipt,
    onExportReceipts,
    receiptExport,
    dataTrustLine,
    backupPassphrase = $bindable(),
    backupError,
    backupExport,
    onCreateBackup,
    restorePayload = $bindable(),
    restorePassphrase = $bindable(),
    restoreStatus,
    onRestore,
  }: Props = $props();

  let pane = $state<Pane>('apps');
  const appWord = $derived(installedAppsCount === 1 ? 'app' : 'apps');
  const itemSummary = $derived(
    totalRows === 0
      ? 'none yet'
      : `${totalRows} local item${totalRows === 1 ? '' : 's'}`,
  );
  const privacySummary = $derived(
    backupExport
      ? 'encrypted file ready'
      : 'manual file',
  );
  const backupState = $derived(backupExport ? 'Ready' : 'Manual');
  const restoredCount = $derived(recoveredReceipts.length);

  const paneOptions = [
    { value: 'apps', label: `Apps` },
    { value: 'devices', label: 'Move' },
    { value: 'backup', label: 'Export' },
  ];

  onMount(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const requested = url.searchParams.get('pane');
    if (requested === 'tools') {
      // Legacy URL param — the pane was historically named 'tools'.
      pane = 'apps';
    } else if (requested === 'move') {
      pane = 'devices';
    } else if (requested === 'devices' || requested === 'apps' || requested === 'backup') {
      pane = requested;
    }
  });

  function pickPane(next: string) {
    pane = next as Pane;
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('pane', next);
    replaceState(url, {});
  }
</script>

<div class="your-data-tab">
  <PageHeader eyebrow="Shippie" title="Your data" rule={false} />
  <p class="lede">Review what stays on this device. Use your Shippie phrase for backup and sync; export a file when you need a manual copy.</p>

  <div class="data-overview" aria-label="Data summary">
    <div>
      <span>Apps</span>
      <strong>{installedAppsCount}</strong>
      <small>{appWord}</small>
    </div>
    <div>
      <span>Items</span>
      <strong>{totalRows}</strong>
      <small>{itemSummary}</small>
    </div>
    <div>
      <span>Export</span>
      <strong>{backupState}</strong>
      <small>{privacySummary}</small>
    </div>
    <div>
      <span>Restored</span>
      <strong>{restoredCount}</strong>
      <small>waiting receipts</small>
    </div>
  </div>

  {#if triggerAppName}
    <div class="data-trigger" role="status">
      <span><strong>{triggerAppName}</strong> opened this view. Review its local data from Apps below.</span>
      <Button variant="ghost" size="sm" onclick={onDismissTrigger}>Close</Button>
    </div>
  {/if}

  <div class="tab-bar">
    <Segmented options={paneOptions} value={pane} onChange={pickPane} />
  </div>

  <div class="pane">
    {#if pane === 'apps'}
      <AppsPane
        {installedApps}
        {receiptsByApp}
        {rowsByApp}
        {recoveredReceipts}
        {onOpenApp}
        {onClearData}
        {onUninstall}
        {onImportPackageForReceipt}
        {onForgetRecoveredReceipt}
        {dataTrustLine}
      />
    {:else if pane === 'devices'}
      <DevicesPane
        {installedAppsCount}
        {totalRows}
        {onRecoveryAction}
        {recoveryStatus}
      />
    {:else}
      <BackupPane
        bind:backupPassphrase
        {backupError}
        {backupExport}
        {onCreateBackup}
        bind:restorePayload
        bind:restorePassphrase
        {restoreStatus}
        {onRestore}
        {onExportReceipts}
        {receiptExport}
      />
    {/if}
  </div>
</div>

<style>
  .your-data-tab {
    display: grid;
    gap: clamp(0.9rem, 1.8vw, 1.25rem);
    padding-bottom: env(safe-area-inset-bottom);
  }

  .lede {
    margin: 0;
    color: var(--text-secondary);
    line-height: 1.55;
    font-size: var(--text-small);
  }

  .data-overview {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0;
    border-top: 1px solid var(--lumen-rule);
    border-bottom: 1px solid var(--lumen-rule);
  }

  .data-overview > div {
    min-width: 0;
    display: grid;
    gap: 0.25rem;
    padding: clamp(0.75rem, 1.5vw, 1rem) clamp(0.65rem, 1.4vw, 1rem);
  }

  .data-overview > div + div {
    border-left: 1px solid var(--lumen-rule);
  }

  .data-overview span,
  .data-overview small {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--lumen-faint);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .data-overview strong {
    min-width: 0;
    color: var(--lumen-cream);
    font-family: var(--lumen-serif);
    font-size: clamp(1.45rem, 2.8vw, 2rem);
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.02em;
  }

  .data-trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-md);
    padding: var(--space-md);
    border: 1px solid var(--lumen-sunset);
    border-radius: var(--lumen-r-md);
    background: rgba(232, 96, 60, 0.06);
    color: var(--lumen-cream);
    font-size: var(--text-small);
  }

  .tab-bar {
    position: sticky;
    top: 0;
    z-index: 5;
    padding: 0.25rem 0;
    background: var(--bg);
  }

  .pane {
    display: grid;
    gap: var(--space-md);
  }

  .pane :global(.section) {
    padding-block: 0;
  }

  @media (max-width: 640px) {
    .data-overview {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .data-overview > div:nth-child(odd) {
      border-left: 0;
    }

    .data-overview > div:nth-child(n + 3) {
      border-top: 1px solid var(--lumen-rule);
    }

    .tab-bar {
      top: calc(var(--safe-top) + 62px);
    }
  }
</style>
