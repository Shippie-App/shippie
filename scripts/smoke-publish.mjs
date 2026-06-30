#!/usr/bin/env node
/**
 * Production smoke for the published CLI + MCP packages.
 *
 * Exercises the real, no-auth "drop" path against production from a clean
 * npm install — proving the published artifacts (not the local source)
 * create live unlisted apps end to end:
 *
 *   1. CLI  `drop --html`   single pasted HTML app
 *   2. CLI  `drop --files`  multi-file (control-tower) app
 *   3. MCP  `drop_app`      html_content, driven over stdio JSON-RPC
 *
 * For each drop it then fetches the app's sandbox subdomain and asserts the
 * real app HTML is served (title + the app's own localStorage code) and that
 * the on-device storage shim was injected.
 *
 * Usage:
 *   node scripts/smoke-publish.mjs                 # uses @latest from npm
 *   CLI_SPEC=@shippieapp/cli@0.1.1 \
 *   MCP_SPEC=@shippieapp/mcp@0.1.1 \
 *   API=https://shippie.app node scripts/smoke-publish.mjs
 *
 * Exit code is non-zero if any drop fails or any served app is missing
 * expected markers. Drops are anonymous trials (24h TTL, rate-limited per IP),
 * so don't loop this tightly.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLI_SPEC = process.env.CLI_SPEC || '@shippieapp/cli@latest';
const MCP_SPEC = process.env.MCP_SPEC || '@shippieapp/mcp@latest';
const API = process.env.API || 'https://shippie.app';

const work = mkdtempSync(join(tmpdir(), 'shippie-smoke-'));
const installDir = join(work, 'install');
let failures = 0;
const log = (...a) => console.log(...a);
const fail = (msg) => { failures++; console.error('  ✗', msg); };
const ok = (msg) => log('  ✓', msg);

function run(cmd, args, { cwd, env, input } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    if (input !== undefined) { p.stdin.write(input); p.stdin.end(); }
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

function linkFrom(text) {
  const m = text.match(/Unlisted link:\s*(\S+)/);
  return m ? m[1] : null;
}

async function installPublishedPackages() {
  mkdirSync(installDir);
  log('[0] Install published packages  (%s, %s)', CLI_SPEC, MCP_SPEC);
  const r = await run('npm', ['install', CLI_SPEC, MCP_SPEC, '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: installDir });
  if (r.code !== 0) {
    fail(`clean npm install failed (exit ${r.code})\n${r.out}${r.err}`);
    return null;
  }
  ok('clean npm install ok');
  return {
    cli: join(installDir, 'node_modules', '.bin', 'shippie'),
    mcp: join(installDir, 'node_modules', '.bin', 'shippie-mcp'),
  };
}

// Verify the app's sandbox subdomain serves the real app + storage shim.
async function verify(url, expectTitle, appCodePath) {
  const slug = new URL(url).pathname.replace(/^\//, '');
  const sub = `https://${slug}.${new URL(API).host}/`;
  const res = await fetch(sub, { redirect: 'follow' });
  const html = await res.text();
  if (res.status !== 200) return fail(`${sub} -> HTTP ${res.status}`);
  if (!html.includes(expectTitle)) return fail(`${sub} missing title "${expectTitle}"`);
  let appCode = html;
  if (appCodePath) {
    const assetUrl = new URL(appCodePath, sub);
    const assetRes = await fetch(assetUrl);
    appCode = await assetRes.text();
    if (assetRes.status !== 200) return fail(`${assetUrl} -> HTTP ${assetRes.status}`);
  }
  if (!/localStorage/.test(appCode)) return fail(`${sub}${appCodePath || ''} missing app localStorage code`);
  if (!/storage-shim/.test(html)) return fail(`${sub} missing injected storage shim`);
  ok(`served + shimmed: ${sub}`);
}

const COUNTER_HTML =
  '<!doctype html><html><head><meta charset=utf-8><title>Smoke Counter</title></head>' +
  '<body><h1>Smoke Counter</h1><button onclick="let n=+(localStorage.getItem(\'c\')||0)+1;' +
  'localStorage.setItem(\'c\',n);this.textContent=\'count \'+n">click</button></body></html>';

const bins = await installPublishedPackages();
if (!bins) process.exit(1);

// 1. CLI drop --html
log('\n[1] CLI drop --html  (%s)', CLI_SPEC);
{
  const r = await run(bins.cli, ['drop', '--html', COUNTER_HTML, '--title', 'Smoke Counter', '--api', API]);
  const url = linkFrom(r.out);
  if (r.code !== 0 || !url) fail(`CLI html drop failed (exit ${r.code})\n${r.out}${r.err}`);
  else { ok(`dropped: ${url}`); await verify(url, '<title>Smoke Counter</title>'); }
}

// 2. CLI drop --files (multi-file)
log('\n[2] CLI drop --files  (multi-file)');
{
  const files = {
    'index.html': '<!doctype html><html><head><meta charset=utf-8><title>Control Tower</title>' +
      '<link rel=stylesheet href=style.css></head><body><h1>Control Tower</h1><div id=app></div>' +
      '<script src=assets/app.js></script></body></html>',
    'style.css': 'body{font-family:system-ui;background:#0b0d12;color:#e7ecf3}',
    'assets/app.js': "const k='tower';const v=localStorage.getItem(k)||'';" +
      "document.getElementById('app').innerHTML='<textarea>'+v+'</textarea>';",
  };
  const r = await run(bins.cli, ['drop', '--files', JSON.stringify(files), '--title', 'Control Tower', '--api', API]);
  const url = linkFrom(r.out);
  if (r.code !== 0 || !url) fail(`CLI files drop failed (exit ${r.code})\n${r.out}${r.err}`);
  else { ok(`dropped: ${url}`); await verify(url, '<title>Control Tower</title>', '/assets/app.js'); }
}

// 3. MCP drop_app over stdio JSON-RPC
log('\n[3] MCP drop_app  (%s)', MCP_SPEC);
{
  const srv = spawn(bins.mcp, [], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, SHIPPIE_API: API } });
  let buf = '';
  const pending = new Map();
  srv.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    }
  });
  const send = (id, method, params) => new Promise((res) => {
    pending.set(id, res);
    srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  await send(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } });
  srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const tools = await send(2, 'tools/list', {});
  const names = (tools.result?.tools || []).map((t) => t.name);
  if (!names.includes('drop_app')) fail('MCP missing drop_app tool');
  else ok(`tools/list ok (${names.length} tools, drop_app present)`);
  const call = await send(3, 'tools/call', { name: 'drop_app', arguments: { html_content: COUNTER_HTML, title: 'MCP Smoke' } });
  const text = call.result?.content?.[0]?.text || '';
  const url = linkFrom(text);
  if (!url) fail(`MCP drop_app failed\n${text}`);
  else { ok(`dropped: ${url}`); await verify(url, '<title>Smoke Counter</title>'); }
  srv.kill();
}

log(failures === 0 ? '\n✅ smoke passed' : `\n❌ smoke failed (${failures})`);
process.exit(failures === 0 ? 0 : 1);
