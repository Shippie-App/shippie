<!--
  CollectFields — the Collect create sub-form.

  Bound to parent state via $bindable: the parent owns `collectMode` + `prompt`
  and POSTs them. Two modes: "Just me (private feedback)" seals each response to
  the creator only; "Shared board" seals every pin to a single group key whose
  private half rides in the invite link — anyone with that link reads + adds.
-->
<script lang="ts">
  import type { CollectMode } from '$lib/drops/collect-create';
  import type { CollectFieldType, RawCollectField } from '$lib/drops/collect-fields';

  let {
    collectMode = $bindable<CollectMode>('feedback'),
    prompt = $bindable(''),
    fields = $bindable<RawCollectField[]>([{ label: 'Message', type: 'longtext' }]),
  }: { collectMode?: CollectMode; prompt?: string; fields?: RawCollectField[] } = $props();

  const MAX_FIELDS = 5;
  const FIELD_TYPES: { value: CollectFieldType; label: string }[] = [
    { value: 'longtext', label: 'Long answer' },
    { value: 'text', label: 'Short answer' },
    { value: 'choice', label: 'Yes / No' },
  ];

  function addField() {
    if (fields.length >= MAX_FIELDS) return;
    fields = [...fields, { label: '', type: 'longtext' }];
  }

  function removeField(index: number) {
    fields = fields.filter((_, i) => i !== index);
  }

  // The "Make it a shared board" disclosure is presentational — opening it just
  // reveals the explainer + checkbox. The inner checkbox is the sole mode
  // control: ticking it switches to 'board', un-ticking returns to 'feedback'.
  // `boardOpen` only keeps the disclosure expanded so un-ticking (back to
  // feedback) doesn't snap it shut.
  let boardOpen = $state(collectMode === 'board');

  function setBoard(on: boolean) {
    collectMode = on ? 'board' : 'feedback';
    if (on) boardOpen = true;
  }
</script>

<div class="collect-fields">
  <label class="collect-prompt">
    <span>What do you want to ask?</span>
    <input
      bind:value={prompt}
      name="collect_prompt"
      placeholder="How was it?"
      autocomplete="off"
      maxlength="200"
    />
  </label>
  {#if collectMode === 'feedback'}
    <p class="sealed-note">Sealed so only you can read it.</p>
  {/if}

  {#if collectMode === 'feedback'}
    <details class="opt">
      <summary>Add fields <span class="hint">name · choice · more</span></summary>
      <div class="opt-body">
        <div class="field-builder">
          {#each fields as field, i (i)}
            <div class="field-row">
              <input
                class="field-label"
                bind:value={field.label}
                placeholder="e.g. Name, Coming?, Message"
                autocomplete="off"
                maxlength="60"
                aria-label="Field label"
              />
              <select class="field-type" bind:value={field.type} aria-label="Field type">
                {#each FIELD_TYPES as opt (opt.value)}
                  <option value={opt.value}>{opt.label}</option>
                {/each}
              </select>
              {#if fields.length > 1}
                <button
                  type="button"
                  class="field-remove"
                  onclick={() => removeField(i)}
                  aria-label="Remove field"
                  title="Remove field"
                >×</button>
              {/if}
            </div>
          {/each}
          {#if fields.length < MAX_FIELDS}
            <button type="button" class="field-add" onclick={addField}>+ Add field</button>
          {/if}
          <p class="field-help">Leave the default to just collect a reply, or add your own fields.</p>
        </div>
      </div>
    </details>
  {/if}

  <details class="opt" bind:open={boardOpen}>
    <summary>Make it a shared board <span class="hint">a wall everyone sees</span></summary>
    <div class="opt-body">
      <label class="board-toggle">
        <input
          type="checkbox"
          checked={collectMode === 'board'}
          onchange={(e) => setBoard(e.currentTarget.checked)}
        />
        <span>Turn this into a shared board</span>
      </label>
      <p class="board-help">
        Everyone with the invite link sees the same sealed wall and can add a pin.
        The link carries the key — Shippie can't read the board. Anyone you share
        it with can read and post.
      </p>
    </div>
  </details>
</div>

<style>
  .collect-fields { display: grid; gap: 0.5rem; }
  .collect-prompt { display: grid; gap: 0.25rem; }
  .collect-prompt span { font-size: var(--text-caption); color: var(--text-light); }
  .collect-prompt input {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 0 0.75rem;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .collect-prompt input:focus {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }
  .sealed-note {
    margin: 0;
    font-size: var(--text-caption);
    color: var(--text-light);
    line-height: 1.4;
  }

  /* Folded disclosures — match the <details class="options"> pattern in CreateOptions. */
  .opt {
    border: 1px solid var(--border-light);
    background: var(--surface);
  }
  .opt > summary {
    padding: 0.6rem 0.75rem;
    color: var(--text-secondary);
    font-size: var(--text-small);
    cursor: pointer;
  }
  .opt > summary:hover {
    color: var(--sunset);
  }
  .opt > summary .hint {
    color: var(--text-light);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
  }
  .opt-body {
    display: grid;
    gap: 0.6rem;
    padding: 0 0.75rem 0.75rem;
  }
  .board-toggle {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
    font-size: var(--text-small);
    color: var(--text);
  }
  .board-toggle input {
    width: auto;
    min-height: 0;
    flex: none;
  }
  .board-help {
    margin: 0;
    font-size: var(--text-caption);
    color: var(--text-light);
    line-height: 1.45;
  }

  .field-builder {
    display: grid;
    gap: 0.4rem;
  }
  .field-row {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .field-label {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 44px;
    padding: 0 0.6rem;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .field-type {
    flex: 0 0 auto;
    min-height: 44px;
    padding: 0 0.5rem;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: var(--surface);
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
  }
  .field-remove {
    flex: none;
    width: 44px;
    min-height: 44px;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: var(--surface);
    color: var(--text-light);
    font-size: var(--text-body);
    line-height: 1;
    cursor: pointer;
  }
  .field-add {
    justify-self: start;
    min-height: 44px;
    padding: 0 0.7rem;
    border: 1px solid var(--border-light);
    border-radius: var(--r-row, 11px);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
  }
  .field-remove:hover,
  .field-add:hover {
    color: var(--sunset);
    background: var(--surface-alt);
  }
  .field-label:focus,
  .field-type:focus,
  .field-add:focus-visible,
  .field-remove:focus-visible {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }
  .field-help {
    margin: 0;
    font-size: var(--text-caption);
    color: var(--text-light);
    line-height: 1.4;
  }
</style>
