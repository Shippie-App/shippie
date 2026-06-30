<!--
  CreatePanel — the calm "Ship anything here" create surface for /ship.

  Decomposed out of routes/drops/+page.svelte. It owns the create form fields +
  the canonical submit flow (drop-submit.ts), and emits the result via
  `oncreated` so the page keeps its localStorage/account bookkeeping.

  Calm-create flow (2026-06-18):
    • EMPTY (no file, no page written) = just the DropZone + the one-line tagline.
    • AFTER-DROP (a file is chosen, or a page is written) = the DetectedFile chip
      + the primary button ("Get the link" / "Get link & collect") + the single
      `<CreateOptions>` disclosure (expiry · respond · name · write-a-page),
      closed by default.

  Drops are sealed-from-Shippie by default. Site-shaped ZIP uploads publish as
  Live Drops so their assets can run; everything else opens in the Shippie
  viewer and keeps Download explicit.

  "Ship an app" tab (2026-06-22):
    Paste HTML, pick a single .html/.zip, or choose a folder via webkitdirectory.
    Builds a zip in-browser, POSTs to /api/deploy/trial (unlisted, no title
    sent to server), records result locally, emits via `onAppDropped`.
-->
<script lang="ts">
  import {
    submitDrop,
    isLiveSiteFile,
    canSubmitDrop,
    defaultDropTitle,
    blockedDropFileMessage,
    type ArtifactMode,
    type SubmitDropResult,
  } from '$lib/drops/drop-submit';
  import { isBlockedDropFile } from '$lib/drops/accepted-types';
  import { describeDropFile } from '$lib/drops/describe-drop-file';
  import {
    generateCollectorKeypair,
    buildReadLink,
    buildBoardLink,
    type CollectMode,
  } from '$lib/drops/collect-create';
  import { validateFields, type RawCollectField } from '$lib/drops/collect-fields';
  import { saveDropKey } from '$lib/drops/local-keys';
  import { track } from '$lib/util/track';
  import { entriesFromPaste, entriesFromFiles, buildAppZip, AppBundleError } from '$lib/drops/app-bundle';
  import { submitAppDrop, AppDropSubmitError, type AppDropResult } from '$lib/drops/app-drop-submit';
  import { addLocalAppDrop } from '$lib/drops/local-app-drops';
  import AppShipForm from '$lib/components/ship/AppShipForm.svelte';
  import DropZone from './DropZone.svelte';
  import DetectedFile from './DetectedFile.svelte';
  import CreateOptions from './CreateOptions.svelte';

  /** The collect links surfaced on the result when "let people respond" is on. */
  export interface CollectReveal {
    mode: CollectMode;
    /** Where contributors go to add a response (feedback) / the invite link (board). */
    addLink: string;
    /** The creator's secret read-link (feedback) / the shared invite link (board). */
    readLink: string;
  }

  let {
    maxTtlHours = 24,
    signedIn = false,
    hasResult = false,
    oncreated,
    onerror,
    onreset,
    onAppDropped,
    initialTab = 'drop',
    appInitialSlug = 'recipes',
    appRemixFrom = null,
  }: {
    maxTtlHours?: number;
    signedIn?: boolean;
    /** Which create tab to open initially ('app' deep-links the "Ship an app" surface). */
    initialTab?: 'drop' | 'app';
    /** Initial slug for signed-in app deployment/update/remix. */
    appInitialSlug?: string;
    /** Parent slug when shipping a remix. */
    appRemixFrom?: string | null;
    /**
     * True once an item has been shipped and the page is showing its result. The
     * form collapses — chip + button + options give way to "Ship another".
     */
    hasResult?: boolean;
    /**
     * Fired with the publish result so the page records it locally + on the
     * account. When "let people respond" was on, `collectReveal` carries the
     * read/invite links to surface on the result.
     */
    oncreated: (result: SubmitDropResult, collectReveal?: CollectReveal) => void;
    /** Fired with a human error message when the publish fails. */
    onerror?: (message: string) => void;
    /** Fired by "Ship another" so the page can clear its result reveal. */
    onreset?: () => void;
    /** Fired when an app Drop is created via the "Drop an app" surface. */
    onAppDropped?: (result: AppDropResult & { title: string }) => void;
  } = $props();

  // Top-level panel tab: 'drop' = normal sealed shipment, 'app' = app ship surface.
  // Intentionally seed from the initial prop value only (deep-link from
  // /drops?new=app); the tab is user-controlled after mount, so we don't want
  // it to react to later initialTab changes.
  // svelte-ignore state_referenced_locally
  let panelTab = $state<'drop' | 'app'>(initialTab);

  // `mode` is derived from whether a file is selected. When typing, `textKind`
  // keeps the html/svg create paths. Every Drop seals — there is no privacy mode.
  let textKind = $state<'html' | 'svg'>('html');
  let title = $state('');
  const DEFAULT_PAGE = '<!doctype html>\n<title>Shippie Ship</title>\n<main>Hello from Shippie.</main>';
  let artifactText = $state(DEFAULT_PAGE);
  let selectedFile = $state<File | null>(null);
  let filePreviewUrl = $state<string | null>(null);
  let blockedNote = $state('');
  let dragActive = $state(false);
  let ttlHours = $state(24);
  let creating = $state(false);
  let errorText = $state('');

  // "Let people respond" — folds the (already-shipped) sealed collect substrate
  // into the one create flow. When on, after sealing the dropped file we ALSO
  // generate a collector keypair, bind a sealed collection (collect{} in the
  // POST), save the private key locally, and surface the read/invite link.
  let respond = $state(false);
  let collectMode = $state<CollectMode>('feedback');
  let collectPrompt = $state('');
  // Raw field-builder rows (label + type). Cleaned via validateFields at create.
  // The default single "Message" row means "just a reply box" — it collapses to
  // no fields unless the creator adds/edits, keeping the common case unobtrusive.
  let collectFields = $state<RawCollectField[]>([{ label: 'Message', type: 'longtext' }]);
  // Custom reply button label (e.g. "RSVP →"). Empty string = use the default.
  let replyCtaInput = $state('');

  // ── App-drop state ──────────────────────────────────────────────────────────
  let appPaste = $state('');
  let appFiles = $state<File[]>([]);
  let appTitle = $state('');
  let appBusy = $state(false);
  let appError = $state('');

  // Reset the App-tab inputs (paste/files/title/error). Called on tab-leave,
  // after a successful app Drop, and from "Drop another" so stale app state
  // never lingers into the next drop.
  function resetAppSurface() {
    appFiles = [];
    appPaste = '';
    appTitle = '';
    appError = '';
  }

  // Clear app-surface state when the user leaves the App tab, so stale
  // files / paste / errors don't linger if they switch back to Drop and return.
  $effect(() => {
    if (panelTab !== 'app' && !appBusy) resetAppSurface();
  });

  // ── Normal-drop derived ──────────────────────────────────────────────────────
  const mode = $derived<ArtifactMode>(selectedFile ? 'file' : textKind);
  const placeholderTitle = $derived(defaultDropTitle({ mode, file: selectedFile }));
  const detectedBlocked = $derived(selectedFile != null && describeDropFile(selectedFile.name).blocked);
  const liveSite = $derived(selectedFile != null && isLiveSiteFile(selectedFile) && !respond);
  // The user has "written a page" once they've edited the default scaffold (or
  // cleared it). With no file, that's what flips us from empty → after-drop.
  const wrotePage = $derived(selectedFile == null && artifactText.trim() !== DEFAULT_PAGE);
  const hasContent = $derived(selectedFile != null || wrotePage);
  const canSubmit = $derived(
    !creating &&
      !blockedNote &&
      !detectedBlocked &&
      canSubmitDrop({ mode, text: artifactText, file: selectedFile }),
  );

  function clearFile() {
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    filePreviewUrl = null;
    selectedFile = null;
    blockedNote = '';
    dragActive = false;
  }

  /** "Drop another" — reset create state back to the calm empty zone. */
  function dropAnother() {
    clearFile();
    artifactText = DEFAULT_PAGE;
    title = '';
    errorText = '';
    resetAppSurface();
    onreset?.();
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

  function onPaste(event: ClipboardEvent) {
    const target = event.target as HTMLElement | null;
    // Don't hijack paste while someone is typing into the HTML/SVG editor.
    if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
    const file = event.clipboardData?.files?.[0];
    if (!file) return;
    event.preventDefault();
    acceptFile(file);
  }

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    creating = true;
    errorText = '';
    try {
      // When responding, mint the collector keypair up front: the PUBLIC half
      // rides in the create POST (collect{}); the PRIVATE half stays here and is
      // saved locally + folded into the read/invite link. Shippie never sees it.
      const prompt = collectPrompt.trim();
      const keys = respond ? await generateCollectorKeypair() : null;
      // Structured fields only apply to private feedback (a board is a free-form
      // wall). Clean the builder rows; treat the untouched single "Message"
      // longtext default as "just a reply box" → send no fields.
      const cleaned = keys && collectMode === 'feedback' ? validateFields(collectFields) : [];
      const isDefaultReplyBox =
        cleaned.length <= 1 &&
        (cleaned.length === 0 ||
          (cleaned[0].label.trim().toLowerCase() === 'message' && cleaned[0].type === 'longtext'));
      const fields = cleaned.length > 0 && !isDefaultReplyBox ? cleaned : undefined;
      const collectPayload = keys
        ? { mode: collectMode, publicKeyB64: keys.publicKeyB64, prompt: prompt || undefined, fields, replyCta: replyCtaInput.trim() || null }
        : undefined;

      const result = await submitDrop({
        mode,
        text: artifactText,
        file: selectedFile,
        title: title.trim() || placeholderTitle,
        ttlHours,
        source: 'web',
        collect: collectPayload,
      });
      track('drop_created', {
        source: 'web',
        signed_in: signedIn,
        privacy: result.privacy,
        drop_mode: result.dropMode ?? 'preview',
        surface: 'ship_page',
        files: result.files,
        bytes: result.bytes,
        respond,
      });

      let collectReveal: CollectReveal | undefined;
      if (respond && keys && result.collect) {
        await saveDropKey(result.id, keys.privateKeyJwk);
        const origin = location.origin;
        if (result.collect.mode === 'board') {
          const invite = buildBoardLink({
            origin,
            dropId: result.id,
            readToken: result.collect.readToken,
            privateKeyJwk: keys.privateKeyJwk,
          });
          collectReveal = { mode: 'board', addLink: invite, readLink: invite };
        } else {
          collectReveal = {
            mode: 'feedback',
            addLink: `${origin}/f/${result.id}`,
            readLink: buildReadLink({
              origin,
              dropId: result.id,
              readToken: result.collect.readToken,
              privateKeyJwk: keys.privateKeyJwk,
            }),
          };
        }
      }

      clearFile();
      oncreated(result, collectReveal);
    } catch (err) {
      errorText = err instanceof Error ? err.message : 'Ship failed.';
      onerror?.(errorText);
    } finally {
      creating = false;
    }
  }

  /** Accept a single file or zip into the app-drop file list (from DropZone). */
  function acceptAppFile(file: File | null) {
    if (!file) { appFiles = []; return; }
    appFiles = [file];
    appError = '';
  }

  /** Handle folder/multi-file selection from the webkitdirectory input. */
  function onFolderPick(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const list = input.files;
    if (!list || list.length === 0) { appFiles = []; return; }
    appFiles = Array.from(list); // each File retains webkitRelativePath
    appError = '';
  }

  async function createAppDrop(event: SubmitEvent) {
    event.preventDefault();
    appBusy = true; appError = '';
    try {
      let zip: Blob;
      if (appFiles.length === 1 && appFiles[0].name.toLowerCase().endsWith('.zip')) {
        zip = appFiles[0]; // already a zip — don't double-pack
      } else if (appFiles.length > 0) {
        const entries = entriesFromFiles(
          await Promise.all(appFiles.map(async (file) => ({
            path: file.webkitRelativePath || file.name,
            bytes: new Uint8Array(await file.arrayBuffer()),
          }))),
        );
        zip = buildAppZip(entries);
      } else {
        zip = buildAppZip(entriesFromPaste(appPaste));
      }
      const result = await submitAppDrop(zip); // no title — route ignores it
      const title = appTitle?.trim() || 'Untitled app';
      addLocalAppDrop({ ...result, title, createdAt: new Date().toISOString() });
      onAppDropped?.({ ...result, title });
      resetAppSurface(); // clear inputs so "Ship another" reopens a clean App tab
    } catch (err) {
      appError =
        err instanceof AppBundleError ? err.message :
        err instanceof AppDropSubmitError ? err.message :
        'Could not make it live. Try again.';
    } finally {
      appBusy = false;
    }
  }
