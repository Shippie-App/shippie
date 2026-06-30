<script lang="ts">
  /**
   * RailShell — shared app chrome for Shippie's primary routes.
   * Desktop owns the same floating pill language as mobile; mobile keeps the
   * global BottomDock to avoid duplicate nav.
   */
  import FloatingDock from '$lib/components/ui/FloatingDock.svelte';
  import type { Snippet } from 'svelte';

  type ActiveNav = 'apps' | 'ship' | 'you' | null;

  interface Props {
    user: { isAdmin?: boolean } | null | undefined;
    current?: 'browse' | 'ship' | 'you' | 'maker' | 'docs' | null;
    mobileDock?: boolean;
    children?: Snippet;
  }
  let { current = null, mobileDock = true, children }: Props = $props();

  const active = $derived<ActiveNav>(
    current === 'browse' ? 'apps'
      : current === 'ship' ? 'ship'
      : current === 'you' || current === 'maker' ? 'you'
      : current === 'docs' ? null
      : 'apps',
  );
</script>

<div class="rail-shell">
  <div class="rail-canvas">
    {@render children?.()}
  </div>
  <div class="desktop-floating-nav" class:mobile-dock={mobileDock}>
    <FloatingDock {active} />
  </div>
</div>

<style>
  .rail-shell {
    min-height: 100svh;
    min-height: 100dvh;
    position: relative;
    display: block;
    background: var(--bg);
    max-width: 100vw;
    overflow-x: clip;
  }
  .rail-canvas {
    min-width: 0;
    max-width: 100vw;
    overflow-x: clip;
    padding: 0 0 var(--mobile-dock-clearance);
  }
  .desktop-floating-nav {
    position: fixed;
    left: 50%;
    bottom: calc(22px + var(--safe-bottom));
    z-index: 900;
    transform: translateX(-50%);
  }
  @media (max-width: 640px) {
    .rail-shell {
      display: block;
      min-height: auto;
    }
    .rail-canvas {
      padding: 0 0 var(--mobile-dock-clearance);
    }
    .desktop-floating-nav {
      display: none;
      left: 14px;
      right: 14px;
      bottom: calc(14px + var(--safe-bottom));
      transform: none;
    }

    .desktop-floating-nav.mobile-dock {
      display: block;
    }

    .desktop-floating-nav :global(.floating-dock) {
      width: 100%;
      justify-content: space-between;
    }

    .desktop-floating-nav :global(.dock-item) {
      flex: 1 1 0;
      min-width: 0;
    }
  }
</style>
