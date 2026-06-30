<script lang="ts">
  import type { HTMLSelectAttributes } from 'svelte/elements';
  import type { Snippet } from 'svelte';

  interface Props extends HTMLSelectAttributes {
    value?: string | number;
    children: Snippet;
  }

  let { value = $bindable(''), children, ...rest }: Props = $props();
</script>

<div class="select-wrap">
  <select class="select" bind:value {...rest}>
    {@render children()}
  </select>
  <span class="chevron" aria-hidden="true">
    <svg width="12" height="8" viewBox="0 0 12 8" fill="none">
      <path d="M1 1.5L6 6.5L11 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </span>
</div>

<style>
  .select-wrap {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
  }

  .select {
    width: 100%;
    height: 48px;
    padding: 0 38px 0 14px;
    font-family: var(--lumen-ui);
    font-size: var(--type-body-mobile);
    color: var(--lumen-cream);
    background: rgba(237, 228, 211, 0.03);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    box-shadow: inset 0 1px 0 rgba(0, 0, 0, 0.3);
    cursor: pointer;
    transition:
      border-color 0.2s var(--lumen-ease),
      background 0.2s var(--lumen-ease),
      box-shadow 0.2s var(--lumen-ease);
    outline: none;
    appearance: none;
    -webkit-appearance: none;
  }

  .select:focus-visible {
    border-color: var(--lumen-sunset);
    background: rgba(237, 228, 211, 0.05);
    box-shadow:
      inset 0 1px 0 rgba(0, 0, 0, 0.3),
      0 0 0 3px rgba(232, 96, 60, 0.16);
  }

  .select:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .chevron {
    position: absolute;
    right: 14px;
    color: var(--lumen-tan);
    pointer-events: none;
    display: flex;
    align-items: center;
  }
</style>
