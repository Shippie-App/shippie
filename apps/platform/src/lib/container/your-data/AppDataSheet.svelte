<script lang="ts">
  import type { ContainerApp, LocalRow } from '$lib/container/state';
  import type { AppReceipt } from '@shippie/app-package-contract';
  import KindBadge from '$lib/components/marketplace/KindBadge.svelte';
  import Sheet from '$lib/components/ui/Sheet.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import Button from '$lib/components/ui/Button.svelte';

  interface Props {
    app: ContainerApp;
    receipt: AppReceipt | undefined;
    rows: LocalRow[];
    trustLine: string;
    onOpen: () => void;
    onClearData: () => void;
    onUninstall: () => void;
    onClose: () => void;
  }

  const { app, receipt, rows, trustLine, onOpen, onClearData, onUninstall, onClose }: Props = $props();
</script>

<Sheet open onClose={onClose} label={`${app.name} data`}>
  <header class="sheet-header">
    <h3 class="app-name">{app.name}</h3>
    {#if app.appKind !== 'local'}
      <KindBadge kind={app.appKind} status="estimated" compact />
    {/if}
  </header>
  <p class="item-count">{rows.length} item{rows.length === 1 ? '' : 's'} on this device</p>

  <div class="actions">
	    <Button variant="primary" onclick={() => { onOpen(); onClose(); }}>Open</Button>
	    <Button variant="secondary" onclick={() => { onClearData(); onClose(); }}>Clear data</Button>
    <Button variant="danger" onclick={() => { onUninstall(); onClose(); }}>Remove app</Button>
  </div>

  <Disclosure summary="Technical details">
    <dl class="details">
      <div class="detail-row">
        <dt>Version</dt>
        <dd>{receipt?.version ?? app.version}</dd>
      </div>
      <div class="detail-row">
        <dt>Package hash</dt>
        <dd><code class="code">{app.packageHash.slice(0, 24)}…</code></dd>
      </div>
      <div class="detail-row">
        <dt>Trust</dt>
        <dd>{trustLine}</dd>
      </div>
    </dl>
  </Disclosure>

  <Button variant="secondary" onclick={onClose}>Close</Button>
</Sheet>

<style>
  .sheet-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-sm);
    flex-wrap: wrap;
  }

  .app-name {
    margin: 0;
    font-family: var(--lumen-serif);
    font-size: var(--text-lede);
    color: var(--lumen-cream);
    font-weight: 300;
    letter-spacing: -0.015em;
  }

  .item-count {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
  }

  .actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-sm);
  }

  .actions :global(:last-child) {
    grid-column: 1 / -1;
  }

  .details {
    margin: 0;
    display: grid;
    gap: var(--space-sm);
    font-size: var(--text-small);
  }

  .detail-row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-sm);
    padding-block: 0.35rem;
    border-bottom: 1px solid var(--lumen-rule);
  }

  .detail-row:last-child {
    border-bottom: 0;
  }

  @media (max-width: 420px) {
    .actions {
      grid-template-columns: 1fr;
    }
  }

  dt {
    color: var(--lumen-faint);
    margin: 0;
  }

  dd {
    color: var(--lumen-cream);
    margin: 0;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .code {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
  }
</style>
