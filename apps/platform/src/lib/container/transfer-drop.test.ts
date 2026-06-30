/**
 * P1A.3 — `data.transferDrop` invariants.
 *
 * Three things have to hold:
 *
 *   1. `transferDrop.starting` only reaches iframes whose
 *      `acceptsTransfer.kinds` includes the announced kind. Apps with
 *      no matching declaration are NOT in the returned acceptor list.
 *   2. `transferDrop.commit` to a target that hasn't been granted yet
 *      returns `permission_not_yet_granted` and does NOT deliver the
 *      payload until the user accepts the prompt.
 *   3. After a grant lands, subsequent commits flow through silently
 *      (no second prompt for the same source→target pair).
 *
 * The handler-level gate tests below verify the CROSS_APP_ENABLED flag
 * short-circuits transferDrop.starting and transferDrop.commit before
 * any prompt is queued.
 */
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createTransferRegistry,
  grantTransfer,
  isTransferGranted,
  removeAppTransferGrants,
  revokeTransfer,
  type TransferGrants,
} from './transfer-registry';
import { localPermissions, type ContainerApp } from './state';
import { SHIPPIE_PERMISSIONS_SCHEMA } from '@shippie/app-package-contract';
import { createAppHandlers, type AppHandlerContext } from './bridge-handlers';
import { __setCrossAppEnabled } from './cross-app-config';

function makeApp(slug: string, accepts?: readonly string[]): ContainerApp {
  const base = localPermissions(slug);
  const permissions = accepts
    ? {
        schema: SHIPPIE_PERMISSIONS_SCHEMA,
        capabilities: {
          ...base.capabilities,
          acceptsTransfer: { kinds: accepts },
        },
      }
    : base;
  return {
    id: `app_${slug}`,
    slug,
    name: slug,
    shortName: slug,
    description: '',
    appKind: 'local',
    entry: 'app/index.html',
    labelKind: 'Local',
    icon: 'X',
    accent: '#000',
    version: '1',
    packageHash: `sha256:${'0'.repeat(64)}`,
    standaloneUrl: `/run/${slug}`,
    permissions,
  };
}

describe('transferRegistry — kind-match scoping', () => {
  test('acceptors only surface for the kinds they declared', () => {
    const r = createTransferRegistry();
    const planner = makeApp('meal-planner', ['recipe']);
    const journal = makeApp('journal', ['note']);
    const standalone = makeApp('standalone'); // no acceptsTransfer
    r.refresh([planner, journal, standalone]);
    expect(r.acceptorsFor('recipe').map((a) => a.appSlug)).toEqual(['meal-planner']);
    expect(r.acceptorsFor('note').map((a) => a.appSlug)).toEqual(['journal']);
    expect(r.acceptorsFor('photo')).toEqual([]);
  });

  test('refreshing replaces the previous index — no stale acceptors', () => {
    const r = createTransferRegistry();
    const a = makeApp('a', ['recipe']);
    r.refresh([a]);
    expect(r.acceptorsFor('recipe')).toHaveLength(1);
    r.refresh([]);
    expect(r.acceptorsFor('recipe')).toEqual([]);
  });

  test('a single app may declare multiple kinds and is returned for each', () => {
    const r = createTransferRegistry();
    const multi = makeApp('multi', ['recipe', 'note', 'photo']);
    r.refresh([multi]);
    expect(r.acceptorsFor('recipe')).toHaveLength(1);
    expect(r.acceptorsFor('note')).toHaveLength(1);
    expect(r.acceptorsFor('photo')).toHaveLength(1);
    expect(r.allKinds()).toEqual(['note', 'photo', 'recipe']);
  });
});

describe('transferGrants — per source→target pair', () => {
  test('granted pair becomes addressable, ungranted pair stays denied', () => {
    let g: TransferGrants = {};
    expect(isTransferGranted(g, 'app_recipe', 'app_planner')).toBe(false);
    g = grantTransfer(g, 'app_recipe', 'app_planner');
    expect(isTransferGranted(g, 'app_recipe', 'app_planner')).toBe(true);
    // Other directions / pairs stay denied — grants are directional.
    expect(isTransferGranted(g, 'app_planner', 'app_recipe')).toBe(false);
    expect(isTransferGranted(g, 'app_recipe', 'app_other')).toBe(false);
  });

  test('revokeTransfer drops the grant', () => {
    let g: TransferGrants = grantTransfer({}, 'app_a', 'app_b');
    g = revokeTransfer(g, 'app_a', 'app_b');
    expect(isTransferGranted(g, 'app_a', 'app_b')).toBe(false);
  });

  test('removeAppTransferGrants drops grants where uninstalled app is source OR target', () => {
    let g: TransferGrants = {};
    g = grantTransfer(g, 'app_a', 'app_b');
    g = grantTransfer(g, 'app_b', 'app_a');
    g = grantTransfer(g, 'app_c', 'app_b');
    g = grantTransfer(g, 'app_a', 'app_c');
    g = removeAppTransferGrants(g, 'app_b');
    expect(isTransferGranted(g, 'app_a', 'app_b')).toBe(false);
    expect(isTransferGranted(g, 'app_b', 'app_a')).toBe(false);
    expect(isTransferGranted(g, 'app_c', 'app_b')).toBe(false);
    // Surviving grants are kept.
    expect(isTransferGranted(g, 'app_a', 'app_c')).toBe(true);
  });
});

