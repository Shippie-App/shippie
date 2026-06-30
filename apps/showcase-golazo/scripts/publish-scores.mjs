#!/usr/bin/env bun
/**
 * Golazo score-feed publisher.
 *
 * Reads a complete Feed snapshot and publishes it to Shippie's lane-3 Feed Protocol:
 *   GET  /api/apps/golazo/feeds/scores -> app reads/cache-refreshes this silently
 *   POST /api/apps/golazo/feeds/scores -> admin-gated publish used by this script
 *
 * Usage:
 *   bun scripts/publish-scores.mjs --dry-run
 *   GOLAZO_PUBLISH_COOKIE='shippie_session=...' bun scripts/publish-scores.mjs
 *   bun scripts/publish-scores.mjs --input ./matchday-feed.json --origin http://localhost:4101
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const origin = opt('--origin', 'https://shippie.app').replace(/\/$/, '');
const input = path.resolve(root, opt('--input', 'public/feed.json'));
const staleHours = Number(opt('--stale-hours', '2'));
const dryRun = flag('--dry-run');
const cookie = process.env.GOLAZO_PUBLISH_COOKIE ?? '';

const sortDeep = (value) =>
  Array.isArray(value)
    ? value.map(sortDeep)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortDeep(value[key])]))
      : value;

function hashPayload(payload) {
  const str = JSON.stringify(sortDeep(payload));
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a:${(h >>> 0).toString(16).padStart(8, '0')}`;
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sanity(payload) {
  assert(isObject(payload), 'payload must be an object');
  assert(typeof payload.updatedAt === 'string' && !Number.isNaN(Date.parse(payload.updatedAt)), 'updatedAt must be an ISO timestamp');
  assert(Array.isArray(payload.live), 'live must be an array');
  for (const [i, match] of payload.live.entries()) {
    assert(isObject(match), `live[${i}] must be an object`);
    assert(typeof match.matchId === 'string' && match.matchId.length > 0, `live[${i}].matchId required`);
    assert(typeof match.home === 'string' && match.home.length > 0, `live[${i}].home required`);
    assert(typeof match.away === 'string' && match.away.length > 0, `live[${i}].away required`);
    assert(typeof match.homeGoals === 'number' && Number.isFinite(match.homeGoals) && match.homeGoals >= 0, `live[${i}].homeGoals must be a non-negative number`);
    assert(typeof match.awayGoals === 'number' && Number.isFinite(match.awayGoals) && match.awayGoals >= 0, `live[${i}].awayGoals must be a non-negative number`);
    assert(['upcoming', 'live', 'ft'].includes(match.status), `live[${i}].status must be upcoming|live|ft`);
  }
  if (payload.news != null) {
    assert(Array.isArray(payload.news), 'news must be an array when present');
    for (const [i, item] of payload.news.entries()) {
      assert(isObject(item), `news[${i}] must be an object`);
      assert(typeof item.text === 'string' && item.text.trim().length > 0, `news[${i}].text required`);
    }
  }
}

const payload = JSON.parse(fs.readFileSync(input, 'utf8'));
sanity(payload);
const hash = hashPayload(payload);

if (dryRun) {
  console.log(`DRY RUN — golazo scores ${hash}`);
  console.log(`  input       ${input}`);
  console.log(`  updatedAt   ${payload.updatedAt}`);
  console.log(`  live        ${payload.live.length}`);
  console.log(`  news        ${Array.isArray(payload.news) ? payload.news.length : 0}`);
  process.exit(0);
}

if (!cookie) {
  console.warn('GOLAZO_PUBLISH_COOKIE is not set — the platform will reply 401.');
}

const res = await fetch(`${origin}/api/apps/golazo/feeds/scores`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  body: JSON.stringify({
    dataSchema: 'golazo.scores.v1',
    payload,
    staleAfter: new Date(Date.now() + Math.max(1, staleHours) * 3_600_000).toISOString(),
    source: { kind: 'maker-upload', name: 'publish-scores.mjs' },
  }),
});

const body = await res.json().catch(() => ({}));
if (!res.ok) {
  throw new Error(`publish failed: HTTP ${res.status} ${JSON.stringify(body)}`);
}

console.log(`golazo scores ${body.changed ? `published sequence ${body.envelope?.sequence}` : 'unchanged (hash match)'}`);
