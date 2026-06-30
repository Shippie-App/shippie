<script lang="ts">
  import { page } from '$app/stores';
  import type { AppUser } from '$server/auth/lucia';

  interface Props {
    user: AppUser | null;
  }

  let { user }: Props = $props();

  // Mobile primary contract: Apps · Ship · You. Apps is the local home and
  // browse family; transient switching stays in the in-app switcher.
  function isApps(pathname: string): boolean {
    return pathname === '/'
      || pathname === '/apps'
      || pathname === '/dock'
      || pathname.startsWith('/apps/')
      || pathname.startsWith('/run');
  }

  function isShip(pathname: string): boolean {
    return pathname === '/ship' || pathname === '/drops' || pathname === '/new';
  }

  function isYou(pathname: string): boolean {
    return pathname === '/you';
  }
</script>

<nav class="bottom-dock" aria-label="Primary">
  <a href="/apps" class:active={isApps($page.url.pathname)} aria-current={isApps($page.url.pathname) ? 'page' : undefined}>
    <span aria-hidden="true">▦</span>
    <strong>Apps</strong>
  </a>
  <a href="/ship" class:active={isShip($page.url.pathname)} aria-current={isShip($page.url.pathname) ? 'page' : undefined}>
    <span aria-hidden="true">↥</span>
    <strong>Ship</strong>
  </a>
  <a
    href="/you"
    class:active={isYou($page.url.pathname)}
    aria-current={isYou($page.url.pathname) ? 'page' : undefined}
    aria-label="Open You"
  >
    <span aria-hidden="true">◌</span>
    <strong>You</strong>
  </a>
</nav>

<style>
  .bottom-dock {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 120;
    isolation: isolate;
    display: none;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0;
    min-height: calc(56px + var(--safe-bottom));
    padding:
      3px
      max(8px, calc(8px + var(--safe-right)))
      calc(4px + var(--safe-bottom))
      max(8px, calc(8px + var(--safe-left)));
    border-top: 1px solid transparent;
    background: transparent;
    box-shadow: none;
    pointer-events: none;
  }

  .bottom-dock::before {
    content: "";
    display: none;
    pointer-events: none;
  }

  :global([data-theme='light']) .bottom-dock {
    border-color: rgba(44, 31, 20, 0.12);
    background: rgba(245, 239, 228, 0.9);
    box-shadow: 0 -8px 28px rgba(44, 31, 20, 0.1);
  }

  .bottom-dock a {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    gap: 2px;
    min-width: 0;
    min-height: var(--touch-min);
    padding-top: 2px;
    color: var(--text-secondary);
    text-decoration: none;
    background: none;
    border: 0;
    border-radius: var(--sg-r-pill);
    font: inherit;
    cursor: pointer;
    box-shadow: inset 0 2px 0 transparent;
    pointer-events: auto;
    transition:
      color 0.15s var(--ease-out, ease),
      background 0.15s var(--ease-out, ease),
      box-shadow 0.15s var(--ease-out, ease);
  }

  .bottom-dock a span {
    display: grid;
    place-items: center;
    min-inline-size: var(--touch-min);
    font-family: var(--font-mono);
    font-size: var(--text-lede);
    line-height: 1;
  }

  .bottom-dock a strong {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: var(--text-caption);
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
  }

  .bottom-dock a.active {
    color: var(--sunset);
    background: rgba(232, 96, 60, 0.12);
    border: 1px solid rgba(232, 96, 60, 0.30);
    border-radius: var(--sg-r-pill);
    box-shadow: inset 0 1px 0 rgba(244, 117, 82, 0.4);
  }

  .bottom-dock a.active span {
    color: var(--sunset);
  }

  .bottom-dock a:focus-visible {
    outline: 2px solid var(--sunset);
    outline-offset: -2px;
  }

  @media (max-width: 640px), (display-mode: standalone) {
    .bottom-dock {
      left: 14px;
      right: 14px;
      bottom: calc(14px + var(--safe-bottom));
      display: grid;
      min-height: 60px;
      padding: 7px 8px;
      border: 1px solid rgba(237, 228, 211, 0.3);
      border-radius: var(--sg-r-pill);
      background:
        linear-gradient(180deg, rgba(237, 228, 211, 0.17), rgba(237, 228, 211, 0.055) 68%),
        rgba(24, 20, 16, 0.92);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.18),
        inset 0 -1px 0 rgba(0, 0, 0, 0.52),
        var(--lift-float);
      contain: layout;
    }

    .bottom-dock::before {
      position: absolute;
      left: -14px;
      right: -14px;
      top: -86px;
      bottom: calc(-14px - var(--safe-bottom));
      z-index: -1;
      display: block;
      background: linear-gradient(
        180deg,
        rgba(14, 11, 9, 0),
        rgba(14, 11, 9, 1) 24%,
        rgba(14, 11, 9, 1)
      );
    }

    .bottom-dock a {
      transition:
        color 120ms var(--ease-out, ease),
        background 120ms var(--ease-out, ease),
        box-shadow 120ms var(--ease-out, ease);
    }
  }
</style>
