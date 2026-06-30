<script lang="ts" module>
  function formatBytes(n: number): string {
    if (n < 1024) return `${n}B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
    return `${(n / (1024 * 1024)).toFixed(1)}MB`;
  }
</script>

<script lang="ts">
  import { qrSvg } from '@shippie/qr';
  import Field from '$lib/components/ui/Field.svelte';

  type Result =
    | { kind: 'idle' }
    | { kind: 'submitting' }
    | {
        kind: 'success';
        slug: string;
        liveUrl: string;
        claimUrl?: string;
        expiresAt?: string;
        deployId?: string;
        reportUrl?: string;
        reportJsonUrl?: string;
        version?: number;
        files?: number;
        totalBytes?: number;
        preflightMs?: number;
      }
    | { kind: 'error'; reason: string; blockers?: Array<{ rule: string; title: string; detail?: string }> };

  interface Props {
    trialMode?: boolean;
    initialSlug?: string;
    remixFrom?: string | null;
  }

  let { trialMode = false, initialSlug = 'recipes', remixFrom = null }: Props = $props();
  // svelte-ignore state_referenced_locally -- the slug field should seed once, then stay user-editable.
  const startingSlug = initialSlug;
  let slug = $state(startingSlug);
  let file = $state<File | null>(null);
  let result = $state<Result>({ kind: 'idle' });
  let visibility = $state<'public' | 'unlisted' | 'private'>('unlisted');
  // Surface picker. **Default is "auto"** — never "featured" — so a
  // redeploy that doesn't touch surface preserves an existing arcade
  // app's row instead of silently demoting it. The submit handler
  // appends the form field only when the user picks a non-auto
  // option, leaving the resolver to apply manifest > existing.
  let surfaceChoice = $state<'auto' | 'featured' | 'arcade' | 'labs'>('auto');
  let copied = $state(false);
  let liveQrMarkup = $state<string | null>(null);

  const shareUrl = $derived(
    result.kind === 'success'
      ? visibility === 'private'
        ? `(generating private invite — open Maker)`
        : result.liveUrl
      : '',
  );

  async function handleSubmit(ev: SubmitEvent) {
    ev.preventDefault();
    if (!file || (!trialMode && !slug)) return;
    result = { kind: 'submitting' };

    const fd = new FormData();
    if (!trialMode) fd.append('slug', slug);
    if (remixFrom) fd.append('remix_from', remixFrom);
    fd.append('zip', file);
    if (!trialMode) fd.append('visibility_scope', visibility);
    // Only send surface when the user explicitly picked one. The
    // server-side resolver order is: manifest > form > existing >
    // 'featured'; sending nothing here lets manifest + existing-row
    // win first.
    if (surfaceChoice !== 'auto') fd.append('surface', surfaceChoice);

    try {
      const res = await fetch(trialMode ? '/api/deploy/trial' : '/api/deploy', {
        method: 'POST',
        body: fd,
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok && j.success) {
        const responseVisibility =
          j.visibility_scope === 'private' || j.visibility_scope === 'unlisted' || j.visibility_scope === 'public'
            ? j.visibility_scope
            : visibility;
        visibility = responseVisibility;
        result = {
          kind: 'success',
          slug: String(j.slug),
          liveUrl: String(j.live_url),
          claimUrl: typeof j.claim_url === 'string' ? j.claim_url : undefined,
          expiresAt: typeof j.expires_at === 'string' ? j.expires_at : undefined,
          deployId: typeof j.deploy_id === 'string' ? j.deploy_id : undefined,
          reportUrl: typeof j.report_url === 'string' ? j.report_url : undefined,
          reportJsonUrl: typeof j.report_json_url === 'string' ? j.report_json_url : undefined,
          version: typeof j.version === 'number' ? j.version : undefined,
          files: typeof j.files === 'number' ? j.files : undefined,
          totalBytes: typeof j.total_bytes === 'number' ? j.total_bytes : undefined,
          preflightMs:
            typeof (j.preflight as { duration_ms?: number })?.duration_ms === 'number'
              ? (j.preflight as { duration_ms: number }).duration_ms
              : undefined,
        };
      } else {
        result = {
          kind: 'error',
          reason: String(j.reason ?? j.error ?? 'Deploy failed.'),
          blockers: (
            j.preflight as { blockers?: Array<{ rule: string; title: string; detail?: string }> } | undefined
          )?.blockers,
        };
      }
    } catch (err) {
      result = { kind: 'error', reason: err instanceof Error ? err.message : String(err) };
    }
  }

  function handleFile(e: Event) {
    const t = e.target as HTMLInputElement;
    file = t.files?.[0] ?? null;
  }

  async function patchVisibility(next: 'public' | 'unlisted' | 'private') {
    if (result.kind !== 'success') return;
    const res = await fetch(`/api/apps/${encodeURIComponent(result.slug)}/visibility`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visibility_scope: next }),
    });
    if (res.ok) visibility = next;
  }

  async function onCopy() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // clipboard unavailable — silent
    }
  }

  function absoluteUrl(pathOrUrl: string | undefined): string {
    if (!pathOrUrl) return '';
    if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
  }

  $effect(() => {
    if (result.kind !== 'success') {
      liveQrMarkup = null;
      return;
    }
    let cancelled = false;
    void qrSvg(result.liveUrl, { ecc: 'M', size: 176 })
      .then((svg) => {
        if (!cancelled) liveQrMarkup = svg;
      })
      .catch(() => {
        if (!cancelled) liveQrMarkup = null;
      });
    return () => {
      cancelled = true;
    };
  });
</script>

<form onsubmit={handleSubmit} class="form">
  {#if !trialMode}
    <Field label="Slug">
      <div class="slug-row">
        <input id="ship-slug" name="slug" bind:value={slug} pattern="[a-z0-9][a-z0-9\-]*" required class="slug-input" />
        <span class="suffix">/ on shippie.app</span>
      </div>
    </Field>
  {:else}
    <div class="trial-note">
      <span class="field-label">Trial URL</span>
      <p>
        Shippie will choose a temporary <code>trial-*</code> slug and publish it unlisted.
      </p>
    </div>
  {/if}

  <Field label="Zip (built output)">
    <input id="ship-zip" name="zip" type="file" accept=".zip,application/zip" onchange={handleFile} required class="file-input" />
  </Field>

  {#if !trialMode}
    <Field
      label="Where it lives"
      hint={"Auto is best: shippie.json wins, then the existing app row, then Apps."}
    >
      <select id="ship-surface" name="surface" bind:value={surfaceChoice} class="surface-select">
        <option value="auto">Auto</option>
        <option value="featured">App</option>
        <option value="arcade">Game</option>
        <option value="labs">Experiment</option>
      </select>
    </Field>
  {/if}

  {#if !trialMode}
    <fieldset class="choice-set">
      <legend class="field-label">Visibility</legend>
      <label>
        <input type="radio" name="visibility_choice" value="unlisted" bind:group={visibility} />
        <span>
          <strong>Unlisted</strong>
          <small>Live at shippie.app/{slug}; share by link while testing.</small>
        </span>
      </label>
      <label>
        <input type="radio" name="visibility_choice" value="public" bind:group={visibility} />
        <span>
          <strong>Public</strong>
          <small>Listed in Shippie surfaces after policy checks and a maker review pass.</small>
        </span>
      </label>
      <label>
        <input type="radio" name="visibility_choice" value="private" bind:group={visibility} />
        <span>
          <strong>Private</strong>
          <small>Visible only to you until you create invites.</small>
        </span>
      </label>
    </fieldset>
  {/if}

  <button
    type="submit"
    disabled={result.kind === 'submitting' || !file || (!trialMode && !slug)}
    class="btn btn--primary"
  >
    {result.kind === 'submitting' ? 'Shipping…' : trialMode ? 'Ship trial →' : 'Ship it →'}
  </button>

  {#if result.kind === 'success'}
    <div class="success">
      <div class="success-grid">
        <div>
          <p class="success-head">
            ✓ {trialMode ? 'Trial shipped' : 'Shipped'}{result.version ? ` — v${result.version}` : ''}
          </p>
          <p class="live-line">
            Live at
            <a href={result.liveUrl} target="_blank" rel="noreferrer">{result.liveUrl}</a>
          </p>
          <div class="action-row" aria-label="Next actions">
            <a href={result.liveUrl} target="_blank" rel="noreferrer">Open app</a>
            {#if !trialMode}
              <a href={`/maker/apps/${result.slug}`}>Maker</a>
            {/if}
            {#if result.reportUrl || result.deployId}
              <a href={absoluteUrl(result.reportUrl ?? `/maker/apps/${result.slug}/deploys/${result.deployId}`)}>
                Flight Recorder
              </a>
            {/if}
            {#if result.reportJsonUrl}
              <a href={absoluteUrl(result.reportJsonUrl)} target="_blank" rel="noreferrer">Export JSON</a>
            {/if}
          </div>
        </div>
        <div class="qr-panel" aria-label="Install on phone">
          {#if liveQrMarkup}
            <div class="qr">{@html liveQrMarkup}</div>
          {:else}
            <div class="qr-placeholder">QR</div>
          {/if}
          <span>Scan to open on phone</span>
        </div>
      </div>
      {#if result.expiresAt}
        <p>This trial stays live until {new Date(result.expiresAt).toLocaleString()}.</p>
      {/if}
      {#if result.deployId}
        <p>
          Review the App Flight Recorder for policy, package, privacy, security, and proof evidence.
        </p>
      {/if}

      <div class="share-card">
        <div class="share-head">
          <p>{trialMode ? 'Keep this app' : 'Share this app'}</p>
          {#if !trialMode}
            <div class="vis-toggle" role="radiogroup" aria-label="Visibility">
              {#each ['public', 'unlisted', 'private'] as v (v)}
                <button
                  type="button"
                  class:active={visibility === v}
                  onclick={() => patchVisibility(v as 'public' | 'unlisted' | 'private')}>{v}</button>
              {/each}
            </div>
          {/if}
        </div>
        {#if trialMode && result.claimUrl}
          <a class="claim-link" href={result.claimUrl}>Keep this app</a>
        {:else}
          <div class="share-row">
            <input id="ship-share-url" name="share_url" type="text" readonly value={shareUrl} class="share-input" />
            <button type="button" onclick={onCopy} class="copy-btn">{copied ? 'Copied' : 'Copy'}</button>
          </div>
        {/if}
      </div>

      {#if result.files != null || result.totalBytes != null || result.preflightMs != null}
        <p class="meta">
          {#if result.files != null}{result.files} files · {/if}
          {#if result.totalBytes != null}{formatBytes(result.totalBytes)} · {/if}
          {#if result.preflightMs != null}preflight {result.preflightMs}ms{/if}
        </p>
      {/if}
    </div>
  {:else if result.kind === 'error'}
    <div class="error">
      <p class="error-head">✗ {result.reason}</p>
      {#if result.blockers && result.blockers.length > 0}
        <ul>
          {#each result.blockers as b (b.rule + b.title)}
            <li>
              <strong>{b.title}</strong>
              {#if b.detail}
                <span>{b.detail}</span>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</form>

<style>
  .form { display: flex; min-width: 0; max-width: 100%; flex-direction: column; gap: 1rem; }

  /* Shared label style — mirrors Field's .label but scoped to elements
     that can't use the Field component (fieldset legend, trial-note). */
  .field-label {
    display: block;
    font-family: var(--lumen-mono);
    font-size: 10px;
    letter-spacing: 0.04em;
    text-transform: none;
    color: var(--lumen-tan);
    margin-bottom: 7px;
  }

  /* Slug row */
  .slug-row { display: flex; min-width: 0; max-width: 100%; align-items: stretch; }
  .slug-input {
    flex: 1 1 0;
    min-width: 0;
    width: 100%;
    height: 44px;
    padding: 0 0.75rem;
    border: 1px solid var(--lumen-rule);
    background: rgba(237, 228, 211, 0.03);
    font-family: var(--lumen-mono);
    font-size: var(--text-body);
    color: var(--lumen-cream);
    border-radius: var(--lumen-r-md) 0 0 var(--lumen-r-md);
    box-sizing: border-box;
    outline: none;
  }
  .slug-input:focus { border-color: var(--lumen-sunset); }
  .suffix {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 100%;
    height: 44px;
    line-height: 44px;
    padding: 0 0.75rem;
    border: 1px solid var(--lumen-rule);
    border-left: none;
    background: rgba(237, 228, 211, 0.02);
    font-family: var(--lumen-mono);
    font-size: var(--text-small);
    color: var(--lumen-tan);
    border-radius: 0 var(--lumen-r-md) var(--lumen-r-md) 0;
    overflow-wrap: anywhere;
  }

  /* File input */
  .file-input {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    min-height: var(--touch-min, 44px);
    padding: 0.55rem 0.75rem;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    background: rgba(237, 228, 211, 0.03);
    color: var(--lumen-cream);
    box-sizing: border-box;
  }
  .file-input::file-selector-button {
    min-height: 34px;
    margin-right: 0.75rem;
    padding: 0 0.85rem;
    border: 1px solid var(--line);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill-hover);
    color: var(--lumen-cream);
    font: inherit;
    font-size: var(--text-small);
    cursor: pointer;
  }

  /* Surface select */
  .surface-select {
    height: 44px;
    width: 100%;
    padding: 0 0.75rem;
    border: 1px solid var(--lumen-rule);
    background: rgba(237, 228, 211, 0.03);
    font-family: var(--lumen-mono);
    font-size: var(--text-body);
    color: var(--lumen-cream);
    border-radius: var(--lumen-r-md);
    box-sizing: border-box;
    outline: none;
  }
  .surface-select:focus { border-color: var(--lumen-sunset); }

  /* Visibility fieldset */
  .choice-set {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
    display: grid;
    gap: 0.5rem;
  }
  .choice-set > label {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr);
    gap: 0.65rem;
    align-items: start;
    padding: 0.75rem;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    background: rgba(237, 228, 211, 0.03);
  }
  .choice-set input {
    width: 16px;
    height: 16px;
    margin: 2px 0 0;
    accent-color: var(--lumen-sunset);
  }
  .choice-set strong,
  .choice-set small {
    display: block;
    line-height: 1.35;
  }
  .choice-set strong {
    color: var(--lumen-cream);
    font-size: var(--text-small);
  }
  .choice-set small {
    margin-top: 0.15rem;
    color: var(--lumen-faint);
    font-size: var(--text-caption);
  }

  /* Trial note */
  .trial-note {
    min-width: 0;
    border-left: 2px solid var(--lumen-sunset);
    padding-left: 0.75rem;
  }
  .trial-note p {
    margin: 0.25rem 0 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.45;
  }

  /* Submit uses .btn .btn--primary from tokens.css */
  form > .btn { align-self: flex-start; padding: 0 2rem; }

  /* Success block */
  .success {
    min-width: 0;
    max-width: 100%;
    padding: 1rem 1.25rem;
    border: 1px solid rgba(168, 196, 145, 0.35);
    background: rgba(168, 196, 145, 0.06);
    border-radius: var(--lumen-r-md);
    color: var(--lumen-sage);
  }
  .success-head { font-weight: 700; margin: 0; }
  .success-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 1rem;
    align-items: start;
    min-width: 0;
  }
  .success-grid > * { min-width: 0; }
  .live-line { margin-bottom: 0.75rem; overflow-wrap: anywhere; }
  .success a { color: inherit; font-family: var(--lumen-mono); overflow-wrap: anywhere; }
  .action-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .action-row a {
    display: inline-flex;
    min-height: var(--touch-min);
    align-items: center;
    padding: 0 0.75rem;
    border: 1px solid rgba(168, 196, 145, 0.35);
    border-radius: var(--lumen-r-btn);
    background: rgba(237, 228, 211, 0.04);
    text-decoration: none;
    font-size: var(--text-body);
    font-weight: 700;
  }
  .qr-panel {
    width: min(176px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
    color: var(--lumen-tan);
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    text-align: center;
  }
  .qr,
  .qr-placeholder {
    width: 176px;
    height: 176px;
    background: rgba(237, 228, 211, 0.04);
    padding: 8px;
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    box-sizing: border-box;
  }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .qr-placeholder {
    display: grid;
    place-items: center;
    color: var(--lumen-faint);
  }
  .meta { font-family: var(--lumen-mono); font-size: var(--text-caption); color: var(--lumen-tan); margin: 0.5rem 0 0 0; }

  /* Share card */
  .share-card { min-width: 0; max-width: 100%; margin-top: 0.75rem; padding: 0.75rem; background: rgba(237, 228, 211, 0.04); border-radius: var(--lumen-r-md); border: 1px solid var(--lumen-rule); }
  .share-head { display: flex; min-width: 0; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem; }
  .share-head p { font-size: var(--text-caption); color: var(--lumen-cream); margin: 0; font-weight: 600; }
  .vis-toggle { display: inline-flex; flex: 0 1 auto; flex-wrap: wrap; min-width: 0; gap: 2px; padding: 2px; background: rgba(237, 228, 211, 0.05); border-radius: var(--lumen-r-pill); }
  .vis-toggle button {
    background: transparent;
    border: none;
    padding: 4px 10px;
    border-radius: var(--lumen-r-pill);
    font-size: var(--text-caption);
    font-family: var(--lumen-mono);
    cursor: pointer;
    color: var(--lumen-tan);
  }
  .vis-toggle button.active { background: var(--lumen-sage); color: var(--lumen-canvas); }
  .share-row { display: flex; min-width: 0; max-width: 100%; gap: 6px; }
  .share-input {
    flex: 1 1 0;
    min-width: 0;
    width: 100%;
    height: 36px;
    padding: 0 0.625rem;
    font-family: var(--lumen-mono);
    font-size: var(--text-body);
    background: rgba(237, 228, 211, 0.03);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    box-sizing: border-box;
    color: var(--lumen-cream);
    outline: none;
  }
  .copy-btn {
    height: 36px;
    padding: 0 0.875rem;
    background: rgba(237, 228, 211, 0.05);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-btn);
    font-size: var(--text-caption);
    font-family: var(--lumen-mono);
    cursor: pointer;
    color: var(--lumen-tan);
    transition: border-color 0.15s, color 0.15s;
  }
  .copy-btn:hover { border-color: rgba(232, 96, 60, 0.44); color: var(--lumen-sunset); }
  .claim-link {
    display: inline-flex;
    min-height: 36px;
    align-items: center;
    padding: 0 0.75rem;
    background: var(--lumen-sage);
    color: var(--lumen-canvas) !important;
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    font-weight: 700;
    text-decoration: none;
    border-radius: var(--lumen-r-btn);
    max-width: 100%;
    overflow-wrap: anywhere;
  }

  /* Error block */
  .error {
    min-width: 0;
    max-width: 100%;
    padding: 1rem 1.25rem;
    border: 1px solid rgba(212, 69, 46, 0.4);
    background: rgba(212, 69, 46, 0.06);
    border-radius: var(--lumen-r-md);
    color: var(--lumen-rust);
  }
  .error-head { font-weight: 700; margin: 0; }
  .error ul { margin: 0.5rem 0 0 1.25rem; padding: 0; font-family: var(--lumen-mono); font-size: var(--text-caption); }
  .error li + li { margin-top: 0.375rem; }
  .error li span { display: block; margin-top: 0.125rem; color: rgba(212, 69, 46, 0.78); }

  @media (max-width: 640px) {
    form > .btn,
    .copy-btn,
    .claim-link {
      width: 100%;
      justify-content: center;
      box-sizing: border-box;
    }
    .slug-row,
    .share-head,
    .share-row {
      flex-direction: column;
      align-items: stretch;
    }
    .suffix {
      border-left: 1px solid var(--lumen-rule);
      border-top: 0;
      border-radius: 0 0 var(--lumen-r-md) var(--lumen-r-md);
    }
    .slug-input {
      border-radius: var(--lumen-r-md) var(--lumen-r-md) 0 0;
    }
    .success-grid { grid-template-columns: 1fr; }
    .qr-panel { width: min(176px, 100%); align-items: flex-start; }
  }
</style>