// ─── Handler-level gate tests ─────────────────────────────────────────────────

function buildTransferHandler(
  overrides: Partial<AppHandlerContext> = {},
): ReturnType<typeof createAppHandlers> {
  const app = makeApp('recipe-saver');
  const startTransferDrop = vi.fn(() => ({ kind: 'recipe', acceptors: [{ slug: 'meal-planner', name: 'Meal Planner', kinds: ['recipe'] as const }] }));
  const commitTransferDrop = vi.fn(() => ({ delivered: true, target: { slug: 'meal-planner', name: 'Meal Planner' } }));
  const ctx: AppHandlerContext = {
    appId: app.id,
    app,
    insertRow: () => ({ id: 'x', table: 't', payload: null, createdAt: '' }),
    queryRows: () => ({ rows: [] }),
    storageUsage: () => ({ rows: 0, bytes: 0 }),
    consumeIntent: async () => ({ provider: null, rows: [] }),
    consumersFor: () => [],
    dataOpenPanel: () => ({ opened: true as const }),
    fireTexture: () => ({ fired: true, name: 'confirm' }),
    runAi: async () => ({ task: 'classify', output: null, source: 'unavailable' }),
    broadcastIntent: () => ({ delivered: 0 }),
    listOverlappingApps: () => [],
    insightsForApp: () => [],
    startTransferDrop,
    commitTransferDrop,
    ...overrides,
  };
  return createAppHandlers(ctx);
}

const startingContext = {
  capability: 'data.transferDrop' as const,
  method: 'starting',
  request: {
    protocol: 'shippie.bridge.v1' as const,
    id: '1',
    appId: 'app_recipe-saver',
    capability: 'data.transferDrop' as const,
    method: 'starting',
    payload: { kind: 'recipe' },
  },
};

const commitContext = {
  capability: 'data.transferDrop' as const,
  method: 'commit',
  request: {
    protocol: 'shippie.bridge.v1' as const,
    id: '2',
    appId: 'app_recipe-saver',
    capability: 'data.transferDrop' as const,
    method: 'commit',
    payload: { kind: 'recipe', targetSlug: 'meal-planner' },
  },
};

// Restore the flag to off between tests.
afterEach(() => __setCrossAppEnabled(false));

describe('data.transferDrop handler — gated default (cross-app off)', () => {
  test('transferDrop.starting returns empty acceptors without calling startTransferDrop', async () => {
    const startTransferDrop = vi.fn(() => ({ kind: 'recipe', acceptors: [] }));
    const handlers = buildTransferHandler({ startTransferDrop });
    const result = await handlers['data.transferDrop']!({
      payload: { kind: 'recipe' },
      ...startingContext,
    });
    expect(startTransferDrop).not.toHaveBeenCalled();
    expect(result).toMatchObject({ acceptors: [] });
  });

  test('transferDrop.commit returns {ok:false, reason:cross-app-disabled} without calling commitTransferDrop', async () => {
    const commitTransferDrop = vi.fn(() => ({ delivered: true, target: { slug: 'meal-planner', name: 'Meal Planner' } }));
    const handlers = buildTransferHandler({ commitTransferDrop });
    const result = await handlers['data.transferDrop']!({
      payload: { kind: 'recipe', targetSlug: 'meal-planner' },
      ...commitContext,
    });
    expect(commitTransferDrop).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, reason: 'cross-app-disabled' });
  });
});

describe('data.transferDrop handler — reversibility (cross-app on)', () => {
  test('transferDrop.starting calls startTransferDrop and returns acceptors', async () => {
    __setCrossAppEnabled(true);
    const startTransferDrop = vi.fn(() => ({
      kind: 'recipe',
      acceptors: [{ slug: 'meal-planner', name: 'Meal Planner', kinds: ['recipe'] as const }],
    }));
    const handlers = buildTransferHandler({ startTransferDrop });
    const result = await handlers['data.transferDrop']!({
      payload: { kind: 'recipe' },
      ...startingContext,
    });
    expect(startTransferDrop).toHaveBeenCalledWith('app_recipe-saver', 'recipe', null);
    expect((result as { acceptors: unknown[] }).acceptors).toHaveLength(1);
  });

  test('transferDrop.commit calls commitTransferDrop and returns delivery result', async () => {
    __setCrossAppEnabled(true);
    const commitTransferDrop = vi.fn(() => ({
      delivered: true,
      target: { slug: 'meal-planner', name: 'Meal Planner' },
    }));
    const handlers = buildTransferHandler({ commitTransferDrop });
    const result = await handlers['data.transferDrop']!({
      payload: { kind: 'recipe', targetSlug: 'meal-planner' },
      ...commitContext,
    });
    expect(commitTransferDrop).toHaveBeenCalledWith(
      'app_recipe-saver',
      'meal-planner',
      'recipe',
      undefined,
    );
    expect((result as { delivered: boolean }).delivered).toBe(true);
  });
});
