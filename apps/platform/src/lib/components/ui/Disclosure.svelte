<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    summary: string;
    open?: boolean;
    children: Snippet;
  }

  let { summary, open = false, children }: Props = $props();
</script>

<details class="disclosure" bind:open>
  <summary class="summary">
    <span class="label">{summary}</span>
    <svg class="chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </summary>
  <div class="body">
    {@render children()}
  </div>
</details>

<style>
  .disclosure {
    /* No heavy box — just the rule border and body glass on expand */
    border-bottom: 1px solid var(--lumen-rule);
  }

  /* Remove native marker */
  .summary {
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-sm);
    padding: var(--space-sm) 0;
    cursor: pointer;
    user-select: none;
    /* Suppress Safari's default disclosure triangle */
    -webkit-appearance: none;
    appearance: none;
  }
  .summary::-webkit-details-marker { display: none; }

  .label {
    font-family: var(--lumen-mono);
    font-size: var(--text-caption);
    font-weight: 500;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-tan);
    line-height: 1;
  }

  .summary:hover .label {
    color: var(--lumen-cream);
  }

  .chevron {
    color: var(--lumen-faint);
    flex-shrink: 0;
    transform: rotate(0deg);
    transition: transform 200ms var(--lumen-ease), color 150ms var(--lumen-ease);
  }

  .disclosure[open] .chevron {
    transform: rotate(180deg);
    color: var(--lumen-tan);
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron {
      transition: none;
    }
  }

  .body {
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-md);
    background:
      linear-gradient(180deg, rgba(236, 227, 210, 0.05), rgba(236, 227, 210, 0.015) 60%),
      rgba(20, 17, 13, 0.45);
    padding: var(--space-md) var(--space-lg);
    margin-bottom: var(--space-sm);
    /* Reduced-motion: no animation on open */
  }
</style>
