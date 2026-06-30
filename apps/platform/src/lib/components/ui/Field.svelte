<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    label?: string;
    hint?: string;
    children: Snippet;
  }

  let { label, hint, children }: Props = $props();
</script>

<div class="field">
  {#if label}
    <span class="label">{label}</span>
  {/if}
  <div class="control">
    {@render children()}
  </div>
  {#if hint}
    <span class="hint">{hint}</span>
  {/if}
</div>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .label {
    display: block;
    font-family: var(--lumen-mono);
    font-size: 10px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--lumen-tan);
    margin-bottom: 7px;
  }

  .control {
    display: contents;
  }

  .hint {
    display: block;
    font-family: var(--lumen-ui);
    font-size: 11.5px;
    color: var(--lumen-faint);
    margin-top: 6px;
  }
</style>
