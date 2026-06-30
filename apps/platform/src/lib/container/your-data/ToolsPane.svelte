<script lang="ts">
  import type { ContainerApp, LocalRow } from '$lib/container/state';
  import type { AppReceipt } from '@shippie/app-package-contract';
  import AppDataSheet from './AppDataSheet.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Field from '$lib/components/ui/Field.svelte';
  import Input from '$lib/components/ui/Input.svelte';

  interface Props {
    installedApps: ContainerApp[];
    receiptsByApp: Record<string, AppReceipt>;
    rowsByApp: Record<string, LocalRow[]>;
    recoveredReceipts: Array<{ appId: string; receipt: AppReceipt }>;
    onOpenApp: (id: string) => void;
    onClearData: (id: string) => void;
    onUninstall: (id: string) => void;
    onImportPackageForReceipt: (appId: string) => void;
    onForgetRecoveredReceipt: (appId: string) => void;
    dataTrustLine: (app: ContainerApp) => string;
  }

  const {
    installedApps,
    receiptsByApp,
    rowsByApp,
    recoveredReceipts,
    onOpenApp,
    onClearData,
    onUninstall,
    onImportPackageForReceipt,
    onForgetRecoveredReceipt,
    dataTrustLine,
  }: Props = $props();

  let query = $state('');
  let openSheetForApp = $state<string | null>(null);
  const showSearch = $derived(installedApps.length > 5);

  const filteredApps = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return installedApps;
    return installedApps.filter((a) => a.name.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q));
  });

  function rowCount(appId: string): number {
    return rowsByApp[appId]?.length ?? 0;
  }

  function itemLabel(count: number): string {
    if (count === 0) return 'No saved items yet';
    return `${count} local item${count === 1 ? '' : 's'}`;
  }
</script>

<Section eyebrow="Apps" index="01">
  {#snippet action()}
    {#if showSearch}
      <Field>
        {#snippet children()}
          <Input
            type="search"
            bind:value={query}
            placeholder="Search apps…"
            aria-label="Search installed apps"
            style="width: 180px; height: 36px;"
          />
        {/snippet}
      </Field>
    {/if}
  {/snippet}
  {#snippet children()}
    <p class="section-title">Tap an app to see what it keeps, clear its data, or remove it.</p>

    {#if installedApps.length === 0}
      <EmptyState
        title="No apps here yet."
        body="Use Home to add one."
      />
    {:else if filteredApps.length === 0}
      <EmptyState
        title={`No apps match "${query}".`}
      />
    {:else}
      <div class="artifact-list">
        {#each filteredApps as app (app.id)}
          {@const count = rowCount(app.id)}
          <ArtifactRow
            name={app.name}
            kind="neutral"
            meta={itemLabel(count)}
            onOpen={() => (openSheetForApp = app.id)}
          />
        {/each}
      </div>
    {/if}
  {/snippet}
</Section>

{#if recoveredReceipts.length > 0}
  <Section eyebrow="Restored" index="02">
    {#snippet children()}
      <p class="section-title">
        These came back from a backup, but the matching app is not installed here yet.
        Add the app again when you are ready to reconnect it.
      </p>
      <div class="artifact-list">
        {#each recoveredReceipts as item (item.appId)}
          <ArtifactRow
            name={item.receipt.name ?? item.appId}
            kind="expiring"
            meta="v{item.receipt.version} · {rowCount(item.appId)} restored items"
          >
            {#snippet actions()}
              <Button variant="secondary" size="sm" onclick={() => onImportPackageForReceipt(item.appId)}>Add app</Button>
              <Button variant="ghost" size="sm" onclick={() => onForgetRecoveredReceipt(item.appId)}>Forget</Button>
            {/snippet}
          </ArtifactRow>
        {/each}
      </div>
    {/snippet}
  </Section>
{/if}

{#if openSheetForApp}
  {@const app = installedApps.find((a) => a.id === openSheetForApp)}
  {#if app}
    <AppDataSheet
      {app}
      receipt={receiptsByApp[app.id]}
      rows={rowsByApp[app.id] ?? []}
      trustLine={dataTrustLine(app)}
      onOpen={() => onOpenApp(app.id)}
      onClearData={() => onClearData(app.id)}
      onUninstall={() => onUninstall(app.id)}
      onClose={() => (openSheetForApp = null)}
    />
  {/if}
{/if}

<style>
  .section-title {
    margin: 0 0 var(--space-md);
    color: var(--text-secondary);
    line-height: 1.55;
    font-size: var(--text-small);
  }

  .artifact-list {
    display: grid;
    gap: 2px;
  }
</style>
