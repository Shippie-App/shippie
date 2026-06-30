<script lang="ts">
  import Section from '$lib/components/ui/Section.svelte';
  import Field from '$lib/components/ui/Field.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Segmented from '$lib/components/ui/Segmented.svelte';

  interface Props {
    backupPassphrase: string;
    backupError: string;
    backupExport: string;
    onCreateBackup: () => void;
    restorePayload: string;
    restorePassphrase: string;
    restoreStatus: string;
    onRestore: () => void;
    onExportReceipts: () => void;
    receiptExport: string;
  }

  let {
    backupPassphrase = $bindable(),
    backupError,
    backupExport,
    onCreateBackup,
    restorePayload = $bindable(),
    restorePassphrase = $bindable(),
    restoreStatus,
    onRestore,
    onExportReceipts,
    receiptExport,
  }: Props = $props();

  let mode = $state<'create' | 'restore'>('create');

  const modeOptions = [
    { value: 'create', label: 'Create' },
    { value: 'restore', label: 'Restore' },
  ];

  // Brief in-flight guards so a double-tap can't fire two encrypt/restore
  // passes (which duplicates receipts on restore). The callbacks surface
  // their result via props, so a short lockout covers the tap window
  // without needing to thread completion state back through.
  let creating = $state(false);
  let restoring = $state(false);

  function guardedCreate() {
    if (creating) return;
    creating = true;
    onCreateBackup();
    setTimeout(() => (creating = false), 800);
  }

  function guardedRestore() {
    if (restoring || !restorePayload) return;
    restoring = true;
    onRestore();
    setTimeout(() => (restoring = false), 800);
  }

  function downloadBackup() {
    if (!backupExport) return;
    const blob = new Blob([backupExport], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    a.href = url;
    a.download = `shippie-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function onPickFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      restorePayload = await file.text();
    } catch {
      restorePayload = '';
    }
  }
</script>

<Section eyebrow="Export & restore" index="01">
  {#snippet children()}
    <p class="section-title">Manual encrypted file for this device. For everyday backup and sync, use your Shippie phrase from You.</p>

    <div class="mode-row">
      <Segmented options={modeOptions} value={mode} onChange={(v) => (mode = v as 'create' | 'restore')} />
    </div>

    {#if mode === 'create'}
      <Field label="Passphrase">
        {#snippet children()}
          <Input
            type="password"
            bind:value={backupPassphrase}
            placeholder="Choose a passphrase for this file"
            autocomplete="new-password"
          />
        {/snippet}
      </Field>
      <Button variant="primary" onclick={guardedCreate} disabled={creating}>
        {creating ? 'Encrypting…' : 'Create encrypted file'}
      </Button>
      {#if backupError}
        <p class="error">{backupError}</p>
      {/if}
      {#if backupExport}
        <div class="result sg-glass sg-glass-1" role="status">
          <p class="result-msg"><strong>Export ready.</strong> Save the file somewhere you control.</p>
          <Button variant="primary" onclick={downloadBackup}>Download encrypted file</Button>
          <Disclosure summary="Show raw JSON">
            <pre class="raw-pre">{backupExport}</pre>
          </Disclosure>
        </div>
      {/if}
    {:else}
      <Field label="Encrypted file">
        {#snippet children()}
          <input
            class="file-input"
            type="file"
            accept="application/json,.json"
            onchange={onPickFile}
          />
        {/snippet}
      </Field>
      <Disclosure summary="Or paste JSON directly">
        <Textarea
          bind:value={restorePayload}
          placeholder="Paste encrypted export JSON"
          spellcheck={false}
          rows={5}
        />
      </Disclosure>
      <Field label="Passphrase">
        {#snippet children()}
          <Input
            type="password"
            bind:value={restorePassphrase}
            placeholder="The passphrase used to create the file"
            autocomplete="current-password"
          />
        {/snippet}
      </Field>
      <Button variant="primary" onclick={guardedRestore} disabled={!restorePayload || restoring}>
        {restoring ? 'Restoring…' : 'Restore locally'}
      </Button>
      {#if restoreStatus}
        <p class="status">{restoreStatus}</p>
      {/if}
    {/if}
  {/snippet}
</Section>

<Section eyebrow="Advanced" index="02">
  {#snippet children()}
    <Disclosure summary="App records (advanced)">
      <div class="records-body">
	        <p class="records-note">A list of your installed apps for support or moving devices. Most people don't need this.</p>
        <Button variant="secondary" size="sm" onclick={onExportReceipts}>Generate app record file</Button>
        {#if receiptExport}
          <pre class="raw-pre">{receiptExport}</pre>
        {/if}
      </div>
    </Disclosure>
  {/snippet}
</Section>

<style>
  .section-title {
    margin: 0 0 var(--space-md);
    color: var(--text-secondary);
    line-height: 1.55;
    font-size: var(--text-small);
  }

  .mode-row {
    margin-bottom: var(--space-md);
  }

  .file-input {
    width: 100%;
    min-height: var(--touch-min);
    padding: var(--space-sm) var(--space-md);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    background: rgba(237, 228, 211, 0.03);
    color: var(--lumen-cream);
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
  }

  .result {
    display: grid;
    gap: var(--space-sm);
    padding: var(--space-md);
    border-radius: var(--lumen-r-md);
  }

  .result-msg {
    margin: 0;
    color: var(--lumen-cream);
    line-height: 1.5;
    font-size: var(--text-small);
  }

  .error {
    margin: 0;
    color: var(--lumen-rust);
    font-size: var(--text-small);
  }

  .status {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.55;
  }

  .records-body {
    display: grid;
    gap: var(--space-sm);
  }

  .records-note {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.55;
  }

  .raw-pre {
    margin: var(--space-sm) 0 0;
    padding: var(--space-sm);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-sm);
    background: rgba(20, 17, 13, 0.6);
    overflow: auto;
    max-height: 260px;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    color: var(--lumen-tan);
  }
</style>
