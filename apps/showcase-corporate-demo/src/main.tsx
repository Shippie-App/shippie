import { mountShowcase } from '@shippie/showcase-kit/boot';
import manifest from '../shippie.json';
import { App } from './App.tsx';
import './styles.css';

mountShowcase(<App />, { manifest });

// Register the nested offline SW only when standalone. Inside the Shippie
// container the platform SW + offline capsule own offline behaviour; a nested
// SW would shadow the capsule. (top-level !== self / ?shippie_embed=1 = embedded)
const isEmbedded =
  window.top !== window.self ||
  new URLSearchParams(window.location.search).has('shippie_embed');
if ('serviceWorker' in navigator && import.meta.env.PROD && !isEmbedded) {
  window.addEventListener('load', () => {
    const baseUrl = import.meta.env.BASE_URL || '/';
    void navigator.serviceWorker.register(`${baseUrl}sw.js`, { scope: baseUrl }).catch(() => {
      // The guide is still usable from the bundled assets if registration fails.
    });
  });
}
