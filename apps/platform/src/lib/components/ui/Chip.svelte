<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    kind?: 'live' | 'sealed' | 'shareable' | 'expiring' | 'neutral' | 'expired' | 'danger';
    pulse?: boolean;
    children?: Snippet;
  }

  let { kind = 'neutral', pulse = false, children }: Props = $props();
</script>

<span class="chip chip-{kind}" class:pulse>
  <span class="dot" aria-hidden="true"></span>
  <span class="label">{@render children?.()}</span>
</span>

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 28px;
    padding: 0.15rem 0.55rem;
    border: 1px solid var(--sg-border);
    border-radius: var(--sg-r-pill);
    background: rgba(237, 228, 211, 0.04);
    color: var(--sg-tan);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    letter-spacing: 0.08em;
    line-height: 1;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .dot {
    position: relative;
    width: 6px;
    height: 6px;
    border-radius: var(--sg-r-pill);
    background: currentColor;
  }
  .pulse .dot::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: currentColor;
    animation: sg-pulse 1.8s ease-out infinite;
  }
  .chip-live { color: var(--sg-pale-sage); border-color: rgba(168, 196, 145, 0.34); background: rgba(94, 123, 92, 0.16); }
  .chip-sealed,
  .chip-expiring { color: var(--sg-marigold); border-color: rgba(232, 197, 71, 0.34); background: rgba(232, 197, 71, 0.12); }
  .chip-shareable { color: var(--sg-sunset); border-color: rgba(232, 96, 60, 0.34); background: rgba(232, 96, 60, 0.12); }
  .chip-expired { color: var(--sg-faint); background: rgba(237, 228, 211, 0.04); }
  .chip-danger { color: var(--sg-rust); border-color: rgba(212, 69, 46, 0.36); background: rgba(212, 69, 46, 0.10); }
</style>
