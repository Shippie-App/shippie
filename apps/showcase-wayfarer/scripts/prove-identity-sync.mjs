/**
 * prove-identity-sync.mjs — LIVE two-device identity sync proof
 *
 * Proves that two "devices" sharing one BIP39 recovery phrase merge their
 * Wayfarer trip data in real time over the REAL deployed Shippie relay.
 *
 * Usage:
 *   cd apps/showcase-wayfarer
 *   bun scripts/prove-identity-sync.mjs [origin]
 *
 * Default origin: https://shippie.app
 *
 * What it does:
 *   1. Derives syncRoomId + syncSecret from the canonical BIP39 test phrase.
 *   2. Appends a random run-suffix to the roomId so each run is isolated.
 *   3. Spins up two in-memory "devices" (A + B), each with its own Y.Doc,
 *      MemoryLocalDb, IdentitySync, and RelayProvider wired to the SAME room.
 *   4. Waits for both relays to reach status==='open'.
 *   5. Device A upserts a trip. Polls device B's DB until it appears (up to 10s).
 *   6. Device A deletes the trip. Polls device B's DB until it's gone (up to 10s).
 *   7. Cleans up both sides, exits 0 on pass / 1 on any failure.
 */

import * as Y from 'yjs';
import { deriveIdentity, mnemonicToSeed } from '@shippie/vault';
import { bindRelayProvider } from '../src/sync/relay-provider.ts';
import { createIdentitySync } from '../src/sync/identity-sync.ts';
import { MemoryLocalDb } from '../src/db/runtime.ts';
import { ensureSchema } from '../src/db/queries.ts';
import { TRIPS_TABLE } from '../src/db/schema.ts';

// ── Config ───────────────────────────────────────────────────────────────────

const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const origin = process.argv[2] ?? 'https://shippie.app';
const signalUrlBase = origin.replace(/^http/, 'ws') + '/__shippie/signal';

const POLL_INTERVAL_MS = 200;
const POLL_TIMEOUT_MS = 12_000;
const OPEN_TIMEOUT_MS = 12_000;

// ── Helpers ──────────────────────────────────────────────────────────────────

function randomHex(bytes = 6) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function log(msg) {
  console.log(`[prove-sync] ${msg}`);
}

function pass(msg) {
  console.log(`  ✓ ${msg}`);
}

function fail(msg) {
  console.error(`  ✗ ${msg}`);
}

/** Wait for a relay to reach status==='open' or throw on timeout. */
function waitForOpen(relay, label, timeoutMs = OPEN_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (relay.status === 'open') { resolve(); return; }
    const timer = setTimeout(() => {
      unsub();
      reject(new Error(`${label} relay did not open within ${timeoutMs}ms (last status: ${relay.status})`));
    }, timeoutMs);
    const unsub = relay.subscribe((state) => {
      if (state.status === 'open') {
        clearTimeout(timer);
        unsub();
        resolve();
      }
    });
  });
}

/**
 * Poll a predicate against dbB every POLL_INTERVAL_MS up to POLL_TIMEOUT_MS.
 * Returns true if predicate becomes truthy, false on timeout.
 */
async function poll(predicate, timeoutMs = POLL_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  return false;
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  let failures = 0;

  log(`Origin  : ${origin}`);
  log(`Signal  : ${signalUrlBase}`);

  // 1. Derive identity from test phrase
  log('Deriving identity from test mnemonic…');
  const seed = mnemonicToSeed(MNEMONIC);
  const identity = await deriveIdentity(seed);
  const { syncRoomId, syncSecret } = identity;

  // Append per-run suffix so concurrent runs don't collide
  const runSuffix = randomHex(6);
  const roomId = `${syncRoomId}-${runSuffix}`;

  log(`Room    : ${roomId}`);
  log(`Passphrase (syncSecret prefix): ${syncSecret.slice(0, 8)}…`);

  // 2. Spin up Device A
  log('\nDevice A — initialising…');
  const dbA = new MemoryLocalDb();
  await ensureSchema(dbA);
  const docA = new Y.Doc();
  const syncA = await createIdentitySync({ db: dbA, doc: docA });
  const relayA = bindRelayProvider({ doc: docA, roomId, passphrase: syncSecret, signalUrlBase });

  // 3. Spin up Device B
  log('Device B — initialising…');
  const dbB = new MemoryLocalDb();
  await ensureSchema(dbB);
  const docB = new Y.Doc();
  const syncB = await createIdentitySync({ db: dbB, doc: docB });
  const relayB = bindRelayProvider({ doc: docB, roomId, passphrase: syncSecret, signalUrlBase });

  // 4. Wait for both relays to open
  log('\nWaiting for relay connections…');
  try {
    await Promise.all([
      waitForOpen(relayA, 'A'),
      waitForOpen(relayB, 'B'),
    ]);
    pass('Both relays open');
  } catch (err) {
    fail(`Relay open failed: ${err.message}`);
    failures++;
    relayA.destroy();
    relayB.destroy();
    syncA.destroy();
    syncB.destroy();
    process.exit(1);
  }

  // Give both relays a moment to exchange hello+peer-joined so peer counts update
  await new Promise((r) => setTimeout(r, 500));

  log(`  Relay A peers: ${relayA.peerCount}, Relay B peers: ${relayB.peerCount}`);

  // 5. Device A upserts a trip
  const now = new Date().toISOString();
  const trip = {
    id: 't-live',
    name: 'Kyoto',
    date_from: null,
    date_to: null,
    share_code: null,
    traveller_count: 1,
    home_currency: null,
    travellers: null,
    created_at: now,
    updated_at: now,
  };

  log('\nDevice A — inserting trip "Kyoto" (id: t-live)…');
  await dbA.insert(TRIPS_TABLE, trip);
  syncA.onLocalUpsert(TRIPS_TABLE, trip);

  // 6. Poll Device B's DB for the trip
  log('Polling Device B for trip t-live…');
  const insertPropagated = await poll(async () => {
    const rows = await dbB.query(TRIPS_TABLE);
    return rows.some((r) => r.id === 't-live' && r.name === 'Kyoto');
  });

  if (insertPropagated) {
    pass('INSERT propagated A→B: trip "Kyoto" (t-live) visible in Device B DB');
  } else {
    fail('INSERT did NOT propagate within timeout — trip not found in Device B DB');
    failures++;
  }

  // 7. Device A deletes the trip
  log('\nDevice A — deleting trip t-live…');
  await dbA.delete(TRIPS_TABLE, 't-live');
  syncA.onLocalDelete(TRIPS_TABLE, 't-live');

  // 8. Poll Device B's DB for the deletion
  log('Polling Device B for deletion of t-live…');
  const deletePropagated = await poll(async () => {
    const rows = await dbB.query(TRIPS_TABLE);
    return !rows.some((r) => r.id === 't-live');
  });

  if (deletePropagated) {
    pass('DELETE propagated A→B: trip "t-live" gone from Device B DB');
  } else {
    fail('DELETE did NOT propagate within timeout — trip still present in Device B DB');
    failures++;
  }

  // 9. Cleanup
  log('\nCleaning up…');
  syncA.destroy();
  syncB.destroy();
  relayA.destroy();
  relayB.destroy();

  // Allow relay close frames to settle
  await new Promise((r) => setTimeout(r, 300));

  // 10. Summary
  console.log('');
  if (failures === 0) {
    console.log('✓ All checks passed — live two-device identity sync PROVEN');
  } else {
    console.error(`✗ ${failures} check(s) failed`);
  }

  process.exit(failures > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('[prove-sync] Fatal error:', err);
  process.exit(1);
});
