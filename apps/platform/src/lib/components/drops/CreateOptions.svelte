<!--
  CreateOptions — the calm-create disclosure.

  Everything a non-technical person never needs to touch lives here, behind a
  single closed-by-default `<details>`: the expiry presets, "Let people respond"
  (+ CollectFields), an optional name, and "…or write a page instead." All state
  is owned by CreatePanel and bound in via $bindable props — this component only
  moves the controls, it never POSTs or changes the submit body.
-->
<script lang="ts">
  import CollectFields from './CollectFields.svelte';
  import type { CollectMode } from '$lib/drops/collect-create';
  import type { RawCollectField } from '$lib/drops/collect-fields';
  import { ttlPresetsFor, clampCustomDays } from '$lib/drops/ttl-presets';

  let {
    ttlHours = $bindable(24),
    respond = $bindable(false),
    collectMode = $bindable<CollectMode>('feedback'),
    prompt = $bindable(''),
    collectFields = $bindable<RawCollectField[]>([{ label: 'Message', type: 'longtext' }]),
    replyCta = $bindable(''),
    title = $bindable(''),
    textKind = $bindable<'html' | 'svg'>('html'),
    text = $bindable(''),
    maxTtlHours = 24,
    signedIn = false,
    placeholderTitle = '',
    hasFile = false,
  }: {
    ttlHours?: number;
    respond?: boolean;
    collectMode?: CollectMode;
    prompt?: string;
    collectFields?: RawCollectField[];
    replyCta?: string;
    title?: string;
    textKind?: 'html' | 'svg';
    text?: string;
    maxTtlHours?: number;
    signedIn?: boolean;
    placeholderTitle?: string;
    /** When a file is chosen, the write-a-page editor is hidden (file wins). */
    hasFile?: boolean;
  } = $props();

  // Expiry presets — derived from maxTtlHours so anon users see only ≤24h
  // while signed-in users see all presets up to 365d (server caps at 9600h).
  const TTL_PRESETS = $derived(ttlPresetsFor(maxTtlHours));
</script>

