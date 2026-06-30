import { describe, it, expect } from 'bun:test';
import { createBackupController } from './backup-controller';
import { memoryStorage } from './identity-store';
import type { SnapshotStore } from '@shippie/local-runtime-contract';

/** In-memory SnapshotStore for hermetic tests. */
function fakeStore(): SnapshotStore {
  let stored: Uint8Array = new Uint8Array();
  return {
    async snapshot() {
      return stored;
    },
    async restore(bytes: Uint8Array) {
      stored = bytes;
    },
  };
}

/**
 * Common opts used for hermetic (non-network) tests.
 * Uses memoryStorage so no IndexedDB is needed, and a fake fetchImpl
 * that returns a no-op success for any network calls.
 */
function hermeticOpts(extra?: { isEmpty?: () => boolean | Promise<boolean> }) {
  return {
    appSlug: 'test-app',
    store: fakeStore(),
    vaultOpts: {
      storage: memoryStorage(),
      // Provide a fake fetch that never actually sends — prevents any accidental
      // real network calls in these hermetic tests.
      fetchImpl: async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
        return new Response(JSON.stringify([]), { status: 200 });
      },
    },
    ...extra,
  };
}

describe('BackupController — state machine', () => {
  it('getSnapshot() starts as {enabled:false, phase:"off", lastSavedAt:null}', () => {
    const controller = createBackupController(hermeticOpts());
    expect(controller.getSnapshot()).toEqual({
      enabled: false,
      phase: 'off',
      lastSavedAt: null,
    });
  });

  it('after init() with no saved identity, snapshot stays off', async () => {
    const controller = createBackupController(hermeticOpts());
    await controller.init();
    expect(controller.getSnapshot()).toEqual({
      enabled: false,
      phase: 'off',
      lastSavedAt: null,
    });
  });

  it('startTurnOn() returns a 12-word mnemonic phrase', async () => {
    const controller = createBackupController(hermeticOpts());
    const phrase = await controller.startTurnOn();
    expect(typeof phrase).toBe('string');
    const words = phrase.trim().split(/\s+/);
    expect(words).toHaveLength(12);
  });

  it('after startTurnOn(), recoveryPhrase() returns the same phrase', async () => {
    const controller = createBackupController(hermeticOpts());
    const phrase = await controller.startTurnOn();
    const recovered = controller.recoveryPhrase();
    expect(recovered).not.toBeNull();
    expect(recovered).toBe(phrase);
  });

  it('notifyChange() before any identity is a safe no-op (does not throw)', () => {
    const controller = createBackupController(hermeticOpts());
    expect(() => controller.notifyChange()).not.toThrow();
  });

  it('subscribe() returns an unsubscribe function that stops notifications', async () => {
    const controller = createBackupController(hermeticOpts());
    const calls: number[] = [];
    const unsub = controller.subscribe(() => calls.push(1));
    expect(typeof unsub).toBe('function');

    // Turn on to trigger a snapshot change via startTurnOn (no setSnap called, so
    // we trigger directly via a manual test approach: call unsub and verify no more calls).
    unsub();

    // After unsubscribing, calling startTurnOn still works but listener not invoked
    // (startTurnOn itself doesn't call setSnap — that's confirmFirstBackup's job).
    // To verify the unsub works: re-subscribe and confirm it fires, then unsub and confirm stop.
    let fired = false;
    const unsub2 = controller.subscribe(() => {
      fired = true;
    });

    // erase() calls setSnap which notifies listeners
    await controller.erase();
    expect(fired).toBe(true);

    fired = false;
    unsub2();

    // After unsubscribing, erase again — should NOT fire
    await controller.erase();
    expect(fired).toBe(false);
  });

  it('after erase(), snapshot resets to {enabled:false, phase:"off", lastSavedAt:null}', async () => {
    const controller = createBackupController(hermeticOpts());
    // First turn on so we have some state
    await controller.startTurnOn();
    // Now erase
    await controller.erase();
    expect(controller.getSnapshot()).toEqual({
      enabled: false,
      phase: 'off',
      lastSavedAt: null,
    });
  });

  it('reuses the same stored Shippie Vault identity across app controllers', async () => {
    const storage = memoryStorage();
    const fetchImpl = async (): Promise<Response> => new Response(JSON.stringify([]), { status: 200 });
    const lift = createBackupController({
      appSlug: 'lift',
      store: fakeStore(),
      vaultOpts: { storage, fetchImpl },
    });
    const palate = createBackupController({
      appSlug: 'palate',
      store: fakeStore(),
      vaultOpts: { storage, fetchImpl },
    });

    const phrase = await lift.startTurnOn();
    await palate.init();

    expect(palate.getSnapshot().enabled).toBe(true);
    expect(palate.recoveryPhrase()).toBe(phrase);
  });

  it('forgetDevice() disconnects locally without erasing the server vault', async () => {
    const storage = memoryStorage();
    let eraseCalls = 0;
    const controller = createBackupController({
      appSlug: 'lift',
      store: fakeStore(),
      vaultOpts: {
        storage,
        fetchImpl: async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
          if (String(input).includes('/erase')) eraseCalls += 1;
          return new Response(JSON.stringify([]), { status: 200 });
        },
      },
    });

    await controller.startTurnOn();
    await controller.forgetDevice();

    expect(controller.getSnapshot()).toEqual({
      enabled: false,
      phase: 'off',
      lastSavedAt: null,
    });
    expect(await storage.get()).toBeNull();
    expect(eraseCalls).toBe(0);
  });
});