</script>

{#if hasResult}
  <div class="drop-another">
    <button type="button" class="ghost" onclick={dropAnother}>Ship another</button>
  </div>
{:else}
  <!-- Tab switcher -->
  <div class="panel-tabs" role="tablist">
    <button
      role="tab"
      type="button"
      class="tab-btn"
      class:active={panelTab === 'drop'}
      aria-selected={panelTab === 'drop'}
      onclick={() => (panelTab = 'drop')}
    >Ship a file</button>
    <button
      role="tab"
      type="button"
      class="tab-btn"
      class:active={panelTab === 'app'}
      aria-selected={panelTab === 'app'}
      onclick={() => (panelTab = 'app')}
    >Ship an app</button>
  </div>

  {#if panelTab === 'drop'}
    <form class="publish-form" onsubmit={create} onpaste={onPaste}>
      <DropZone onfile={acceptFile} bind:dragActive hasFile={Boolean(selectedFile)}>
        {#if selectedFile}
          <DetectedFile file={selectedFile} previewUrl={filePreviewUrl} />
        {/if}
      </DropZone>

      {#if blockedNote}
        <p class="error" role="alert">{blockedNote}</p>
      {/if}

      {#if hasContent}
        <div class="action-row">
          <button class="primary" type="submit" disabled={!canSubmit}>
            {creating ? (liveSite ? 'Publishing' : 'Sealing') : respond ? 'Get link & collect' : 'Get the link'}
          </button>
          {#if errorText}
            <p class="error" role="alert">{errorText}</p>
          {/if}
        </div>
      {/if}

      <CreateOptions
        bind:ttlHours
        bind:respond
        bind:collectMode
        bind:prompt={collectPrompt}
        bind:collectFields
        bind:replyCta={replyCtaInput}
        bind:title
        bind:textKind
        bind:text={artifactText}
        {maxTtlHours}
        {signedIn}
        {placeholderTitle}
        hasFile={Boolean(selectedFile)}
      />
    </form>
  {:else}
    <!-- App surface -->
    <p class="app-ship-note">
      Prefer a repo flow? You can ship the same app live through the Shippie CLI or MCP.
      <a href="/docs/cli">How to</a>
    </p>
    {#if signedIn}
      <AppShipForm
        trialMode={false}
        initialSlug={appInitialSlug}
        remixFrom={appRemixFrom}
      />
    {:else}
    <form class="publish-form app-form" onsubmit={createAppDrop}>
      <div class="app-field">
        <label for="app-paste" class="field-label">Paste your app's HTML</label>
        <textarea
          id="app-paste"
          class="app-textarea"
          placeholder="<!doctype html>&#10;<title>My app</title>&#10;<body>Hello</body>"
          rows="6"
          bind:value={appPaste}
          disabled={appBusy || appFiles.length > 0}
        ></textarea>
      </div>

      <div class="app-divider"><span>or pick a file / zip</span></div>

      <DropZone onfile={acceptAppFile} hasFile={appFiles.length > 0}>
        {#if appFiles.length === 1}
          <span class="detected-app-file">{appFiles[0].name}</span>
        {:else if appFiles.length > 1}
          <span class="detected-app-file">{appFiles.length} files selected</span>
        {/if}
      </DropZone>

      <div class="app-field folder-row">
        <label for="app-folder" class="field-label">Or choose a folder</label>
        <label class="folder-pick-btn ghost" for="app-folder">
          {appFiles.length > 1 ? `${appFiles.length} files chosen` : 'Choose folder…'}
        </label>
        <input
          id="app-folder"
          type="file"
          webkitdirectory
          multiple
          class="sr-only"
          onchange={onFolderPick}
          disabled={appBusy}
        />
      </div>

      <div class="app-field">
        <label for="app-title" class="field-label">Name <span class="optional">(optional)</span></label>
        <input
          id="app-title"
          type="text"
          class="app-input"
          placeholder="Untitled app"
          maxlength="80"
          bind:value={appTitle}
          disabled={appBusy}
        />
      </div>

      <div class="action-row">
        <button
          class="primary"
          type="submit"
          disabled={appBusy || (appFiles.length === 0 && !appPaste.trim())}
        >
          {appBusy ? 'Shipping…' : 'Ship trial'}
        </button>
        <span class="unlisted-note">unlisted</span>
        {#if appError}
          <p class="error" role="alert">{appError}</p>
        {/if}
      </div>
    </form>
    {/if}
  {/if}
{/if}

<style>
  .publish-form {
    display: grid;
    gap: 0.85rem;
    padding-top: 0.95rem;
  }
  .action-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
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
  .drop-another {
    display: flex;
    padding-top: 0.95rem;
  }
  .ghost {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: transparent;
    color: var(--text-secondary);
    padding: 0 0.9rem;
    font: inherit;
    cursor: pointer;
  }
  .ghost:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .ghost:focus-visible {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }
  .error {
    margin: 0;
    color: var(--sunset);
    font-size: var(--text-small);
    line-height: 1.4;
  }

  /* ── Panel tab switcher ───────────────────────────────────────────────────── */
  .panel-tabs {
    display: flex;
    gap: 0.35rem;
    width: fit-content;
    padding: 0.25rem;
    margin: 0.95rem 0 0.85rem;
    border: 1px solid var(--border-light);
    border-radius: var(--lumen-r-pill, 999px);
    background: var(--surface-alt);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.66);
  }
  .tab-btn {
    flex: 0 0 auto;
    min-height: 36px;
    padding: 0 0.85rem;
    border: 1px solid transparent;
    border-radius: var(--lumen-r-pill, 999px);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-small);
    cursor: pointer;
    transition: color 0.12s ease, border-color 0.12s ease, background 0.12s ease;
  }
  .tab-btn.active {
    background: var(--surface);
    border-color: var(--border-light);
    color: var(--text);
    font-weight: 600;
    box-shadow: 0 4px 12px rgba(31, 23, 19, 0.08);
  }
  .tab-btn:hover:not(.active) {
    color: var(--text);
  }
  .tab-btn:focus-visible {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }

  /* ── App-drop form ────────────────────────────────────────────────────────── */
  .app-ship-note {
    margin: -0.15rem 0 0.85rem;
    max-width: 44rem;
    color: var(--text-secondary);
    font-size: var(--text-small);
    line-height: 1.45;
  }
  .app-ship-note a {
    color: var(--sunset);
    font-weight: 700;
    text-decoration: none;
  }
  .app-ship-note a:hover,
  .app-ship-note a:focus-visible {
    text-decoration: underline;
    outline: none;
  }
  .app-form {
    padding-top: 0;
  }
  .app-field {
    display: grid;
    gap: 0.35rem;
  }
  .field-label {
    font-size: var(--text-small);
    color: var(--text-secondary);
    user-select: none;
  }
  .optional {
    font-weight: 400;
    opacity: 0.65;
  }
  .app-textarea {
    width: 100%;
    min-height: 120px;
    padding: 0.6rem 0.75rem;
    border: 1px solid color-mix(in srgb, var(--line) 82%, transparent);
    border-radius: var(--lumen-r-lg);
    background: var(--matte-fill);
    color: var(--text);
    font: inherit;
    font-family: monospace;
    font-size: var(--text-small);
    resize: vertical;
    box-sizing: border-box;
  }
  .app-textarea:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .app-input {
    width: 100%;
    min-height: 40px;
    padding: 0 0.75rem;
    border: 1px solid color-mix(in srgb, var(--line) 82%, transparent);
    border-radius: var(--lumen-r-lg);
    background: var(--matte-fill);
    color: var(--text);
    font: inherit;
    font-size: var(--text-small);
    box-sizing: border-box;
  }
  .app-input:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .app-divider {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    color: var(--text-secondary);
    font-size: var(--text-caption, 0.72rem);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .app-divider::before,
  .app-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border-light);
  }
  .folder-row {
    flex-direction: row;
    align-items: center;
    gap: 0.6rem;
    display: flex;
  }
  .folder-row .field-label {
    flex: 0 0 auto;
  }
  .folder-pick-btn {
    flex: 0 0 auto;
    min-height: 36px;
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: transparent;
    color: var(--text-secondary);
    padding: 0 0.75rem;
    font: inherit;
    font-size: var(--text-small);
    cursor: pointer;
    transition: color 0.12s ease, background 0.12s ease;
  }
  .folder-pick-btn:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border-width: 0;
  }
  .detected-app-file {
    font-size: var(--text-small);
    color: var(--text);
    max-width: 22rem;
    word-break: break-all;
  }
  .unlisted-note {
    font-size: var(--text-caption, 0.72rem);
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    opacity: 0.7;
    align-self: center;
  }
</style>
