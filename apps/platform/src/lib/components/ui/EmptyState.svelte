<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    title?: string;
    body?: string;
    /** @deprecated use `actions` snippet — kept for back-compat */
    actionLabel?: string;
    /** @deprecated use `actions` snippet — kept for back-compat */
    actionHref?: string;
    /** Optional icon area — render an SIcon or any SVG glyph here. */
    icon?: Snippet;
    /** Optional action row rendered below body. */
    actions?: Snippet;
    /** Forwarded child content (legacy slot). */
    children?: Snippet;
  }

  let {
    title = 'Nothing here yet.',
    body = '',
    actionLabel = '',
    actionHref = '',
    icon,
    actions,
    children,
  }: Props = $props();
</script>

<div class="empty-state" role="status">
  {#if icon}
    <div class="icon-glass" aria-hidden="true">
      {@render icon()}
    </div>
  {/if}

  <h3 class="title">{title}</h3>
  {#if body}<p class="body">{body}</p>{/if}

  {#if actions}
    <div class="actions">
      {@render actions()}
    </div>
  {:else if actionLabel && actionHref}
    <a class="action-link" href={actionHref}>{actionLabel} →</a>
  {/if}

  {#if children}{@render children()}{/if}
</div>

<style>
  .empty-state {
    padding: var(--space-2xl) var(--space-xl);
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-md);
  }

  /* Icon-in-glass tile */
  .icon-glass {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 64px;
    height: 64px;
    border-radius: var(--lumen-r-md);
    background:
      linear-gradient(180deg, rgba(236, 227, 210, 0.07), rgba(236, 227, 210, 0.02) 60%),
      rgba(20, 17, 13, 0.55);
    border: 1px solid var(--lumen-rule);
    box-shadow:
      0 1px 0 rgba(255, 228, 200, 0.08) inset,
      0 -1px 0 rgba(0, 0, 0, 0.4) inset,
      0 12px 28px -14px rgba(0, 0, 0, 0.7);
    opacity: 0.72;
    margin-bottom: var(--space-xs);
  }

  .title {
    font-family: var(--lumen-serif);
    font-size: var(--text-subhead);
    font-weight: 400;
    letter-spacing: -0.012em;
    color: var(--lumen-cream);
    margin: 0;
    line-height: 1.3;
  }

  .body {
    font-family: var(--lumen-ui);
    color: var(--lumen-tan);
    font-size: var(--text-small);
    max-width: 44ch;
    margin: 0;
    line-height: 1.6;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-sm);
    margin-top: var(--space-xs);
  }

  /* Legacy action link — kept for back-compat */
  .action-link {
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
    padding: 0.55rem 1rem;
    border-radius: var(--lumen-r-btn);
    background: rgba(232, 96, 60, 0.12);
    border: 1px solid rgba(232, 96, 60, 0.28);
    color: var(--lumen-sunset);
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
    font-weight: 500;
    margin-top: var(--space-xs);
    transition: background 0.18s var(--lumen-ease), border-color 0.18s var(--lumen-ease);
  }
  .action-link:hover {
    background: rgba(232, 96, 60, 0.2);
    border-color: rgba(232, 96, 60, 0.48);
  }
</style>
