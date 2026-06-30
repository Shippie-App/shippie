<script lang="ts">
  /**
   * CommandPalette — the global ⌘K surface, always mounted in +layout.svelte so
   * the keystroke REVEALS it rather than constructing it. It does not own its
   * results; the layout feeds a typed PaletteItem[] (apps + actions) and
   * the palette ranks/groups/keyboards over them via palette-model.ts.
   *
   * Guard: it must NOT open while an in-tool focused/immersive shell is active —
   * that shell has its OWN ⌘K (handleFocusedShellKeydown in dock/+page.svelte).
   * We detect that via the html[data-shippie-immersive] attribute the dock sets,
   * plus the focused/run route shapes.
   */
  import { tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import {
    buildPaletteView,
    moveActiveIndex,
    defaultSuggestedActions,
    type PaletteItem,
  } from './palette-model';

  interface Props {
    /** Catalogue the palette ranks over (tools/apps + actions). The layout
     *  feeds this; defaults to the built-in suggested actions only. */
    items?: PaletteItem[];
    /** Suggested actions for the empty-query state. */
    suggested?: PaletteItem[];
    /** Host hook for named actions ('new-drop', 'ask-ai', …). Return true if
     *  handled; unhandled actions fall back to navigation/no-op. */
    onAction?: (item: PaletteItem) => boolean | void;
  }

  let {
    items = defaultSuggestedActions(),
    suggested = defaultSuggestedActions(),
    onAction,
  }: Props = $props();

  const RECENTS_KEY = 'shippie:palette:recents:v1';
  const MAX_RECENTS = 6;

  let open = $state(false);
  let query = $state('');
  let activeIndex = $state(0);
  let inputEl = $state<HTMLInputElement | undefined>();
  let listEl = $state<HTMLElement | undefined>();
  let recents = $state<PaletteItem[]>([]);

  const view = $derived(
    buildPaletteView({ items, query, recents, suggested }),
  );
  const activeId = $derived(view.flat[activeIndex]?.id ?? '');

  // Don't fire the global palette while an in-tool focused shell owns ⌘K.
  function immersiveShellActive(): boolean {
    if (typeof document === 'undefined') return false;
    if (document.documentElement.dataset.shippieImmersive === 'true') return true;
    const url = $page?.url;
    if (!url) return false;
    if (url.pathname.startsWith('/run')) return true;
    if ((url.pathname === '/container' || url.pathname === '/dock' || url.pathname === '/apps') && url.searchParams.get('focused') === '1') {
      return true;
    }
    return false;
  }

  function loadRecents(): PaletteItem[] {
    try {
      const raw = localStorage.getItem(RECENTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as PaletteItem[];
      return Array.isArray(parsed)
        ? parsed.filter((i) => typeof i?.id === 'string' && typeof i?.label === 'string').slice(0, MAX_RECENTS)
        : [];
    } catch {
      return [];
    }
  }

  function saveRecents(rows: PaletteItem[]) {
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(rows));
    } catch {
      /* private mode — recents are best-effort */
    }
  }

  function rememberRecent(item: PaletteItem) {
    if (item.action === 'ask-ai') return;
    const next = [item, ...recents.filter((r) => r.id !== item.id)].slice(0, MAX_RECENTS);
    recents = next;
    saveRecents(next);
  }

  export function removeRecent(id: string) {
    const next = recents.filter((r) => r.id !== id);
    recents = next;
    saveRecents(next);
    activeIndex = 0;
  }

  export function openPalette() {
    if (immersiveShellActive()) return;
    recents = loadRecents();
    open = true;
    query = '';
    activeIndex = 0;
    void focusInput();
  }

  export function closePalette() {
    open = false;
    query = '';
    activeIndex = 0;
  }

  function togglePalette() {
    if (open) closePalette();
    else openPalette();
  }

  async function focusInput() {
    await tick();
    inputEl?.focus();
  }

  function onWindowKeydown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K')) {
      if (!open && immersiveShellActive()) return; // let the in-tool ⌘K win
      event.preventDefault();
      togglePalette();
    }
  }

  function onInput() {
    // Sync, no debounce — highlight resets to the first row instantly.
    activeIndex = 0;
  }

  async function onInputKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = moveActiveIndex(activeIndex, 1, view.flat.length);
      await scrollActiveIntoView();
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = moveActiveIndex(activeIndex, -1, view.flat.length);
      await scrollActiveIntoView();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const item = view.flat[activeIndex];
      if (item) activate(item);
    }
  }

  async function scrollActiveIntoView() {
    await tick();
    if (!listEl || !activeId) return;
    const el = listEl.querySelector<HTMLElement>(`#${cssId(activeId)}`);
    el?.scrollIntoView({ block: 'nearest' });
  }

  function optionId(id: string): string {
    return `palette-opt-${id}`;
  }
  function cssId(id: string): string {
    return CSS?.escape ? CSS.escape(optionId(id)) : optionId(id);
  }

  function activate(item: PaletteItem) {
    rememberRecent(item);
    const handled = onAction?.(item);
    if (handled) {
      closePalette();
      return;
    }
    if (item.href) {
      closePalette();
      void goto(item.href);
      return;
    }
    // Unhandled named action with no href (e.g. ask-ai when host didn't wire
    // it) — close gracefully rather than dead-end.
    closePalette();
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if open}
  <div
    class="palette-scrim"
    role="presentation"
    onclick={closePalette}
    onkeydown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') closePalette();
    }}
  ></div>
  <div class="palette" role="dialog" aria-modal="true" aria-label="Command palette">
    <div class="palette-input">
      <span class="prompt" aria-hidden="true">⌘K</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:this={inputEl}
        bind:value={query}
        oninput={onInput}
        onkeydown={onInputKeydown}
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-listbox"
        aria-activedescendant={activeId ? optionId(activeId) : undefined}
        aria-autocomplete="list"
        placeholder="Search apps, shipped items, actions…"
        autocomplete="off"
        spellcheck="false"
        autofocus
      />
    </div>

    <div bind:this={listEl} id="palette-listbox" role="listbox" class="palette-list" aria-label="Results">
      {#if view.topResult}
        {@const item = view.topResult}
        <p class="group-label">Top result</p>
        <div
          id={optionId(item.id)}
          role="option"
          aria-selected={activeIndex === 0}
          class="option"
          class:active={view.flat[activeIndex]?.id === item.id}
          onclick={() => activate(item)}
          onkeydown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              activeIndex = 0;
              activate(item);
            }
          }}
          onmousemove={() => (activeIndex = 0)}
          tabindex="-1"
        >
          <span class="option-label">{item.label}</span>
          {#if item.hint}<span class="option-hint">{item.hint}</span>{/if}
        </div>
      {/if}

      {#each view.groups as group (group.label)}
        <p class="group-label">{group.label}</p>
        {#each group.items as item (item.id)}
          {@const flatIndex = view.flat.findIndex((f) => f === item)}
          <div
            id={optionId(item.id)}
            role="option"
            aria-selected={activeIndex === flatIndex}
            class="option"
            class:active={activeIndex === flatIndex}
            onclick={() => activate(item)}
            onkeydown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                activeIndex = flatIndex;
                activate(item);
              }
            }}
            onmousemove={() => (activeIndex = flatIndex)}
            tabindex="-1"
          >
            <span class="option-label">{item.label}</span>
            {#if item.hint}<span class="option-hint">{item.hint}</span>{/if}
            {#if view.isEmptyQuery && group.label === 'Recent'}
              <button
                type="button"
                class="recent-remove"
                aria-label={`Remove ${item.label} from recents`}
                title="Remove from recents"
                onclick={(e) => {
                  e.stopPropagation();
                  removeRecent(item.id);
                }}
              >×</button>
            {/if}
          </div>
        {/each}
      {/each}
    </div>
  </div>
{/if}

<style>
  .palette-scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.58);
    backdrop-filter: blur(3px);
    z-index: 1200;
  }
  .palette {
    position: fixed;
    top: 12vh;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1201;
    width: min(560px, calc(100vw - 2rem));
    max-height: 70dvh;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    border: 1px solid var(--border);
    background: var(--bg-pure);
    box-shadow:
      0 24px 70px -16px rgba(0, 0, 0, 0.85),
      0 6px 20px rgba(0, 0, 0, 0.5);
  }
  .palette-input {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0 0.85rem;
    border-bottom: 1px solid var(--border-light);
  }
  .prompt {
    flex: none;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    color: var(--text-light);
    letter-spacing: 0;
  }
  .palette-input input {
    flex: 1;
    min-width: 0;
    min-height: 52px;
    border: 0;
    border-radius: var(--r-row, 11px);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-body);
  }
  .palette-input input:focus {
    outline: none;
  }
  .palette-list {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-bottom: 0.4rem;
  }
  .group-label {
    margin: 0;
    padding: 0.7rem 0.85rem 0.3rem;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0;
    color: var(--text-light);
  }
  .option {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 44px;
    padding: 0 0.85rem;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .option.active {
    color: var(--text);
    background: var(--surface-alt);
  }
  .option-label {
    color: inherit;
    font-size: var(--text-small);
  }
  .option.active .option-label {
    color: var(--sunset);
  }
  .option-hint {
    margin-left: auto;
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0;
  }
  .recent-remove {
    margin-left: 0.4rem;
    flex: none;
    width: 28px;
    height: 28px;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: transparent;
    color: var(--text-light);
    font: inherit;
    line-height: 1;
    cursor: pointer;
  }
  .recent-remove:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .option-hint + .recent-remove {
    margin-left: 0.4rem;
  }
</style>
