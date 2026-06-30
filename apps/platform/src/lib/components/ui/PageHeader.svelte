<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    eyebrow?: string;
    crumb?: string;
    title: string;
    accent?: string;
    actions?: Snippet;
    rule?: boolean;
  }

  let {
    eyebrow,
    crumb,
    title,
    accent,
    actions,
    rule = false,
  }: Props = $props();
</script>

<header class="page-header" class:rule>
  <div class="page-header__left">
    {#if eyebrow || crumb}
      <p class="page-header__eyebrow" aria-label={crumb ? `${eyebrow ? eyebrow + ' · ' : ''}${crumb}` : eyebrow}>
        {#if eyebrow}<span class="page-header__eyebrow-segment">{eyebrow}</span>{/if}
        {#if eyebrow && crumb}<span class="page-header__sep" aria-hidden="true"> · </span>{/if}
        {#if crumb}<strong class="page-header__crumb">{crumb}</strong>{/if}
      </p>
    {/if}
    <h1 class="page-header__title">
      {title}{#if accent}<em class="page-header__accent"> {accent}</em>{/if}
    </h1>
  </div>
  {#if actions}
    <div class="page-header__actions">
      {@render actions()}
    </div>
  {/if}
</header>

<style>
  .page-header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 0.65rem;
  }

  .page-header.rule {
    border-bottom: 1px solid var(--lumen-rule);
  }

  .page-header__left {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .page-header__eyebrow {
    margin: 0;
    font-family: var(--lumen-mono);
    font-size: 0.625rem; /* 10px */
    font-weight: 500;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    color: var(--lumen-faint);
    line-height: 1.6;
  }

  .page-header__eyebrow-segment {
    color: var(--lumen-faint);
  }

  .page-header__sep {
    color: var(--lumen-faint);
    opacity: 0.6;
  }

  .page-header__crumb {
    font-weight: 500;
    color: var(--lumen-tan);
  }

  .page-header__title {
    margin: 0;
    font-family: var(--lumen-serif);
    font-size: 2.125rem; /* 34px — matches blend2 masthead */
    font-weight: 300;
    letter-spacing: -0.025em;
    line-height: 1.05;
    color: var(--lumen-cream);
  }

  .page-header__accent {
    font-style: italic;
    font-weight: 400;
  }

  .page-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
  }
</style>
