// One-shot: republish the cannon.codex.v1 feed to prod via the admin POST route
// (the payload ~145KB exceeds D1's per-statement limit, so a migration can't).
// Needs an ADMIN session cookie:  CANNON_ADMIN_COOKIE='<cookie>' node scripts/publish-codex.mjs
// Get the cookie: log into https://shippie.app as an admin, copy the Cookie header.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const cookie = process.env.CANNON_ADMIN_COOKIE;
if (!cookie) { console.error('Set CANNON_ADMIN_COOKIE to an admin session cookie.'); process.exit(1); }
const payload = JSON.parse(fs.readFileSync(path.join(here, '../../showcase-cannon/src/season/codex.json'), 'utf8'));
const res = await fetch('https://shippie.app/api/apps/cannon/feeds/codex', {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ dataSchema: 'cannon.codex.v1', payload, source: { kind: 'manual', name: 'history-depth' } }),
});
const body = await res.json().catch(() => ({}));
console.log('HTTP', res.status, JSON.stringify(body).slice(0, 300));
process.exit(res.ok ? 0 : 1);
