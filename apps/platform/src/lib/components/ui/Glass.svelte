<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    level?: 0 | 1 | 2;
    glow?: boolean;
    radius?: 'sm' | 'md' | 'lg' | 'xl' | 'pill';
    as?: 'div' | 'section' | 'article' | 'aside' | 'button';
    class?: string;
    children?: Snippet;
    onclick?: (event: MouseEvent) => void;
    'aria-label'?: string;
  }

  let {
    level = 1,
    glow = false,
    radius = 'lg',
    as = 'div',
    class: className = '',
    children,
    onclick,
    'aria-label': ariaLabel,
  }: Props = $props();

  const classes = $derived(`sg-glass sg-glass-${level} radius-${radius}${glow ? ' sg-glass--glow' : ''}${className ? ` ${className}` : ''}`);
</script>

{#if as === 'section'}
  <section class={classes} aria-label={ariaLabel}>
    {@render children?.()}
  </section>
{:else if as === 'article'}
  <article class={classes} aria-label={ariaLabel}>
    {@render children?.()}
  </article>
{:else if as === 'aside'}
  <aside class={classes} aria-label={ariaLabel}>
    {@render children?.()}
  </aside>
{:else if as === 'button'}
  <button type="button" class={classes} {onclick} aria-label={ariaLabel}>
    {@render children?.()}
  </button>
{:else}
  <div class={classes} aria-label={ariaLabel}>
    {@render children?.()}
  </div>
{/if}

<style>
  .radius-sm { border-radius: var(--sg-r-sm); }
  .radius-md { border-radius: var(--sg-r-md); }
  .radius-lg { border-radius: var(--sg-r-lg); }
  .radius-xl { border-radius: var(--sg-r-xl); }
  .radius-pill { border-radius: var(--sg-r-pill); }
  button.sg-glass {
    color: inherit;
    font: inherit;
    cursor: pointer;
    text-align: inherit;
  }
  button.sg-glass:active {
    transform: scale(0.985);
  }
</style>
