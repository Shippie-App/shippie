/**
 * PWA-tag injection into an upstream HTML stream. Ported from
 * services/worker/src/rewriter.ts.
 *
 * Uses the Workers-native HTMLRewriter. For HTML responses, inserts:
 *   - <link rel="manifest" href="/__shippie/manifest">
 *   - <script src="/__shippie/sdk.js" async></script>
 * before </head>. Falls back to <body> prepend if HTML is malformed.
 *
 * Non-HTML bodies are passed through unchanged. Duplicate-injection is
 * prevented by checking the existing DOM for an SDK / manifest tag.
 */

declare const HTMLRewriter: {
  new (): {
    on(
      selector: string,
      handler: {
        element?: (el: HTMLRewriterElement) => void;
      }
    ): HTMLRewriterInstance;
    transform(response: Response): Response;
  };
};

interface HTMLRewriterEndTag {
  before(content: string, opts: { html: boolean }): void;
  after(content: string, opts: { html: boolean }): void;
}

interface HTMLRewriterElement {
  append(content: string, opts: { html: boolean }): void;
  prepend(content: string, opts: { html: boolean }): void;
  before(content: string, opts: { html: boolean }): void;
  after(content: string, opts: { html: boolean }): void;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  onEndTag(handler: (endTag: HTMLRewriterEndTag) => void): void;
}

interface HTMLRewriterInstance {
  on(
    selector: string,
    handler: {
      element?: (el: HTMLRewriterElement) => void;
    }
  ): HTMLRewriterInstance;
  transform(response: Response): Response;
}

export interface InjectOpts {
  slug: string;
  contentType?: string;
  /**
   * Extra markup (share/OG meta tags) prepended into <head>. Prepending —
   * not appending — matters: crawlers honor the FIRST og:* tag they see,
   * so injected tags win over any partial set the app shipped. Callers are
   * responsible for the "only when the app lacks its own og:image" guard.
   */
  headPrepend?: string;
}

const MANIFEST_TAG =
  '<link rel="manifest" href="/__shippie/manifest" data-shippie-injected="1">';
const SDK_TAG =
  '<script src="/__shippie/sdk.js" async data-shippie-injected="1"></script>';
// NOT async: the storage shim must run before the app's own scripts so the
// localStorage wrap (→ on-device shadow) is in place before any app storage use.
const STORAGE_SHIM_TAG =
  '<script src="/__shippie/storage-shim.js" data-shippie-injected="1"></script>';
const RECOVERY_TAG = `<script data-shippie-recovery="1">
(() => {
  if (window.__shippieRecoveryInstalled) return;
  window.__shippieRecoveryInstalled = true;
  const repairKey = 'shippie:repair:' + location.origin + location.pathname;
  const showRepair = () => {
    if (document.getElementById('shippie-repair')) return;
    const el = document.createElement('div');
    el.id = 'shippie-repair';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#14120f;color:#ede4d3;font:16px system-ui,-apple-system,sans-serif;text-align:center;padding:32px';
    el.innerHTML = '<div><h1 style="font-size:22px;margin:0 0 8px">Refreshing app package</h1><p style="margin:0;color:#b8a88f">Shippie is repairing this app cache.</p></div>';
    document.body ? document.body.appendChild(el) : document.documentElement.appendChild(el);
  };
  const repair = () => {
    if (sessionStorage.getItem(repairKey) === '1') {
      showRepair();
      return;
    }
    sessionStorage.setItem(repairKey, '1');
    const url = new URL(location.href);
    url.searchParams.set('shippie_repair', '1');
    location.replace(url.toString());
  };
  window.addEventListener('error', (event) => {
    const target = event.target;
    if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) repair();
  }, true);
})();
</script>`;

export function injectPwaTags(
  body: ReadableStream<Uint8Array>,
  opts: InjectOpts
): ReadableStream<Uint8Array> {
  const ct = opts.contentType ?? '';
  if (!ct.toLowerCase().includes('text/html')) return body;

  let sdkSeen = false;
  let shimSeen = false;
  let manifestSeen = false;
  let recoverySeen = false;
  let headSeen = false;

  const res = new Response(body, { headers: { 'content-type': 'text/html' } });
  const rewriter = new HTMLRewriter()
    .on('link[rel="manifest"]', {
      element() {
        manifestSeen = true;
      }
    })
    .on('script[src="/__shippie/sdk.js"]', {
      element() {
        sdkSeen = true;
      }
    })
    .on('script[src="/__shippie/storage-shim.js"]', {
      element() {
        shimSeen = true;
      }
    })
    .on('script[data-shippie-recovery]', {
      element() {
        recoverySeen = true;
      }
    })
    .on('head', {
      element(el) {
        headSeen = true;
        if (opts.headPrepend) el.prepend(opts.headPrepend, { html: true });
        el.onEndTag((endTag) => {
          if (!manifestSeen) endTag.before(MANIFEST_TAG, { html: true });
          if (!recoverySeen) endTag.before(RECOVERY_TAG, { html: true });
          if (!shimSeen) endTag.before(STORAGE_SHIM_TAG, { html: true });
          if (!sdkSeen) endTag.before(SDK_TAG, { html: true });
        });
      }
    })
    .on('body', {
      element(el) {
        if (headSeen) return;
        // Prepend ONE ordered string so the final DOM order is deterministic
        // (headPrepend, manifest, recovery, storage-shim, sdk — shim before
        // sdk, matching the <head> path) regardless of how the runtime orders
        // successive prepend() calls.
        const parts: string[] = [];
        if (opts.headPrepend) parts.push(opts.headPrepend);
        if (!manifestSeen) parts.push(MANIFEST_TAG);
        if (!recoverySeen) parts.push(RECOVERY_TAG);
        if (!shimSeen) parts.push(STORAGE_SHIM_TAG);
        if (!sdkSeen) parts.push(SDK_TAG);
        if (parts.length > 0) el.prepend(parts.join(''), { html: true });
      }
    });

  return rewriter.transform(res).body!;
}
