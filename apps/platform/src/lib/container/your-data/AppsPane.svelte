<script lang="ts">
  import type { ContainerApp, LocalRow } from '$lib/container/state';
  import type { AppReceipt } from '@shippie/app-package-contract';
  import AppDataSheet from './AppDataSheet.svelte';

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

  function initials(name: string): string {
    return name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase();
  }

  function rowCount(appId: string): number {
    return rowsByApp[appId]?.length ?? 0;
  }

  function itemLabel(count: number): string {
    if (count === 0) return 'No saved items yet';
    return `${count} local item${count === 1 ? '' : 's'}`;
  }
</script>

<section class="section" aria-labelledby="apps-heading">
  <header>
    <div>
      <p class="mini-label">Apps</p>
      <h3 id="apps-heading">Apps on this device</h3>
      <p class="lede">Tap an app to see what it keeps, clear its data, or remove it.</p>
    </div>
    {#if showSearch}
      <input
        type="search"
        bind:value={query}
        placeholder="Search apps…"
        aria-label="Search installed apps"
      />
    {/if}
  </header>

  {#if installedApps.length === 0}
    <p class="empty">No apps on this device yet. Open one from Apps.</p>
  {:else if filteredApps.length === 0}
    <p class="empty">No apps match "{query}".</p>
  {:else}
    <ul class="rows">
      {#each filteredApps as app (app.id)}
        {@const count = rowCount(app.id)}
        <li>
          <button class="row" onclick={() => (openSheetForApp = app.id)} aria-label={`Review data for ${app.name}`}>
            <span class="icon" style={`--accent:${app.accent}`} aria-hidden="true">{initials(app.name)}</span>
            <span class="meta">
              <span class="name">{app.name}</span>
              <span class="count">{itemLabel(count)}</span>
            </span>
            <span class="chev" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if recoveredReceipts.length > 0}
  <section class="section waiting" aria-labelledby="waiting-heading">
    <header>
      <div>
        <p class="mini-label">Restored</p>
        <h3 id="waiting-heading">Waiting to reconnect</h3>
        <p class="lede">
          These came back from a backup, but the matching app is not installed here yet.
          Add the app again when you are ready to reconnect it.
        </p>
      </div>
    </header>
    <ul class="rows">
      {#each recoveredReceipts as item (item.appId)}
        <li class="row-waiting">
          <span class="meta">
            <span class="name">{item.receipt.name ?? item.appId}</span>
            <span class="count">v{item.receipt.version} · {rowCount(item.appId)} restored items</span>
          </span>
          <span class="waiting-actions">
            <button onclick={() => onImportPackageForReceipt(item.appId)}>Add app</button>
            <button onclick={() => onForgetRecoveredReceipt(item.appId)}>Forget</button>
          </span>
        </li>
      {/each}
    </ul>
  </section>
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
  h3,
  .mini-label,
  p {
    margin: 0;
  }
  .mini-label {
    margin-bottom: 4px;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--text-light);
  }
  .section {
    display: grid;
    gap: var(--space-md);
    padding: 0;
  }
  .section.waiting {
    padding-top: var(--space-md);
    border-top: 1px solid var(--border-light);
  }
  .section header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-sm);
    flex-wrap: wrap;
  }
  h3 {
    font-family: var(--font-heading);
    font-size: var(--text-subhead);
    line-height: 1.1;
  }
  .lede {
    margin-top: 0.35rem;
    color: var(--text-secondary);
    line-height: 1.55;
    font-size: var(--text-small);
  }
  input[type='search'] {
    flex: 1;
    min-width: 180px;
    min-height: var(--touch-min);
    padding: 0 0.75rem;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-pill);
    background: var(--matte-fill);
    color: var(--lumen-cream);
    font: inherit;
    font-size: var(--text-small);
  }
  .empty {
    color: var(--text-secondary);
    font-size: var(--text-small);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0;
    border-top: 1px solid var(--lumen-rule);
  }
  .row {
    width: 100%;
    min-height: 66px;
    padding: 10px 0;
    display: grid;
    grid-template-columns: var(--touch-min) 1fr auto;
    align-items: center;
    gap: 12px;
    border: 0;
    border-bottom: 1px solid var(--lumen-rule);
    background: transparent;
    color: var(--text);
    cursor: pointer;
    font: inherit;
    text-align: left;
    transition:
      color 160ms var(--lumen-ease),
      background 160ms var(--lumen-ease),
      padding-inline 160ms var(--lumen-ease);
  }
  .row:hover {
    padding-inline: 0.45rem;
    background: var(--matte-fill);
    color: var(--lumen-cream);
  }
  .icon {
    width: var(--touch-min);
    height: var(--touch-min);
    display: grid;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--accent, var(--lumen-sage)) 42%, var(--lumen-rule));
    border-radius: var(--lumen-r-md);
    background:
      radial-gradient(circle at 30% 18%, color-mix(in srgb, var(--accent, var(--lumen-sage)) 34%, transparent), transparent 58%),
      rgba(237, 228, 211, 0.035);
    color: var(--lumen-cream);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    font-weight: 700;
  }
  .meta {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .name {
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .count {
    color: var(--text-secondary);
    font-size: var(--text-small);
  }
  .chev {
    color: var(--text-secondary);
    font-size: var(--text-lede);
    line-height: 1;
  }
  .row-waiting {
    padding: 10px 0;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid var(--lumen-rule);
    background: transparent;
    flex-wrap: wrap;
  }
  .waiting-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .waiting-actions button {
    min-height: var(--touch-min);
    padding: 0.45rem 0.7rem;
    border: 1px solid var(--border-light);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
    font: inherit;
  }
  .waiting-actions button:hover {
    background: var(--surface-alt);
    border-color: var(--sunset);
  }
  @media (max-width: 640px) {
    .section header {
      display: grid;
      align-items: stretch;
    }
  }
</style>
