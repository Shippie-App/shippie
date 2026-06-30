// Standalone boot — cannon declares `lifecycle: "manual"` in shippie.json,
// so it owns its own mount (golazo idiom). The container marks the frame
// ready on the iframe's native load event.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const el = document.getElementById('root');
if (el) {
  createRoot(el).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// Offline shell: network-first SW, registered only in production builds AND
// only when running standalone. Inside the Shippie container the app is an
// embedded iframe (top-level !== self, ?shippie_embed=1) where the PLATFORM
// service worker + offline capsule are the single offline authority — a nested
// SW here would out-scope and shadow the capsule, breaking saved-offline
// cold-loads. When embedded, proactively tear down any stale nested SW.
const isEmbedded =
  window.top !== window.self ||
  new URLSearchParams(window.location.search).has('shippie_embed');
if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
  if (isEmbedded) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const registration of regs) {
          try {
            const scope = new URL(registration.scope);
            if (
              scope.origin === window.location.origin &&
              scope.pathname.startsWith('/__shippie-run/cannon/')
            ) {
              void registration.unregister();
            }
          } catch {
            /* ignore malformed scopes */
          }
        }
      })
      .catch(() => {
        /* best-effort cleanup */
      });
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js?build=2026-06-25-verified-title-v4', { updateViaCache: 'none' }).catch(() => {
        /* SW is progressive enhancement only */
      });
    });
  }
}
