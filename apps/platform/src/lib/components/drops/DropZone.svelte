<!--
  DropZone — the drag-and-drop + click-to-pick + paste target for a Drop.
  Emits a chosen File via `onfile`; the parent owns all create/privacy logic.
  Pure view + a single chosen-file event (no submit/privacy semantics live here).
-->
<script lang="ts">
  import { SHAREABLE_ACCEPT_ATTR } from '$lib/drops/accepted-types';

  let {
    onfile,
    dragActive = $bindable(false),
    hasFile = false,
    children,
  }: {
    onfile: (file: File | null) => void;
    dragActive?: boolean;
    hasFile?: boolean;
    children?: import('svelte').Snippet;
  } = $props();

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
    onfile(event.dataTransfer?.files?.[0] ?? null);
  }
  function onPick(event: Event) {
    onfile((event.currentTarget as HTMLInputElement).files?.[0] ?? null);
  }
</script>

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
  {#if hasFile && children}
    {@render children()}
  {:else}
    <span class="file-prompt">Drag, paste, choose</span>
  {/if}
  <input
    name="file"
    type="file"
    accept={SHAREABLE_ACCEPT_ATTR}
    aria-label="Choose a file to ship"
    onchange={onPick}
  />
</div>

<style>
  .file-pick {
    position: relative;
    min-height: 128px;
    display: grid;
    place-items: center;
    padding: 1rem 1.2rem;
    border: 1px solid color-mix(in srgb, var(--line) 82%, transparent);
    border-radius: var(--lumen-r-lg);
    background:
      linear-gradient(180deg, rgba(237, 228, 211, 0.036), rgba(237, 228, 211, 0.012)),
      var(--matte-fill);
    color: var(--text-secondary);
    text-align: center;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
    transition: border-color 0.16s ease, background 0.16s ease, transform 0.16s ease;
  }
  .file-pick.dragging {
    border-color: var(--sunset);
    background:
      linear-gradient(180deg, rgba(232, 96, 60, 0.08), rgba(232, 96, 60, 0.025)),
      var(--matte-fill-hover);
    color: var(--sunset);
    transform: translateY(-1px);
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
    max-width: 22rem;
  }
  @media (max-width: 640px) {
    .file-pick {
      min-height: 116px;
      border-radius: var(--sg-r-btn);
    }
  }
</style>
