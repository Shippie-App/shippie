<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import { invalidateAll, goto } from '$app/navigation';
  import '$lib/styles/tokens.css';
  import '$lib/styles/fonts.css';
  import Nav from '$lib/components/layout/Nav.svelte';
  import RailShell from '$lib/container/RailShell.svelte';
  import BottomDock from '$lib/components/layout/BottomDock.svelte';
  import Footer from '$lib/components/layout/Footer.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import CommandPalette from '$lib/components/command/CommandPalette.svelte';
  import QuickCreateDrop from '$lib/components/drops/QuickCreateDrop.svelte';
  import type { PaletteItem } from '$lib/components/command/palette-model';
  import { defaultSuggestedActions } from '$lib/components/command/palette-model';
  import { installOfflineRepairLoop } from '$lib/stores/cached-slugs';
  import { installSlowNetworkListener, isOnline, isSlowNetwork } from '$lib/stores/network-status';
  import { toast } from '$lib/stores/toast';
  import { matchesStandalone } from '$lib/util/standalone';
  import { track } from '$lib/util/track';
  import type { LayoutData } from './$types';

  interface Props {
    data: LayoutData;
    children: import('svelte').Snippet;
  }

  let { data, children }: Props = $props();

  // ── Global command palette + quick-create ────────────────────────────────
  // The palette is always mounted so ⌘K reveals it. We seed it with the
  // built-in suggested actions; a tools/apps catalogue can be folded into
  // `paletteItems` here later without touching the palette internals.
  let palette = $state<{ openPalette: () => void } | null>(null);
  let quickCreateOpen = $state(false);
  const paletteItems: PaletteItem[] = defaultSuggestedActions();

  function handlePaletteAction(item: PaletteItem): boolean {
    if (item.action === 'new-drop') {
      quickCreateOpen = true;
      return true;
    }
    if (item.action === 'ask-ai') {
      void goto('/apps');
      return true;
    }
    return false;
  }

  function isAppsHomeRoute(url: URL): boolean {
    return url.pathname === '/apps' || url.pathname === '/dock';
  }

  // Routes that wear the Apps shell chrome (one nav model). The global
  // top Nav is suppressed here; the rail (desktop) + BottomDock (mobile) nav.
  // The whole authenticated app shell lives here so desktop never shows the old
  // horizontal nav — it always feels like the app.
  function isRailShellRoute(url: URL): boolean {
    const p = url.pathname;
    return p === '/dock' || p === '/apps' || p === '/ship' || p === '/drops' || p === '/you'
      || p === '/you/access' || p === '/new'
      || p === '/maker' || p.startsWith('/maker/')
      // Rail everywhere on desktop: marketing, content + marketplace pages too.
      // (Admin keeps its own sidebar; immersive /run, /container, /auth, /dev,
      //  /c/, /invite, /trust-preview, /safe stay rail-free.)
      || p === '/docs' || p.startsWith('/docs/')
      || p === '/leaderboards'
      || p.startsWith('/apps/');
  }

  // Apps/Drops/You render their own rail; the rest of the rail routes get the
  // rail wrapped here in the layout (so they don't each re-plumb user data).
  function selfManagesRail(url: URL): boolean {
    const p = url.pathname;
    return p === '/dock' || p === '/apps' || p === '/ship' || p === '/you';
  }
  function needsRailWrap(url: URL): boolean {
    return isRailShellRoute(url) && !selfManagesRail(url);
  }
  function railCurrent(url: URL): 'browse' | 'ship' | 'you' | 'maker' | 'docs' | null {
    const p = url.pathname;
    // Maker and Access live under You. Legacy /new redirects into Ship.
    if (p === '/you/access' || p === '/maker' || p.startsWith('/maker/')) return 'you';
    if (p === '/ship' || p === '/drops' || p === '/new') return 'ship';
    if (p === '/docs' || p.startsWith('/docs/')) return 'docs';
    if (p.startsWith('/apps/')) return 'browse';
    return null;
  }

  // Auth/sign-in: no old top nav on desktop either. It carries its own brand
  // chrome, so suppress Nav + the nav-height padding (no rail — it's pre-auth).
  function isAuthRoute(url: URL): boolean {
    return url.pathname.startsWith('/auth');
  }
  function isAdminRoute(url: URL): boolean {
    return url.pathname === '/admin' || url.pathname.startsWith('/admin/');
  }
  // Full-bleed shell (no top nav, no nav-height padding): rail routes + auth + admin.
  function isFullShellRoute(url: URL): boolean {
    return isRailShellRoute(url) || isAuthRoute(url) || isAdminRoute(url);
  }

  function isCleanAppRoute(routeId: string | null | undefined): boolean {
    return routeId === '/[slug=appslug]' || routeId === '/[slug=appslug]/[...path]';
  }

  function isImmersiveAppRoute(url: URL, routeId?: string | null): boolean {
    if (isCleanAppRoute(routeId)) return true;
    return url.pathname.startsWith('/run')
      || ((url.pathname === '/container' || url.pathname === '/dock' || url.pathname === '/apps') && url.searchParams.get('focused') === '1');
  }

  // The maker area now uses the global Nav as its top chrome (like Dock/Tools/
  // You) plus its own horizontal section sub-nav, so the Nav is NOT suppressed
  // there. Only the legacy /dashboard alias (which 308s to /maker) is excluded.
  function isMakerShellRoute(url: URL): boolean {
    const p = url.pathname;
    return p === '/dashboard' || p.startsWith('/dashboard/');
  }

  function showBottomDock(url: URL, routeId?: string | null): boolean {
    if (isCleanAppRoute(routeId)) return false;
    if (needsRailWrap(url)) return false;
    const pathname = url.pathname;
    if (pathname === '/apps' && url.searchParams.get('focused') === '1') return false;
    if ((pathname === '/container' || pathname === '/dock' || pathname === '/apps') && url.searchParams.get('focused') !== '1') return true;

    return ![
      '/admin',
      '/api',
      '/auth',
      '/c/',
      '/container',
      '/dock',
      '/dashboard',
      '/maker',
      '/dev',
      '/invite',
      '/manifest.webmanifest',
      '/run',
      '/trust-preview',
    ].some((prefix) => pathname === prefix || pathname.startsWith(prefix));
  }

  function hideNavOnMobile(url: URL, routeId?: string | null): boolean {
    if (isCleanAppRoute(routeId)) return true;
    return isAppsHomeRoute(url)
      || showBottomDock(url, routeId)
      || url.pathname.startsWith('/auth')
      || url.pathname.startsWith('/invite')
      || url.pathname.startsWith('/c/')
      || url.pathname === '/new'
      || url.pathname.startsWith('/run')
      || ((url.pathname === '/container' || url.pathname === '/dock' || url.pathname === '/apps') && url.searchParams.get('focused') === '1');
  }

  function showFooter(url: URL, routeId?: string | null): boolean {
    if (isCleanAppRoute(routeId)) return false;
    const pathname = url.pathname;
    return !isRailShellRoute(url)
      && !isAuthRoute(url)
      && !isAdminRoute(url)
      && !pathname.startsWith('/run')
      && !((pathname === '/container' || pathname === '/dock' || pathname === '/apps') && url.searchParams.get('focused') === '1');
  }

  // Offline/reconnect transition toast. Seeded with the first observed
  // value so it never fires on initial load — only on actual transitions.
  let lastOnline: boolean | null = null;
  $effect(() => {
    const online = $isOnline;
    if (lastOnline === null) {
      lastOnline = online;
      return;
    }
    if (online === lastOnline) return;
    lastOnline = online;
    toast.push(
      online
        ? { kind: 'success', message: 'Back online' }
        : { kind: 'info', message: "You're offline — local apps keep working" },
    );
  });

  // Slow-network toast. The store stays true for the whole episode (saveData/
  // 2g, or 30s after the SW served a saved copy), so gate on the rising edge
  // — one toast per episode, and only while online (offline has its own).
  let slowToastShown = false;
  $effect(() => {
    const slow = $isSlowNetwork;
    if (!slow) {
      slowToastShown = false;
      return;
    }
    if (slowToastShown || !$isOnline) return;
    slowToastShown = true;
    toast.push({ kind: 'info', message: 'Slow connection — showing saved copies where possible.' });
  });

  $effect(() => {
    const mobileDockChrome = showBottomDock($page.url, $page.route.id);
    const mobileAppChrome = hideNavOnMobile($page.url, $page.route.id);
    const dockShellRoute = isFullShellRoute($page.url);
    document.body.dataset.mobileDockChrome = mobileDockChrome ? 'true' : 'false';
    document.body.dataset.mobileAppChrome = mobileAppChrome ? 'true' : 'false';
    document.body.dataset.dockShellRoute = dockShellRoute ? 'true' : 'false';
  });

  onMount(() => {
    let authChannel: BroadcastChannel | null = null;
    const handleAuthEvent = () => {
      void invalidateAll();
    };

    try {
      authChannel = new BroadcastChannel('shippie-auth');
      authChannel.onmessage = (event) => {
        if ((event.data as { kind?: string } | null)?.kind === 'signed-in') {
          handleAuthEvent();
        }
      };
    } catch {
      authChannel = null;
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === 'shippie:auth-event:v1' && event.newValue) {
        handleAuthEvent();
      }
    };
    window.addEventListener('storage', onStorage);

    if (data.user) {
      try {
        const key = `shippie:auth-broadcasted:${data.user.id}`;
        if (!sessionStorage.getItem(key)) {
          const payload = { kind: 'signed-in', at: Date.now() };
          authChannel?.postMessage(payload);
          localStorage.setItem('shippie:auth-event:v1', JSON.stringify(payload));
          sessionStorage.setItem(key, '1');
        }
      } catch {
        // Storage and BroadcastChannel are best-effort in private/PWA contexts.
      }
    }

    document.body.dataset.appReady = 'true';
    installOfflineRepairLoop();
    installSlowNetworkListener();

    // Per-session telemetry. Gated by sessionStorage so each event
    // fires once per tab/PWA session.
    try {
      if (!sessionStorage.getItem('shippie:track:viewport_mode')) {
        const w = window.innerWidth;
        const mode = w < 768 ? 'mobile' : w < 1280 ? 'tablet' : 'desktop';
        track('viewport_mode', { mode });
        sessionStorage.setItem('shippie:track:viewport_mode', '1');
      }
      if (matchesStandalone() && !sessionStorage.getItem('shippie:track:standalone')) {
        track('pwa_standalone_launch');
        sessionStorage.setItem('shippie:track:standalone', '1');
      }
    } catch {
      // sessionStorage blocked (private browsing) — fire on every load,
      // accept the slight over-count rather than lose the signal.
    }

    return () => {
      authChannel?.close();
      window.removeEventListener('storage', onStorage);
    };
  });
