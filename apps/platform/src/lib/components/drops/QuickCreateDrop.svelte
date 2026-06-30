<script lang="ts">
  /**
   * QuickCreateDrop — a right-anchored quick-create panel for Ship, summoned
   * from the command palette. It shares the canonical submit flow with the
   * /ship page via $lib/drops/drop-submit.
   */
  import Sheet from '$lib/components/ui/Sheet.svelte';
  import {
    submitDrop,
    isLiveSiteFile,
    canSubmitDrop,
    defaultDropTitle,
    humanFileSize,
    blockedDropFileMessage,
    type ArtifactMode,
  } from '$lib/drops/drop-submit';
  import {
    ACCEPTED_FILE_GROUPS,
    ACCEPTED_SUMMARY,
    SHAREABLE_ACCEPT_ATTR,
    isBlockedDropFile,
  } from '$lib/drops/accepted-types';
  import { track } from '$lib/util/track';

  interface Props {
    open: boolean;
    onClose: () => void;
    /** Whether the user is signed in — feeds the publish telemetry. */
    signedIn?: boolean;
    /** Largest TTL the caller's plan allows; gates the 7-day option. */
    maxTtlHours?: number;
  }

  let { open, onClose, signedIn = false, maxTtlHours = 24 }: Props = $props();

  let mode = $state<ArtifactMode>('html');
  let title = $state('');
  let artifactText = $state('<!doctype html>\n<title>Shippie Ship</title>\n<main>Hello from Shippie.</main>');
  let selectedFile = $state<File | null>(null);
  let filePreviewUrl = $state<string | null>(null);
  let blockedNote = $state('');
  let dragActive = $state(false);
  let ttlHours = $state(24);
  let creating = $state(false);
  let errorText = $state('');
  let liveUrl = $state('');
  let liveMs = $state<number | null>(null);
  let copied = $state(false);

  const acceptAttr = SHAREABLE_ACCEPT_ATTR;

  const canSubmit = $derived(
    !creating &&
      !blockedNote &&
      canSubmitDrop({ mode, text: artifactText, file: selectedFile }),
  );

  const placeholderTitle = $derived(
    defaultDropTitle({ mode, file: selectedFile }),
  );
  const liveSite = $derived(mode === 'file' && isLiveSiteFile(selectedFile));

  function reset() {
    creating = false;
    errorText = '';
    liveUrl = '';
    liveMs = null;
    copied = false;
    clearFile();
  }

  function clearFile() {
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    filePreviewUrl = null;
    selectedFile = null;
    blockedNote = '';
    dragActive = false;
  }

  /** Accept a file from the picker, a drag-drop, or a paste. */
  function acceptFile(file: File | null) {
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    filePreviewUrl = null;
    if (!file) {
      selectedFile = null;
      blockedNote = '';
      return;
    }
    if (isBlockedDropFile(file.name)) {
      selectedFile = null;
      blockedNote = blockedDropFileMessage();
      return;
    }
    blockedNote = '';
    selectedFile = file;
    if (file.type.startsWith('image/')) filePreviewUrl = URL.createObjectURL(file);
  }

  function onDragOver(event: DragEvent) {
    event.preventDefault();
    dragActive = true;
  }

  function onDragLeave() {
    dragActive = false;
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    dragActive = false;
    mode = 'file';
    acceptFile(event.dataTransfer?.files?.[0] ?? null);
  }

  function onPaste(event: ClipboardEvent) {
    const file = event.clipboardData?.files?.[0];
    if (!file) return;
    event.preventDefault();
    mode = 'file';
    acceptFile(file);
  }

  function handleClose() {
    onClose();
    // Defer the field reset so it doesn't flash during the slide-out.
    reset();
  }

  async function publish(event: SubmitEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    creating = true;
    errorText = '';
    liveUrl = '';
    liveMs = null;
    copied = false;
    try {
      const result = await submitDrop({
        mode,
        text: artifactText,
        file: selectedFile,
        title: title.trim() || placeholderTitle,
        ttlHours,
        source: 'web',
      });
      liveUrl = result.url;
      liveMs = result.deployMs;
      track('drop_created', {
        source: 'web',
        signed_in: signedIn,
        privacy: result.privacy,
        drop_mode: result.dropMode ?? 'preview',
        surface: 'quick_create',
        files: result.files,
        bytes: result.bytes,
      });
    } catch (err) {
      errorText = err instanceof Error ? err.message : 'Ship failed.';
    } finally {
      creating = false;
    }
  }

  async function copyUrl() {
    if (!liveUrl) return;
    try {
      await navigator.clipboard.writeText(liveUrl);
      copied = true;
      window.setTimeout(() => (copied = false), 1600);
    } catch {
      errorText = 'Copy failed.';
    }
  }

  function pickFile(event: Event) {
    acceptFile((event.currentTarget as HTMLInputElement).files?.[0] ?? null);
  }
