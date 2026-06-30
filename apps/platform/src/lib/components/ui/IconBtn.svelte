<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    label: string;
    tone?: 'glass' | 'sunset' | 'danger';
    href?: string;
    onclick?: (event: MouseEvent) => void;
    children?: Snippet;
  }

  let { label, tone = 'glass', href, onclick, children }: Props = $props();
</script>

{#if href}
  <a class="icon-btn tone-{tone}" {href} aria-label={label} title={label}>
    {@render children?.()}
  </a>
{:else}
  <button type="button" class="icon-btn tone-{tone}" aria-label={label} title={label} {onclick}>
    {@render children?.()}
  </button>
{/if}

<style>
  .icon-btn {
    display: inline-grid;
    place-items: center;
    width: var(--touch-min, 44px);
    height: var(--touch-min, 44px);
    border: 1px solid var(--sg-border);
    border-radius: var(--sg-r-btn);
    background: var(--matte-fill);
    color: var(--sg-cream);
    font: inherit;
    text-decoration: none;
    cursor: pointer;
    transition:
      transform var(--sg-fast) var(--sg-ease-spring),
      border-color var(--sg-medium) var(--sg-ease-smooth),
      color var(--sg-medium) var(--sg-ease-smooth),
      box-shadow var(--sg-medium) var(--sg-ease-smooth);
  }
  .icon-btn:hover {
    background: var(--matte-fill-hover);
    border-color: var(--line-hi);
    color: var(--sg-sunset);
    box-shadow: var(--lift-1);
  }
  .icon-btn:active {
    transform: scale(0.97);
  }
  .tone-sunset {
    background: var(--sg-sunset);
    border-color: var(--sg-sunset);
    color: var(--sg-sunset-ink);
  }
  .tone-danger {
    color: var(--sg-rust);
    border-color: rgba(212, 69, 46, 0.36);
    background: rgba(212, 69, 46, 0.08);
  }
</style>