</script>

<svelte:head>
  <title>Shippie — the home for digital artefacts</title>
  <meta
    name="description"
	    content="Publish digital artefacts on Shippie — apps, pages, SVGs, and secure shipped links. Ship a built app or share a sealed browser-encrypted link. No signup to start."
  />
  <meta name="theme-color" content="#14120F" />
</svelte:head>

<a href="#main" class="skip-link">Skip to main content</a>
{#if !isRailShellRoute($page.url) && !isMakerShellRoute($page.url) && !isImmersiveAppRoute($page.url, $page.route.id) && !isAuthRoute($page.url) && !isAdminRoute($page.url)}
  <div class="nav-shell" class:mobile-app-chrome={hideNavOnMobile($page.url, $page.route.id)}>
    <Nav user={data.user} />
  </div>
{/if}
<main
  id="main"
  class:with-bottom-dock={showBottomDock($page.url, $page.route.id)}
  class:dock-shell-route={isFullShellRoute($page.url)}
  class:immersive-app-route={isImmersiveAppRoute($page.url, $page.route.id)}
>
  {#if needsRailWrap($page.url)}
    <RailShell user={data.user} current={railCurrent($page.url)}>
      {@render children()}
    </RailShell>
  {:else}
    {@render children()}
  {/if}
</main>
{#if showBottomDock($page.url, $page.route.id)}
  <BottomDock user={data.user} />
{/if}
{#if showFooter($page.url, $page.route.id)}
  <Footer />
{/if}

<!-- Global ⌘K palette — always mounted so the keystroke reveals it. Suppressed
     from firing inside an immersive app by its own guard. -->
<CommandPalette
  bind:this={palette}
  items={paletteItems}
  onAction={handlePaletteAction}
/>
<QuickCreateDrop
  open={quickCreateOpen}
  onClose={() => (quickCreateOpen = false)}
  signedIn={Boolean(data.user)}
/>

<Toast />

<style>
  main {
    /* Cascade — 100svh on browsers without dvh (the smaller of static
       short/long viewport units), then 100dvh on browsers that support
       it (the dynamic viewport that grows/shrinks with the URL bar so
       the layout doesn't jump on scroll). */
    min-height: calc(100svh - var(--nav-height) - var(--safe-top));
    min-height: calc(100dvh - var(--nav-height) - var(--safe-top));
  }

  main.dock-shell-route {
    min-height: 100svh;
    min-height: 100dvh;
  }

  main.immersive-app-route {
    min-height: 100svh;
    min-height: 100dvh;
  }

  :global(body[data-dock-shell-route='true']) {
    padding-top: 0;
  }

  /* Dock 1.1 — when a tool owns the screen (immersive active-tool), the
     full-bleed shell covers everything; drop the dock + global nav from the
     DOM so they can't peek under safe-area or steal taps. */
  :global(html[data-shippie-immersive] .bottom-dock),
  :global(html[data-shippie-immersive] .nav-shell) {
    display: none;
  }

  @media (max-width: 640px), (display-mode: standalone) {
    .nav-shell.mobile-app-chrome {
      display: none;
    }

    :global(body[data-mobile-app-chrome='true']) {
      padding-top: var(--safe-top);
    }

    main.with-bottom-dock {
      min-height: 100svh;
      min-height: 100dvh;
      padding-bottom: calc(66px + var(--safe-bottom));
      scroll-padding-bottom: calc(66px + var(--safe-bottom));
    }
  }
</style>