</script>

<Sheet {open} onClose={handleClose} side="right" title="Ship a file" label="Ship a file">
  {#if liveUrl}
    <div class="result">
      <p class="result-line">✓ Your private link is live{liveMs != null ? ` · took ${(liveMs / 1000).toFixed(1)}s` : ''}</p>
      <a class="live-url" href={liveUrl} target="_blank" rel="noreferrer">{liveUrl}</a>
      <div class="result-actions">
        <button type="button" class="primary" onclick={copyUrl}>{copied ? 'Copied' : 'Copy link'}</button>
        <a class="ghost" href={liveUrl} target="_blank" rel="noreferrer">Open it</a>
        <button type="button" class="ghost" onclick={reset}>Ship another</button>
      </div>
      {#if liveUrl.includes('#key=')}
        <p class="hint">It opens with a built-in viewer that decrypts in your browser. Use Download in the viewer to save the file.</p>
        <p class="hint">Private &amp; encrypted: the secret to open it lives only in this link. Anyone you send the full link to can open it — without it, no one can, not even us.</p>
      {:else}
        <p class="hint">Live site: opens in an isolated Shippie runtime. Download is still a separate action.</p>
      {/if}
    </div>
  {:else}
    <form class="quick-form" onsubmit={publish} onpaste={onPaste}>
      <p class="lede">Ship a page, image, PDF, or document and get a clean link with a built-in viewer.</p>

      <label class="field">
        <span>Title</span>
        <input bind:value={title} placeholder={placeholderTitle} autocomplete="off" />
      </label>

      <div class="control">
        <span class="control-label">What are you sharing?</span>
        <div class="segmented" aria-label="What are you sharing">
          <button type="button" class:active={mode === 'file'} onclick={() => (mode = 'file')}>A file</button>
          <button type="button" class:active={mode === 'html'} onclick={() => (mode = 'html')}>Web page</button>
          <button type="button" class:active={mode === 'svg'} onclick={() => (mode = 'svg')}>SVG</button>
        </div>
      </div>

      <label class="field">
        <span>Goes away after</span>
        <select bind:value={ttlHours}>
          <option value={1}>1 hour</option>
          <option value={24}>24 hours</option>
          {#if maxTtlHours >= 168}
            <option value={168}>7 days</option>
          {/if}
        </select>
      </label>

      {#if mode === 'file'}
        <div
          class="file-pick"
          class:dragging={dragActive}
          ondragover={onDragOver}
          ondragenter={onDragOver}
          ondragleave={onDragLeave}
          ondrop={onDrop}
          role="button"
          tabindex="-1"
        >
          {#if selectedFile}
            <div class="file-chosen">
              {#if filePreviewUrl}
                <img class="file-thumb" src={filePreviewUrl} alt="" />
              {:else}
                <span class="file-chip" aria-hidden="true">{selectedFile.name.split('.').pop()?.toUpperCase() || 'FILE'}</span>
              {/if}
              <span class="file-name">{selectedFile.name}</span>
              <span class="file-size">{humanFileSize(selectedFile.size)}</span>
            </div>
          {:else}
            <span class="file-prompt">Drag a file here, paste, or choose one</span>
          {/if}
          <input
            type="file"
            accept={acceptAttr}
            aria-label="Choose a file to share"
            onchange={pickFile}
          />
        </div>
        {#if blockedNote}
          <p class="error" role="alert">{blockedNote}</p>
        {/if}
        <details class="works">
          <summary>What works</summary>
          <ul class="works-list">
            {#each ACCEPTED_FILE_GROUPS as group (group.label)}
              <li><strong>{group.label}</strong> — {group.note}</li>
            {/each}
          </ul>
          <p class="works-summary">{ACCEPTED_SUMMARY}</p>
        </details>
      {:else}
        <textarea
          bind:value={artifactText}
          spellcheck="false"
          aria-label={mode === 'svg' ? 'SVG source' : 'Web page (HTML) source'}
        ></textarea>
      {/if}

      <div class="actions">
        <button class="primary" type="submit" disabled={!canSubmit}>
          {creating ? (liveSite ? 'Publishing' : 'Sealing') : 'Get the link'}
        </button>
        <a class="ghost" href="/ship">Your shipped items</a>
      </div>
      {#if errorText}
        <p class="error" role="alert">{errorText}</p>
      {/if}
    </form>
  {/if}
</Sheet>

<style>
  .quick-form {
    display: grid;
    gap: 0.85rem;
  }
  .lede {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.5;
  }
  .field,
  .control {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .field span,
  .control-label {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0;
  }
  input,
  select,
  textarea {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  input,
  select {
    padding: 0 0.75rem;
  }
  textarea {
    min-height: 180px;
    resize: vertical;
    padding: 0.8rem;
    font-family: var(--font-mono);
    font-size: var(--text-small);
    line-height: 1.45;
  }
  input:focus,
  select:focus,
  textarea:focus,
  button:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }
  .segmented {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border: 1px solid var(--border-light);
    background: var(--border-light);
    gap: 1px;
  }
  .segmented button {
    min-height: 44px;
    border: 0;
    border-radius: var(--r-row, 11px);
    background: var(--surface);
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
  }
  .segmented button.active,
  .segmented button:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .file-pick {
    position: relative;
    min-height: 132px;
    display: grid;
    place-items: center;
    padding: 1rem;
    border: 1px dashed var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    text-align: center;
    transition: border-color 0.12s ease, background 0.12s ease;
  }
  .file-pick.dragging {
    border-color: var(--sunset);
    border-style: solid;
    background: var(--surface-alt);
    color: var(--sunset);
  }
  .file-pick input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    opacity: 0;
    cursor: pointer;
  }
  .file-prompt {
    font-size: var(--text-small);
    line-height: 1.4;
  }
  .file-chosen {
    display: grid;
    justify-items: center;
    gap: 0.4rem;
  }
  .file-thumb {
    max-width: 100%;
    max-height: 88px;
    border: 1px solid var(--border-light);
    object-fit: contain;
  }
  .file-chip {
    display: inline-grid;
    place-items: center;
    min-width: 48px;
    height: 48px;
    padding: 0 0.5rem;
    border: 1px solid var(--border-light);
    background: var(--bg);
    color: var(--marigold);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  .file-name {
    color: var(--text);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
  }
  .file-size {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  .works {
    border: 1px solid var(--border-light);
    background: var(--surface);
  }
  .works summary {
    padding: 0.6rem 0.75rem;
    color: var(--text-secondary);
    font-size: var(--text-small);
    cursor: pointer;
  }
  .works summary:hover {
    color: var(--sunset);
  }
  .works-list {
    margin: 0;
    padding: 0 0.95rem 0.4rem 1.6rem;
    display: grid;
    gap: 0.3rem;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.4;
  }
  .works-list strong {
    color: var(--text);
  }
  .works-summary {
    margin: 0;
    padding: 0 0.75rem 0.7rem;
    color: var(--text-light);
    font-size: var(--text-caption);
    line-height: 1.5;
  }
  .actions,
  .result-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }
  .primary {
    min-height: 44px;
    border: 1px solid var(--sunset);
    border-radius: var(--r-row, 11px);
    background: var(--sunset);
    color: var(--bg-pure);
    padding: 0 1rem;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .primary:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }
  .ghost {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: transparent;
    color: var(--text-secondary);
    padding: 0 1rem;
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .ghost:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .error {
    margin: 0;
    color: var(--sunset);
    font-size: var(--text-small);
    line-height: 1.4;
  }
  .result {
    display: grid;
    gap: 0.85rem;
  }
  .result-line {
    margin: 0;
    color: var(--sage-highlight);
    font-family: var(--font-mono);
    font-size: var(--text-small);
  }
  .live-url {
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-small);
    overflow-wrap: anywhere;
    text-decoration: none;
  }
  .live-url:hover {
    color: var(--sunset);
  }
  .hint {
    margin: 0;
    color: var(--text-light);
    font-size: var(--text-small);
    line-height: 1.5;
  }
</style>
