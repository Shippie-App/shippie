<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  interface Props extends HTMLInputAttributes {
    value?: string | number;
  }

  let { value = $bindable(''), ...rest }: Props = $props();
</script>

<input class="input" bind:value {...rest} />

<style>
  .input {
    width: 100%;
    height: 48px;
    padding: 0 14px;
    font-family: var(--lumen-ui);
    font-size: var(--type-body-mobile);
    color: var(--lumen-cream);
    background: rgba(237, 228, 211, 0.03);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    box-shadow: inset 0 1px 0 rgba(0, 0, 0, 0.3);
    transition:
      border-color 0.2s var(--lumen-ease),
      background 0.2s var(--lumen-ease),
      box-shadow 0.2s var(--lumen-ease);
    outline: none;
    appearance: none;
  }
  .input:focus-visible {
    border-color: var(--lumen-sunset);
    background: rgba(237, 228, 211, 0.05);
    box-shadow:
      inset 0 1px 0 rgba(0, 0, 0, 0.3),
      0 0 0 3px rgba(232, 96, 60, 0.16);
  }
  .input::placeholder {
    color: var(--lumen-faint);
  }
  .input:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
