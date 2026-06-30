<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    index?: string;
    eyebrow: string;
    rule?: boolean;
    action?: Snippet;
    children: Snippet;
  }

  let { index: _index, eyebrow, rule = false, action, children }: Props = $props();
</script>

<section class="section">
  <div class="section-header" class:with-rule={rule}>
    <span class="section-eyebrow">{eyebrow}</span>
    {#if rule}
      <span class="section-rule" aria-hidden="true"></span>
    {/if}
    {#if action}
      <span class="section-action">{@render action()}</span>
    {/if}
  </div>
  <div class="section-body">
    {@render children()}
  </div>
</section>

<style>
  .section {
    display: block;
  }

  .section-header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    font-family: var(--lumen-mono);
    font-size: 10px;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    line-height: 1;
  }

  .section-eyebrow {
    color: var(--lumen-faint);
    flex: none;
    white-space: nowrap;
  }

  .section-header:not(.with-rule) {
    justify-content: space-between;
  }

  .section-rule {
    flex: 1;
    height: 1px;
    background: var(--lumen-rule);
    min-width: 1rem;
  }

  .section-action {
    flex: none;
    display: flex;
    align-items: center;
  }

  .section-body {
    margin-top: 0.7rem;
  }
</style>
