<script lang="ts">
  import type { HTMLTextareaAttributes } from 'svelte/elements';

  interface Props extends HTMLTextareaAttributes {
    value?: string;
    rows?: number;
  }

  let { value = $bindable(''), rows = 4, ...rest }: Props = $props();
</script>

<textarea class="textarea" bind:value {rows} {...rest}></textarea>

<style>
  .textarea {
    width: 100%;
    padding: 12px 14px;
    font-family: var(--lumen-ui);
    font-size: var(--type-body-mobile);
    line-height: 1.5;
    color: var(--lumen-cream);
    background: rgba(237, 228, 211, 0.03);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    box-shadow: inset 0 1px 0 rgba(0, 0, 0, 0.3);
    resize: vertical;
    transition:
      border-color 0.2s var(--lumen-ease),
      background 0.2s var(--lumen-ease),
      box-shadow 0.2s var(--lumen-ease);
    outline: none;
    appearance: none;
  }

  .textarea:focus-visible {
    border-color: var(--lumen-sunset);
    background: rgba(237, 228, 211, 0.05);
    box-shadow:
      inset 0 1px 0 rgba(0, 0, 0, 0.3),
      0 0 0 3px rgba(232, 96, 60, 0.16);
  }

  .textarea::placeholder {
    color: var(--lumen-faint);
  }

  .textarea:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    resize: none;
  }
</style>
