/**
 * /__shippie/data — standalone "Your Data" panel.
 * Ported from services/worker/src/router/your-data.ts.
 */
import type { WrapperContext } from '../env';

export function handleYourData(ctx: WrapperContext): Response {
  return new Response(renderHtml(ctx.slug), {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

function renderHtml(slug: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Your Data — ${escapeHtml(slug)}</title>
  <style>
    /* This is an injected standalone document, so it ships its own <style> —
       but it uses the SAME token values + 8-rung type scale as the platform
       /you "Your data" section so the two surfaces match visually. Dark warm
       pitch by default, sharp corners, mono labels, ≥44px touch targets. */
    :root {
      color-scheme: dark;
      /* platform tokens */
      --bg: #14120F;
      --surface: #1E1A15;
      --surface-alt: #252019;
      --fg: #EDE4D3;            /* --text */
      --muted: #B8A88F;         /* --text-secondary */
      --faint: #7A6B58;         /* --text-light */
      --line: #3D3530;          /* --border */
      --accent: #E8603C;        /* --sunset */
      --success: #2E7D5B;
      --danger: #E8603C;
      --bg-pure: #0F0D0A;
      /* type scale (rems matching the platform 8-rung scale) */
      --text-caption: 0.75rem;  /* 12px — mono labels, chips */
      --text-small: 0.875rem;   /* 14px — meta, secondary copy */
      --text-body: 1.0625rem;   /* 17px — body */
      --text-title: 2rem;       /* h1 / page title */
      --font-body: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --font-mono: ui-monospace, 'JetBrains Mono', SFMono-Regular, Menlo, monospace;
      --touch-min: 44px;
    }
    html, body { margin: 0; padding: 0; background: var(--bg); color: var(--fg);
                 font-family: var(--font-body); }
    main { max-width: 640px; margin: 0 auto; padding: 24px 20px 64px; }
    h1 { font-family: var(--font-heading); font-size: var(--text-title);
         line-height: 1.05; margin: 0 0 6px; font-weight: 600; letter-spacing: 0; }
    p.subtitle { margin: 0 0 24px; color: var(--muted); font-size: var(--text-small); line-height: 1.5; }
    h2 { font-family: var(--font-mono); font-size: var(--text-caption); text-transform: uppercase;
         letter-spacing: 0.1em; color: var(--faint); margin: 28px 0 10px; font-weight: 500; }
    section { padding: 16px 0; border-top: 1px solid var(--line); }
    .row { display: flex; gap: 8px; flex-wrap: wrap; }
    button { min-height: var(--touch-min); padding: 0 16px; border-radius: var(--r-row, 11px);
             border: 1px solid var(--line); background: var(--surface);
             color: var(--fg); font: inherit; font-size: var(--text-small); cursor: pointer; }
    button:hover { border-color: var(--accent); color: var(--accent); background: var(--surface-alt); }
    button.primary { background: var(--accent); border-color: var(--accent); color: var(--bg-pure); }
    button.primary:hover { color: var(--bg-pure); }
    button.danger { color: var(--accent); border-color: var(--accent); }
    pre { font-family: var(--font-mono);
          font-size: var(--text-small); color: var(--muted); margin: 0; white-space: pre-wrap; line-height: 1.5; }
    .sealed {
      margin: 0 0 20px;
      padding: 16px;
      border: 1px solid var(--line);
      background: var(--surface);
    }
    .sealed h2 { margin-top: 0; }
    .sealed p { margin: 0 0 12px; color: var(--muted); font-size: var(--text-small); line-height: 1.5; }
    .copy-list { margin: 12px 0 0; padding: 0; list-style: none; display: grid; gap: 8px; }
    .copy-list li { display: flex; align-items: center; gap: 8px; font-size: var(--text-small); color: var(--muted); }
    .copy-dot { width: 8px; height: 8px; border-radius: var(--r-row, 11px); background: var(--success); box-shadow: 0 0 0 3px rgba(46,125,91,0.18); }
    .footer { margin-top: 40px; font-size: var(--text-caption); color: var(--faint); line-height: 1.6; }
    .tag { display: inline-block; padding: 2px 8px; border-radius: var(--r-row, 11px);
           border: 1px solid var(--line); background: var(--surface); color: var(--muted);
           font-size: var(--text-caption); font-family: var(--font-mono); margin-left: 6px; }
    .status { margin: 14px 0 0; color: var(--muted); font-size: var(--text-small); line-height: 1.5; }
    .status.success { color: var(--success); }
    .status.warning { color: var(--danger); }
    .status[hidden] { display: none; }
  </style>
</head>
<body>
  <main>
    <h1>Your Data <span class="tag">${escapeHtml(slug)}</span></h1>
    <p class="subtitle">Saved privately, easy to move, recoverable when browsers forget. This page works even if the app is broken.</p>

    <section class="sealed">
      <h2>Private recovery</h2>
      <p>Shippie stores sealed copies for apps that use Private Sync. We can move and recover those copies, but we can't open what is inside.</p>
      <div class="row">
        <button class="primary" id="add-device">Add another device</button>
        <button id="move-phone">Move to new phone</button>
        <button id="recovery-card">Show recovery card</button>
        <button id="restore-data">Restore data</button>
      </div>
      <ul class="copy-list">
        <li><span class="copy-dot"></span><span>This device is the local copy for ${escapeHtml(slug)}.</span></li>
        <li><span class="copy-dot"></span><span>Device handover uses wrapped access only. Raw keys are not uploaded.</span></li>
      </ul>
    </section>

    <section>
      <h2>Storage</h2>
      <pre id="stats">computing…</pre>
    </section>

    <section>
      <h2>Connections</h2>
      <pre id="connections">checking…</pre>
    </section>

    <section>
      <h2>Move data</h2>
      <div class="row">
        <button id="export">Show export options</button>
        <button id="import">Show restore options</button>
      </div>
    </section>

    <section>
      <h2>Danger zone</h2>
      <div class="row">
        <button class="danger" id="wipe">Delete everything from this device</button>
      </div>
    </section>
    <p class="status" id="status" role="status" aria-live="polite" hidden></p>

    <p class="footer">
      Shippie stores sealed copies. We can help recover them, but we can't open them.
      Technical sync details like size and timing may still be visible.
    </p>
  </main>
  <script src="/__shippie/sdk.js"></script>
  <script>
${clientScript(slug)}
  </script>
</body>
</html>`;
}

function clientScript(slug: string): string {
  return `
(async function() {
  const appSlug = ${JSON.stringify(slug)};
  const fmt = (n) => {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  };

  async function refreshStats() {
    const out = document.getElementById('stats');
    if (!out) return;
    try {
      const est = await navigator.storage.estimate();
      const used = fmt(est.usage || 0);
      const quota = fmt(est.quota || 0);
      out.textContent = used + ' used · ' + quota + ' quota';
    } catch (e) {
      out.textContent = 'unable to estimate (browser does not support storage.estimate)';
    }
  }

  async function refreshConnections() {
    const out = document.getElementById('connections');
    if (!out) return;
    try {
      const res = await fetch('/__shippie/connections', { cache: 'no-store' });
      if (!res.ok) throw new Error('connection policy unavailable');
      const payload = await res.json();
      const guard = payload && payload.connection_guard;
      const staticConnections = Array.isArray(guard && guard.connections) ? guard.connections : [];
      const runtimeConnections = readRuntimeConnections(appSlug);
      if (!staticConnections.length && !runtimeConnections.length) {
        out.textContent = 'No external connections detected.';
        return;
      }
      const lines = [];
      if (staticConnections.length) {
        lines.push('Allowed by deploy scan');
        for (const c of staticConnections) {
          const risk = c.risk ? ' · ' + c.risk + ' risk' : '';
          const destinations = Array.isArray(c.destinations) ? c.destinations.join(', ') : 'network';
          lines.push('- ' + c.host + ' · ' + destinations + risk);
          lines.push('  ' + (c.purpose || 'External connection'));
        }
      }
      if (runtimeConnections.length) {
        if (lines.length) lines.push('');
        lines.push('Seen on this device');
        for (const c of runtimeConnections) {
          const blocked = c.blocked ? ' · blocked' : '';
          lines.push('- ' + c.host + ' · ' + c.surface + ' · ' + c.risk + ' risk' + blocked);
          lines.push('  ' + (c.purpose || 'External connection') + ' · seen ' + c.count + ' time' + (c.count === 1 ? '' : 's'));
        }
      }
      out.textContent = lines.join('\\n');
    } catch (e) {
      out.textContent = 'Unable to load connection policy.';
    }
  }

  function readRuntimeConnections(slug) {
    try {
      const key = 'shippie.runtime-connections.v1:' + slug;
      const parsed = JSON.parse(window.localStorage.getItem(key) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) =>
          item &&
          typeof item.host === 'string' &&
          typeof item.surface === 'string' &&
          typeof item.risk === 'string' &&
          typeof item.count === 'number'
        )
        .slice(0, 12);
    } catch (e) {
      return [];
    }
  }

  function setStatus(message, state) {
    const out = document.getElementById('status');
    if (!out) return;
    out.textContent = message || '';
    out.className = 'status' + (state ? ' ' + state : '');
    out.hidden = !message;
  }

  async function wipe() {
    const button = document.getElementById('wipe');
    if (!button) return;
    const now = Date.now();
    const armedAt = Number(button.dataset.confirmDeleteAt || 0);
    if (!armedAt || now - armedAt > 8000) {
      button.dataset.confirmDeleteAt = String(now);
      button.textContent = 'Tap again to delete';
      setStatus("This deletes all data this app stored on this device. You can't undo it.", 'warning');
      window.setTimeout(() => {
        if (button.dataset.confirmDeleteAt === String(now)) {
          delete button.dataset.confirmDeleteAt;
          button.textContent = 'Delete everything from this device';
          setStatus('', '');
        }
      }, 8000);
      return;
    }

    delete button.dataset.confirmDeleteAt;
    button.disabled = true;
    button.textContent = 'Deleting...';
    setStatus('Deleting local data...', '');
    try {
      const dbs = await (indexedDB.databases ? indexedDB.databases() : []);
      for (const d of dbs) if (d.name) indexedDB.deleteDatabase(d.name);
      const ks = await caches.keys();
      await Promise.all(ks.map((k) => caches.delete(k)));
      const root = await navigator.storage.getDirectory().catch(() => null);
      if (root && typeof root.entries === 'function') {
        for await (const [name] of root.entries()) {
          await root.removeEntry(name, { recursive: true }).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('wipe partial failure', e);
    }
    await refreshStats();
    setStatus('Done. Reloading to start fresh...', 'success');
    window.setTimeout(() => window.location.reload(), 600);
  }

  document.getElementById('export').addEventListener('click', () => {
    setStatus('Generic export depends on the app data adapter. If this app supports sealed export, open the app-specific Your Data panel; otherwise this page can still show storage, connections, and device wipe controls.', '');
  });
  document.getElementById('import').addEventListener('click', () => {
    setStatus('Generic restore depends on the app data adapter. Open the app-specific Your Data panel when the app supports sealed restore or device handover.', '');
  });
  document.getElementById('add-device').addEventListener('click', () => {
    openInheritedPanel('add-device');
  });
  document.getElementById('move-phone').addEventListener('click', () => {
    openInheritedPanel('move-phone');
  });
  document.getElementById('recovery-card').addEventListener('click', () => {
    openInheritedPanel('recovery-card');
  });
  document.getElementById('restore-data').addEventListener('click', () => {
    openInheritedPanel('restore');
  });
  document.getElementById('wipe').addEventListener('click', () => {
    void wipe();
  });

  await refreshStats();
  await refreshConnections();

  function openInheritedPanel(action) {
    const api = window.shippie;
    if (api && typeof api.openYourData === 'function') {
      api.openYourData({
        appSlug,
        privateSync: {
          enabled: false,
          headline: 'Private sync is available.',
          detail: 'Open the app when you need app-specific sealed keys. This fallback still gives you the inherited recovery surface.',
          safeCopies: [{ label: 'This device', detail: 'Fallback data surface', status: 'ready' }],
          sealedCloud: 'setting-up',
        },
      });
      return;
    }
    const messages = {
      'add-device': 'Open the app, then Your Data, to start sealed device handover.',
      'move-phone': 'Open the app on the old phone, then Restore data on the new phone.',
      'recovery-card': 'Open the app to generate the app-specific recovery card.',
      restore: 'Open the app so this device can unwrap restored access locally.',
    };
    setStatus(messages[action] || 'Open the app to continue.', '');
  }
})();
`;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
