<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'open';
    size?: 'sm' | 'md' | 'lg';
    href?: string;
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    onclick?: (e: MouseEvent) => void;
    children?: Snippet;
    target?: string;
    rel?: string;
    'aria-label'?: string;
  }

  let {
    variant = 'primary',
    size = 'md',
    href,
    type = 'button',
    disabled = false,
    onclick,
    children,
    target,
    rel,
    'aria-label': ariaLabel,
  }: Props = $props();
</script>

{#if href}
  <a
    {href}
    {target}
    {rel}
    aria-label={ariaLabel}
    class="btn variant-{variant} size-{size}"
  >
    {#if children}{@render children()}{/if}
  </a>
{:else}
  <button
    {type}
    {disabled}
    {onclick}
    aria-label={ariaLabel}
    class="btn variant-{variant} size-{size}"
  >
    {#if children}{@render children()}{/if}
  </button>
{/if}

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    font-family: var(--font-body);
    font-weight: 600;
    min-height: var(--touch-min, 44px);
    border-radius: var(--lumen-r-pill, 999px);
    cursor: pointer;
    box-shadow: 0 1px 0 rgba(237, 228, 211, 0.05) inset;
    transition:
      transform var(--sg-fast) var(--sg-ease-spring),
      background var(--sg-medium) var(--sg-ease-smooth),
      border-color var(--sg-medium) var(--sg-ease-smooth),
      color var(--sg-medium) var(--sg-ease-smooth),
      box-shadow var(--sg-medium) var(--sg-ease-smooth);
    text-decoration: none;
    border: 1px solid transparent;
    white-space: nowrap;
  }
  .btn:disabled { opacity: 0.6; cursor: not-allowed; }
  .btn:active:not(:disabled) { transform: scale(0.97); }

  .size-sm { padding: 0.5rem 1.125rem; font-size: var(--text-small); }
  .size-md { padding: 0.75rem 1.5rem; font-size: var(--text-body); }
  .size-lg { padding: 1rem 2.5rem; font-size: var(--text-lede); }

  .variant-primary {
    background: var(--sunset);
    color: var(--sg-sunset-ink);
    border-color: var(--sunset);
    box-shadow:
      0 1px 0 rgba(255, 255, 255, 0.18) inset,
      0 20px 40px -24px rgba(232, 96, 60, 0.8);
  }
  .variant-primary:hover {
    background: var(--sunset-hover);
    border-color: var(--sunset-hover);
  }

  .variant-secondary {
    background: var(--matte-fill);
    color: var(--text);
    border-color: var(--line);
  }
  .variant-secondary:hover {
    background: var(--matte-fill-hover);
    border-color: var(--line-hi);
    color: var(--sunset);
  }

  .variant-open {
    background:
      linear-gradient(180deg, rgba(237, 228, 211, 0.035), rgba(237, 228, 211, 0.012)),
      rgba(12, 10, 8, 0.18);
    color: var(--sunset);
    border-color: color-mix(in srgb, var(--sunset) 46%, var(--line));
    box-shadow:
      inset 0 1px 0 rgba(237, 228, 211, 0.08),
      0 18px 36px -30px rgba(232, 96, 60, 0.7);
  }
  .variant-open:hover {
    background:
      linear-gradient(180deg, rgba(232, 96, 60, 0.12), rgba(232, 96, 60, 0.04)),
      rgba(12, 10, 8, 0.26);
    border-color: var(--sunset);
    color: var(--sg-cream);
  }

  .variant-ghost {
    background: transparent;
    color: var(--text-secondary);
    border-color: transparent;
  }
  .variant-ghost:hover { color: var(--text); }

  .variant-danger {
    background: rgba(212, 69, 46, 0.08);
    color: var(--sg-rust);
    border-color: rgba(212, 69, 46, 0.36);
  }
  .variant-danger:hover {
    background: var(--sg-rust);
    color: var(--sg-cream);
  }

  @media (prefers-reduced-transparency: reduce) {
    .variant-secondary {
      background: var(--sg-pitch);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
</style>