<details class="options">
  <summary>
    <span>Options</span>
    <span class="hint">
      {ttlHours < 24 ? `${ttlHours}h` : ttlHours === 24 ? '24h' : `${Math.floor(ttlHours / 24)}d`} · {respond ? 'replies on' : 'replies off'}
    </span>
  </summary>

  <div class="options-body">
    <div class="ttl-field">
      <span class="ttl-label">Expires</span>
      <div class="segmented ttl-presets" role="group" aria-label="Goes away after">
        {#each TTL_PRESETS as preset (preset.hours)}
          {@const locked = preset.hours > maxTtlHours}
          <button
            type="button"
            class:active={ttlHours === preset.hours}
            disabled={locked}
            aria-pressed={ttlHours === preset.hours}
            title={locked && !signedIn ? 'Use a phrase or email to keep a shipped link longer than 24h' : ''}
            onclick={() => (ttlHours = preset.hours)}
          >{preset.label}</button>
        {/each}
      </div>
      {#if !signedIn}
        <span class="ttl-hint">Use a phrase or email for longer links.</span>
      {/if}
      {#if signedIn}
        <label class="ttl-custom">
          <span>or set days</span>
          <input type="number" min="1" max={Math.floor(maxTtlHours / 24)} placeholder="e.g. 120"
            onchange={(e) => (ttlHours = clampCustomDays(+e.currentTarget.value, maxTtlHours) * 24)} />
        </label>
      {/if}
    </div>

    <div class="respond-block">
      <label class="respond-toggle">
        <input type="checkbox" bind:checked={respond} />
        <span class="respond-copy">
          <strong>Let people respond</strong>
          <small>Collect private replies on the same link.</small>
        </span>
      </label>
      {#if respond}
        <CollectFields bind:collectMode bind:prompt bind:fields={collectFields} />
        <label class="name-field">
          <span>Reply button label (optional)</span>
          <input bind:value={replyCta} placeholder="Reply →" autocomplete="off" />
        </label>
      {/if}
    </div>

    <label class="name-field">
      <span>Name</span>
      <input bind:value={title} name="title" placeholder={placeholderTitle} autocomplete="off" />
    </label>

    {#if !hasFile}
      <details class="write-instead">
        <summary>Write page</summary>
        <div class="segmented compact text-kind" aria-label="What are you writing">
          <button type="button" class:active={textKind === 'html'} onclick={() => (textKind = 'html')}>Web page</button>
          <button type="button" class:active={textKind === 'svg'} onclick={() => (textKind = 'svg')}>SVG</button>
        </div>
        <textarea
          bind:value={text}
          name={textKind === 'svg' ? 'svg' : 'html'}
          spellcheck="false"
          aria-label={textKind === 'svg' ? 'SVG source' : 'Web page (HTML) source'}
        ></textarea>
      </details>
    {/if}
  </div>
</details>

<style>
  .options {
    border: 0;
    border-top: 1px solid color-mix(in srgb, var(--line) 78%, transparent);
    background: transparent;
    overflow: visible;
  }
  .options > summary {
    min-height: var(--touch-min);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0;
    color: var(--text-secondary);
    font-size: var(--text-small);
    cursor: pointer;
    list-style: none;
  }
  .options > summary::-webkit-details-marker {
    display: none;
  }
  .options > summary:hover {
    color: var(--sunset);
  }
  .options > summary .hint {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    white-space: nowrap;
  }
  .options-body {
    display: grid;
    gap: 0;
    padding: 0 0 0.2rem;
  }
  .ttl-field {
    display: grid;
    gap: 0.45rem;
    padding-top: 0.75rem;
  }
  .ttl-label {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  .ttl-presets {
    grid-template-columns: repeat(4, minmax(44px, 1fr));
  }
  .ttl-presets button:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }
  .ttl-hint {
    color: var(--text-light);
    font-size: var(--text-caption);
  }
  .name-field {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .name-field span {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  input,
  textarea {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: color-mix(in srgb, var(--matte-fill) 70%, transparent);
    color: var(--text);
    font: inherit;
  }
  input {
    padding: 0 0.75rem;
  }
  textarea {
    min-height: 240px;
    resize: vertical;
    padding: 0.8rem;
    font-family: var(--font-mono);
    font-size: var(--text-small);
    line-height: 1.45;
  }
  input:focus,
  textarea:focus,
  button:focus-visible {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }
  .segmented {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.38rem;
  }
  .text-kind {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .segmented.compact {
    max-width: 320px;
  }
  .segmented button {
    min-height: 44px;
    border: 1px solid color-mix(in srgb, var(--line) 76%, transparent);
    border-radius: var(--sg-r-btn);
    background: color-mix(in srgb, var(--matte-fill) 78%, transparent);
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
  }
  .segmented button.active,
  .segmented button:hover {
    color: var(--sunset);
    background: var(--matte-fill-hover);
    border-color: color-mix(in srgb, var(--sunset) 45%, var(--line));
  }
  .write-instead {
    margin-top: 0.85rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--line);
    background: transparent;
  }
  .write-instead summary {
    min-height: var(--touch-min);
    display: inline-flex;
    align-items: center;
    color: var(--text-secondary);
    font-size: var(--text-small);
    cursor: pointer;
    list-style: none;
  }
  .write-instead summary::-webkit-details-marker { display: none; }
  .write-instead summary:hover {
    color: var(--sunset);
  }
  .write-instead .segmented,
  .write-instead textarea {
    margin: 0 0 0.75rem;
    width: auto;
  }
  .respond-block {
    display: grid;
    gap: 0.6rem;
    margin-top: 0.85rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--line);
    background: transparent;
  }
  .respond-toggle {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    cursor: pointer;
  }
  .respond-toggle input {
    width: auto;
    min-width: 0;
    min-height: 0;
    margin-top: 0.2rem;
    flex: none;
  }
  .respond-copy {
    display: grid;
    gap: 0.15rem;
  }
  .respond-copy strong {
    font-size: var(--text-small);
    color: var(--text);
  }
  .respond-copy small {
    color: var(--text-light);
    font-size: var(--text-caption);
    line-height: 1.45;
  }
</style>
