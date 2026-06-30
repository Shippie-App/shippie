// palate. — App root
// Single debounced blob, createLocalNavigation, 1s global tick, intent wires.

import { useEffect, useMemo, useRef, useState } from 'react';
import { createShippieIframeSdk } from '@shippie/iframe-sdk';
import { createLocalNavigation } from '@shippie/sdk/wrapper';

import { load, save, newId } from './lib/store.ts';
import { assetUrl } from './lib/asset-url.ts';
import { makeRevealGate } from './lib/reveal-gate.ts';
import { backupController } from './backup/controller.ts';
import type { PalateState, Timer, Ferment, Formula, Bake, KitchenNote, GlanceWorkflow, Cook, Recipe, RecipeVersion, CookNote } from './lib/types.ts';
import { attachNote } from './lib/store.ts';
import { shoppingListRows, recipeSavedPayload, recipeRemixedPayload, mealPlannedPayload, planShoppingListRows } from './lib/intents.ts';
import { buildShoppingList, addEntry, removeEntry, createPlan } from './lib/plan.ts';
import { addToPantry, removeFromPantry, toPantryLines } from './lib/pantry.ts';
import { Pantry } from './screens/Pantry.tsx';
import type { Unit } from './lib/types.ts';
import type { MealPlan } from './lib/recipe-types.ts';
import { remainingSeconds, q10Remaining } from './lib/engine.ts';
import { buildCookPlan } from './lib/cook.ts';
import type { AddKind } from './components/AddChooser.tsx';

import { Rail } from './screens/Rail.tsx';
import { Dial, type DialState } from './screens/Dial.tsx';
import { Glance, COUNTRY_LOAF_WORKFLOW } from './screens/Glance.tsx';
import { Scale } from './screens/Scale.tsx';
import { More, type MoreView } from './screens/More.tsx';
import { Shelf } from './screens/Shelf.tsx';
import { Discover, type StarterRecipeTemplate } from './screens/Discover.tsx';
import { Capture } from './screens/Capture.tsx';
import { RecipeView } from './screens/RecipeView.tsx';
import { Remix } from './screens/Remix.tsx';
import { Profile } from './screens/Profile.tsx';
import { Plan } from './screens/Plan.tsx';
import { SharedDiscover } from './screens/SharedDiscover.tsx';
import { buildPublishedFromVersion, importPublishedAsLocal } from './lib/publish.ts';
import type { PublishedRecipe } from './lib/publish.ts';
import { resolveRecipePublishTransport, seededDiscoverExamples } from './lib/publish-transport.ts';
import { parseRecipeText } from './lib/parse.ts';
import { createRootVersion } from './lib/lineage.ts';

export type Screen = 'discover' | 'shared' | 'rail' | 'dial' | 'glance' | 'scale' | 'more' | 'shelf' | 'capture' | 'recipe' | 'remix' | 'plan' | 'profile' | 'pantry';

/** Screens visible in the bottom nav bar. Exported for testing. */
export const NAV_SCREENS: Screen[] = ['discover', 'shelf', 'capture', 'plan'];
const NAV_LABELS: Partial<Record<Screen, string>> = {
  discover: 'Discover',
  shared: 'Shared',
  shelf: 'Saved',
  capture: 'Capture',
  plan: 'Plan',
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoInNDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function navLabel(screen: Screen): string {
  return NAV_LABELS[screen] ?? screen;
}

type NavState = { screen: Screen; fermentId?: string };
interface RouteState {
  screen: Screen;
  recipeId: string | null;
  versionId: string | null;
}

const ROUTE_SCREENS: Screen[] = ['discover','shared','rail','dial','glance','scale','more','shelf','capture','recipe','remix','plan','profile','pantry'];

function isScreen(value: string | null | undefined): value is Screen {
  return Boolean(value && ROUTE_SCREENS.includes(value as Screen));
}

function readHashRoute(): RouteState {
  if (typeof window === 'undefined') return { screen: 'discover', recipeId: null, versionId: null };
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
  const params = new URLSearchParams(hash);
  const screen = isScreen(params.get('screen')) ? params.get('screen') as Screen : 'discover';
  return {
    screen,
    recipeId: params.get('recipe') || null,
    versionId: params.get('version') || null,
  };
}

function routeHash(route: RouteState): string {
  const params = new URLSearchParams();
  params.set('screen', route.screen);
  if (['recipe', 'remix', 'profile', 'glance'].includes(route.screen) && route.recipeId) {
    params.set('recipe', route.recipeId);
  }
  if (['recipe', 'remix', 'profile', 'glance'].includes(route.screen) && route.versionId) {
    params.set('version', route.versionId);
  }
  return `#${params.toString()}`;
}

function writeHashRoute(route: RouteState, replace = false) {
  if (typeof window === 'undefined' || typeof history === 'undefined') return;
  const next = routeHash(route);
  if (window.location.hash === next) return;
  const url = `${window.location.pathname}${window.location.search}${next}`;
  if (replace) history.replaceState({ __palateRoute: true }, '', url);
  else history.pushState({ __palateRoute: true }, '', url);
}

const shippie = createShippieIframeSdk({ appId: 'app_palate' });

// ─── Crossed-wifi icon (SVG inline) ──────────────────────────
function OfflineIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 3 }}>
      <path d="M2 2l12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M8 12a1 1 0 1 1 0 2 1 1 0 0 1 0-2z" fill="currentColor" />
      <path d="M5.5 9.5C6.4 8.6 7.15 8.1 8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M3 7C4.6 5.6 6.2 5 8 5c.5 0 1 .05 1.5.15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function App() {
  const initialRouteRef = useRef<RouteState | null>(null);
  if (initialRouteRef.current === null) initialRouteRef.current = readHashRoute();
  const [store, setStore] = useState<PalateState>(() => load());
  const storeRef = useRef(store);
  const [now, setNow] = useState(() => Date.now());
  const [screen, setScreen] = useState<Screen>(() => {
    // Support test harness init via window.__PALATE_INIT_SCREEN
    const init = typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__PALATE_INIT_SCREEN;
    if (init && isScreen(init as string)) return init as Screen;
    return initialRouteRef.current?.screen ?? 'discover';
  });
  const [photoWarningId, setPhotoWarningId] = useState<string | null>(null);
  const [moreInitialView, setMoreInitialView] = useState<MoreView>('index');
  const [scaleLoaves, setScaleLoaves] = useState(2);
  // Recipe navigation state
  const [activeRecipeId, setActiveRecipeId] = useState<string | null>(() => initialRouteRef.current?.recipeId ?? null);
  const [activeRecipeVersionId, setActiveRecipeVersionId] = useState<string | null>(() => initialRouteRef.current?.versionId ?? null);
  // Cook mode: when set, Glance drives from this recipe version's steps
  const [cookRecipeVersionId, setCookRecipeVersionId] = useState<string | null>(() => (
    initialRouteRef.current?.screen === 'glance' ? initialRouteRef.current.versionId : null
  ));
  // Meal planner: id of the active (most recently used) plan
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  // Gate render until backup controller has initialised (handles auto-restore on a new device).
  const [backupReady, setBackupReady] = useState(false);
  // Set once the user mutates state — guards the post-restore re-read below from
  // clobbering live edits if init() resolves slowly (after the reveal timer).
  const userEditedRef = useRef(false);

  // 1s global tick
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Initialise backup controller once on mount. On a fresh device with an existing
  // vault identity this auto-restores localStorage — we then reload the store state.
  useEffect(() => {
    const gate = makeRevealGate(() => setBackupReady(true));
    // Local-first: palate's data already lives in localStorage, so never block
    // first paint more than ~1.5s on a network-touching backup/restore init.
    // If the vault status call is slow or hangs (e.g. a platform/CDN blip), the
    // app still paints from local state instead of trapping the user on
    // "Loading…" — the bug that made a transient hosted 503 look like a dead app.
    const timer = setTimeout(() => gate.fire(), 1500);
    backupController.init().then(() => {
      // Re-read localStorage in case init() auto-restored data. Skip if the user
      // has already started editing (slow-init edge) so a late restore re-read
      // never clobbers live changes.
      if (!userEditedRef.current) setStore(load());
    }).catch(() => {
      /* stay local */
    }).finally(() => {
      clearTimeout(timer);
      gate.fire();
    });
    return () => clearTimeout(timer);
  }, []);

  // createLocalNavigation wiring
  const nav = useMemo(
    () =>
      createLocalNavigation<NavState>(
        { screen: 'discover' },
        (next) => {
          setScreen(next.screen);
        },
        { isEqual: (a, b) => a.screen === b.screen && a.fermentId === b.fermentId },
      ),
    [],
  );
  useEffect(() => () => nav.destroy(), [nav]);

  // Publish/Discover transport (device-local in Wave 1/3; a one-line swap to the
  // moderated server transport later — see resolveRecipePublishTransport).
  const publishTransport = useMemo(() => resolveRecipePublishTransport(), []);
  const discoverSeeds = useMemo(() => seededDiscoverExamples(), []);

  useEffect(() => {
    function handleBrowserRoute() {
      const route = readHashRoute();
      setScreen(route.screen);
      setActiveRecipeId(route.recipeId);
      setActiveRecipeVersionId(route.versionId);
      setCookRecipeVersionId(route.screen === 'glance' ? route.versionId : null);
      if (route.screen === 'more') setMoreInitialView('index');
    }

    window.addEventListener('popstate', handleBrowserRoute);
    window.addEventListener('hashchange', handleBrowserRoute);
    return () => {
      window.removeEventListener('popstate', handleBrowserRoute);
      window.removeEventListener('hashchange', handleBrowserRoute);
    };
  }, []);

  // Keep storeRef current so setTimeout callbacks read post-update state
  useEffect(() => { storeRef.current = store; }, [store]);

  // Debounced save + notify the backup scheduler of a change
  useEffect(() => {
    save(store);
    backupController.notifyChange();
  }, [store]);

  // Watch for timer completions → broadcast intent + check ferments
  const prevRunningRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const nowRunning = new Set(
      store.timers.filter((t) => t.status === 'running').map((t) => t.id)
    );
    // Detect done timers this tick
    for (const t of store.timers) {
      if (t.status === 'running' && remainingSeconds(t, now) <= 0) {
        // Mark done
        update((s) => ({
          ...s,
          timers: s.timers.map((x) => x.id === t.id ? { ...x, status: 'done' } : x),
        }));
        try {
          void shippie.feel.texture('milestone');
        } catch { /* ignore */ }
      }
    }

    // Mark completed ferments as done
    for (const f of store.ferments) {
      if (f.status !== 'active') continue;
      const elapsed_s = (now - f.started_at) / 1000;
      const rem = f.dough_temp_c != null
        ? q10Remaining(f.target_duration_s, elapsed_s, f.dough_temp_c)
        : Math.max(0, f.target_duration_s - elapsed_s);
      if (rem <= 0) {
        update((s) => ({
          ...s,
          ferments: s.ferments.map((x) => x.id === f.id ? { ...x, status: 'done' } : x),
        }));
      }
    }

    prevRunningRef.current = nowRunning;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  // Intent subscriptions — consume pantry-inventory (declared in shippie.json consumes)
  useEffect(() => {
    const unsub1 = shippie.intent.subscribe('pantry-inventory', (_b) => {
      // Surface quietly in Scale/More — stored as hint for now
    });
    return () => { unsub1?.(); };
  }, []);

  function update(fn: (s: PalateState) => PalateState) {
    userEditedRef.current = true;
    setStore((s) => fn(s));
  }

  // ─── Navigation helpers ───────────────────────────────────
  function goScreen(s: Screen) {
    const nextRecipeId = ['recipe', 'remix', 'profile', 'glance'].includes(s) ? activeRecipeId : null;
    const nextVersionId = ['recipe', 'remix', 'profile', 'glance'].includes(s) ? activeRecipeVersionId : null;
    if (s === 'more') setMoreInitialView('index');
    setScreen(s);
    if (s !== 'glance') setCookRecipeVersionId(null);
    writeHashRoute({ screen: s, recipeId: nextRecipeId, versionId: nextVersionId });
    void nav.navigate({ screen: s }, { kind: 'crossfade', history: 'none' });
  }

  function routeTo(
    s: Screen,
    opts: { recipeId?: string | null; versionId?: string | null; replace?: boolean } = {},
  ) {
    const nextRecipeId = opts.recipeId !== undefined ? opts.recipeId : activeRecipeId;
    const nextVersionId = opts.versionId !== undefined ? opts.versionId : activeRecipeVersionId;
    if (s === 'more') setMoreInitialView('index');
    setScreen(s);
    setActiveRecipeId(nextRecipeId);
    setActiveRecipeVersionId(nextVersionId);
    if (s !== 'glance') setCookRecipeVersionId(null);
    writeHashRoute({ screen: s, recipeId: nextRecipeId, versionId: nextVersionId }, opts.replace);
    void nav.navigate({ screen: s }, { kind: 'crossfade', history: 'none' });
  }

  function openMoreView(view: MoreView) {
    setMoreInitialView(view);
    setScreen('more');
    writeHashRoute({ screen: 'more', recipeId: null, versionId: null });
    void nav.navigate({ screen: 'more' }, { kind: 'crossfade', history: 'none' });
  }

  function handleAddPick(kind: AddKind) {
    if (kind === 'formula') goScreen('scale');
    if (kind === 'step') openMoreView('workflows');
    if (kind === 'calc') openMoreView('ddt');
    if (kind === 'note') openMoreView('note');
  }

  // ─── Timer mutations ──────────────────────────────────────
  function addTimer(label: string, duration_s: number, context?: string) {
    const t: Timer = {
      id: newId(),
      label,
      context,
      duration_s,
      status: 'idle',
      colour: context === 'oven' ? 'red' : 'green',
      created_at: Date.now(),
    };
    update((s) => ({ ...s, timers: [...s.timers, t] }));
  }

  // One-tap quick timer: created already running, no form, no second tap.
  function addRunningTimer(label: string, duration_s: number, context?: string) {
    const t: Timer = {
      id: newId(),
      label,
      context,
      duration_s,
      status: 'running',
      started_at: Date.now(),
      elapsed_before_pause_s: 0,
      colour: context === 'oven' ? 'red' : 'green',
      created_at: Date.now(),
    };
    update((s) => ({ ...s, timers: [...s.timers, t] }));
  }

  function extendTimer(id: string) {
    update((s) => ({
      ...s,
      timers: s.timers.map((t) => {
        if (t.id !== id) return t;
        if (t.status === 'running') {
          return { ...t, duration_s: t.duration_s + 60 };
        }
        if (t.status === 'paused') {
          return { ...t, duration_s: t.duration_s + 60 };
        }
        return t;
      }),
    }));
  }

  function clearTimer(id: string) {
    update((s) => ({ ...s, timers: s.timers.filter((t) => t.id !== id) }));
  }

  function startTimer(id: string) {
    const nowMs = Date.now();
    update((s) => ({
      ...s,
      timers: s.timers.map((t) => {
        if (t.id !== id || t.status !== 'idle') return t;
        return { ...t, status: 'running', started_at: nowMs, elapsed_before_pause_s: 0 };
      }),
    }));
  }

  // ─── Dial mutations ───────────────────────────────────────
  function handleDialWind(minutes: number) {
    update((s) => ({
      ...s,
      dial: { ...s.dial, minutes, status: 'idle', started_at: undefined, duration_s: undefined },
    }));
  }

  function handleDialStart() {
    const nowMs = Date.now();
    const duration_s = Math.round(store.dial.minutes * 60);
    update((s) => ({
      ...s,
      dial: { ...s.dial, status: 'running', started_at: nowMs, duration_s },
    }));
    // Also add a rail ticket
    addTimer(`Dial`, duration_s, undefined);
  }

  function handleDialStop() {
    update((s) => ({
      ...s,
      dial: { ...s.dial, status: 'idle' },
    }));
  }

  function handleDialReset() {
    update((s) => ({
      ...s,
      dial: { ...s.dial, status: 'idle', started_at: undefined, duration_s: undefined },
    }));
  }

  // ─── Glance mutations ─────────────────────────────────────
  function handleGlanceAdvance(nextIndex: number) {
    update((s) => ({ ...s, glance: { ...s.glance, stepIndex: nextIndex } }));
  }

  function activeWorkflowName(s: PalateState): string {
    return s.workflows.find((w) => w.id === s.glance.workflowId)?.name ?? 'Country Loaf';
  }

  function handleGlanceComplete() {
    let mealName: string;
    if (cookRecipeVersionId) {
      // Cooking a recipe version — use the recipe title as the meal name
      const version = store.recipeVersions.find((v) => v.id === cookRecipeVersionId);
      const recipe = version ? store.recipes.find((r) => r.id === version.recipeId) : null;
      mealName = recipe?.title ?? 'Recipe';
      setCookRecipeVersionId(null);
    } else {
      mealName = activeWorkflowName(store);
    }
    try {
      void shippie.intent.broadcast('cooked-meal', [{ meal_name: mealName, cooked_at: new Date().toISOString() }]);
    } catch { /* ignore */ }
    // Reset step index
    update((s) => ({ ...s, glance: { ...s.glance, stepIndex: 0 } }));
  }

  function handlePickWorkflow(id: string) {
    update((s) => ({ ...s, glance: { ...s.glance, workflowId: id, stepIndex: 0 } }));
  }


  // ─── Scale mutations ──────────────────────────────────────
  function handleTotalChange(g: number) {
    update((s) => {
      if (!s.formulas.length) return s;
      const id = s.activeFormulaId ?? s.formulas[0]!.id;
      return {
        ...s,
        formulas: s.formulas.map((f) => f.id === id ? { ...f, total_dough_g: g } : f),
      };
    });
  }

  function handleFormulaChange(id: string) {
    update((s) => ({ ...s, activeFormulaId: id }));
  }

  function saveFormula(f: Formula) {
    update((s) => ({
      ...s,
      formulas: s.formulas.map((x) => x.id === f.id ? f : x),
    }));
  }

  function saveFormulaAsNew(f: Formula) {
    const clone: Formula = {
      ...f,
      id: newId(),
      version: 1,
      ingredients: f.ingredients.map((i) => ({ ...i })),
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    update((s) => ({ ...s, formulas: [...s.formulas, clone], activeFormulaId: clone.id }));
  }

  // ─── Workflow mutations (Glance editor) ───────────────────
  function saveWorkflow(w: GlanceWorkflow) {
    update((s) => {
      const exists = s.workflows.some((x) => x.id === w.id);
      return {
        ...s,
        workflows: exists ? s.workflows.map((x) => x.id === w.id ? w : x) : [...s.workflows, w],
      };
    });
  }

  function deleteWorkflow(id: string) {
    update((s) => {
      if (s.workflows.length <= 1) return s; // never drop the last one
      const workflows = s.workflows.filter((w) => w.id !== id);
      const glance = s.glance.workflowId === id
        ? { ...s.glance, workflowId: workflows[0]!.id, stepIndex: 0 }
        : s.glance;
      return { ...s, workflows, glance };
    });
  }

  // ─── Cook mutations ───────────────────────────────────────
  function startCook(cookId: string) {
    const cook = store.cooks.find((c) => c.id === cookId);
    if (!cook) return;
    const plan = buildCookPlan(cook);
    const nowMs = Date.now();
    const runId = newId();
    update((s) => ({
      ...s,
      timers: [
        ...s.timers,
        ...plan.timers.map((timer): Timer => ({
          id: newId(),
          label: timer.label,
          context: timer.context,
          duration_s: timer.duration_s,
          status: 'idle',
          colour: timer.context === 'oven' ? 'red' : 'green',
          created_at: nowMs,
        })),
      ],
      probe: plan.probe?.cut ? { ...s.probe, cut: plan.probe.cut } : s.probe,
      glance: plan.glance ? { ...s.glance, ...plan.glance } : s.glance,
      activeFormulaId: plan.scale?.formulaId ?? s.activeFormulaId,
      activeCookId: cook.id,
      activeCookRunId: runId,
      cookRuns: [
        {
          id: runId,
          cookId: cook.id,
          cookName: cook.name,
          started_at: nowMs,
          timer_count: plan.timers.length,
          probe_c: plan.probe?.targetC,
          loaves: plan.scale?.loaves,
        },
        ...s.cookRuns,
      ].slice(0, 40),
    }));
    if (plan.scale) setScaleLoaves(plan.scale.loaves);
    goScreen('rail');
  }

  function advanceActiveCookStep() {
    const activeCook = store.activeCookId ? store.cooks.find((cook) => cook.id === store.activeCookId) : null;
    const workflow = activeCook?.workflowId ? store.workflows.find((w) => w.id === activeCook.workflowId) : null;
    const stepCount = workflow?.steps.length ?? 0;
    if (stepCount === 0) return;
    update((s) => ({
      ...s,
      glance: { ...s.glance, stepIndex: (s.glance.stepIndex + 1) % stepCount },
    }));
  }

  function finishCook(draft: { notes?: string; changes?: string }) {
    const runId = store.activeCookRunId;
    const cookId = store.activeCookId;
    if (!cookId) return;
    const cook = store.cooks.find((c) => c.id === cookId);
    const nowMs = Date.now();
    update((s) => ({
      ...s,
      activeCookId: undefined,
      activeCookRunId: undefined,
      cookRuns: runId
        ? s.cookRuns.map((run) => run.id === runId ? {
            ...run,
            finished_at: nowMs,
            probe_c: cook?.probeTargetC ?? run.probe_c,
            loaves: cook?.loaves ?? run.loaves,
            notes: draft.notes,
            changes: draft.changes,
          } : run)
        : cook
        ? [
            {
              id: newId(),
              cookId: cook.id,
              cookName: cook.name,
              started_at: nowMs,
              finished_at: nowMs,
              timer_count: s.timers.filter((timer) => timer.context === cook.name).length,
              probe_c: cook.probeTargetC,
              loaves: cook.loaves,
              notes: draft.notes,
              changes: draft.changes,
            },
            ...s.cookRuns,
          ].slice(0, 40)
        : s.cookRuns,
    }));
  }

  function repeatCook(cookId: string) {
    startCook(cookId);
  }

  function saveCook(cook: Cook) {
    update((s) => {
      const exists = s.cooks.some((x) => x.id === cook.id);
      return {
        ...s,
        cooks: exists ? s.cooks.map((x) => x.id === cook.id ? cook : x) : [...s.cooks, cook],
      };
    });
  }

  function deleteCook(id: string) {
    update((s) => {
      if (s.cooks.length <= 1) return s;
      const cooks = s.cooks.filter((cook) => cook.id !== id);
      return {
        ...s,
        cooks,
        activeCookId: s.activeCookId === id ? undefined : s.activeCookId,
      };
    });
  }

  // ─── More mutations ───────────────────────────────────────
  function addBake(b: Bake) {
    update((s) => ({ ...s, bakes: [...s.bakes, b] }));
  }

  function handleTonightsNoteChange(content: string) {
    update((s) => ({ ...s, tonightsNote: content }));
  }

  // ─── Recipe mutations ─────────────────────────────────────

  /** Add a newly captured recipe + its root version; broadcasts recipe-saved. */
  function addRecipe(recipe: Recipe, rootVersion: RecipeVersion) {
    update((s) => ({
      ...s,
      recipes: [...s.recipes, recipe],
      recipeVersions: [...s.recipeVersions, rootVersion],
    }));
    try {
      void shippie.intent.broadcast('recipe-saved', recipeSavedPayload(recipe));
    } catch { /* ignore */ }
  }

  /** Add a remix version; broadcasts recipe-remixed. */
  function addRecipeVersion(version: RecipeVersion) {
    update((s) => ({
      ...s,
      recipeVersions: [...s.recipeVersions, version],
    }));
    try {
      void shippie.intent.broadcast('recipe-remixed', recipeRemixedPayload(version));
    } catch { /* ignore */ }
  }

  /** Broadcast shopping-list intent from a version's ingredient list. */
  function broadcastShoppingList(version: RecipeVersion) {
    try {
      void shippie.intent.broadcast('shopping-list', shoppingListRows(version));
    } catch { /* ignore */ }
  }

  /** Track one-tap recipe shopping items without turning the list into a chore. */
  function toggleShoppingItem(key: string, checked: boolean) {
    update((s) => {
      const shoppingChecked = { ...s.shoppingChecked };
      if (checked) shoppingChecked[key] = true;
      else delete shoppingChecked[key];
      return { ...s, shoppingChecked };
    });
  }

  /**
   * Non-destructive restore: adds the new version to the store and switches
   * the active version pointer to it. Called from RecipeView's restore button.
   */
  function handleRestoreVersion(newVersion: RecipeVersion) {
    addRecipeVersion(newVersion);
    setActiveRecipeVersionId(newVersion.id);
    routeTo('recipe', { recipeId: newVersion.recipeId, versionId: newVersion.id, replace: true });
  }

  function saveStarterRecipe(template: StarterRecipeTemplate): { recipe: Recipe; rootVersion: RecipeVersion } {
    const recipe = parseRecipeText(template.raw);
    const rootVersion = createRootVersion(recipe);
    addRecipe(recipe, rootVersion);
    return { recipe, rootVersion };
  }

  function handleStarterRecipe(template: StarterRecipeTemplate, action: 'save' | 'remix' | 'cook') {
    const { recipe, rootVersion } = saveStarterRecipe(template);
    if (action === 'remix') {
      routeTo('remix', { recipeId: recipe.id, versionId: rootVersion.id });
      return;
    }
    if (action === 'cook') {
      setCookRecipeVersionId(rootVersion.id);
      update((s) => ({ ...s, glance: { ...s.glance, stepIndex: 0 } }));
      routeTo('glance', { recipeId: recipe.id, versionId: rootVersion.id });
      return;
    }
    routeTo('recipe', { recipeId: recipe.id, versionId: rootVersion.id });
  }

  /** Add a cook note to the store (uses attachNote for immutable update). */
  function addCookNote(note: CookNote) {
    update((s) => attachNote(s, note));
  }

  /** Persist an updated TasteProfile; vault snapshot picks it up on next save. */
  function saveTasteProfile(profile: PalateState['tasteProfile']) {
    update((s) => ({ ...s, tasteProfile: profile }));
  }

  // ─── Publish / Discover ───────────────────────────────────

  /**
   * Build the EXACT sanitized payload the publish sheet previews + ships. The
   * sheet shows this object and publishes the same one — what you see is what's
   * shared. Reads from `storeRef` so it's stable for the active recipe.
   */
  function buildPublishPreview(versionId: string, includeNoteIds: string[]): PublishedRecipe {
    const recipeId = activeRecipeId;
    if (!recipeId) throw new Error('buildPublishPreview: no active recipe');
    return buildPublishedFromVersion(storeRef.current, recipeId, versionId, { includeNoteIds });
  }

  /** Ship a previewed payload via the resolved transport (device-local for now). */
  function handlePublish(published: PublishedRecipe) {
    return publishTransport.publish(published);
  }

  /** Import a discovered recipe as a fresh local copy + broadcast recipe-saved. */
  function handleImportPublished(published: PublishedRecipe) {
    const { recipe, rootVersion } = importPublishedAsLocal(published);
    addRecipe(recipe, rootVersion);
    // Best-effort: bump the server import_count (idempotent per device). No-op
    // for the local transport; never blocks the local import.
    void publishTransport.recordImport?.(published);
  }

  // ─── Pantry mutations ─────────────────────────────────────
  function handleAddPantry(name: string, qty?: number, unit?: Unit) {
    update((s) => ({ ...s, pantry: addToPantry(s.pantry, name, qty, unit) }));
  }
  function handleRemovePantry(id: string) {
    update((s) => ({ ...s, pantry: removeFromPantry(s.pantry, id) }));
  }

  // ─── Meal plan mutations ──────────────────────────────────

  /** Create and store a new plan; makes it the active plan. Does NOT broadcast
   *  meal-planned — a zero-entry plan carries no useful signal; broadcast happens
   *  on the first entry addition instead. */
  function handleCreatePlan(plan: MealPlan) {
    update((s) => ({ ...s, mealPlans: [...s.mealPlans, plan] }));
    setActivePlanId(plan.id);
  }

  /** Add an entry to the active plan; broadcasts meal-planned + shopping-list. */
  function handleAddPlanEntry(entry: MealPlan['entries'][number]) {
    if (!activePlanId) return;
    const plan = storeRef.current.mealPlans.find((p) => p.id === activePlanId);
    if (!plan) return;
    // Compute the updated plan ONCE — used for both the state write and the broadcast.
    const updatedPlan = addEntry(plan, entry);
    update((s) => ({
      ...s,
      mealPlans: s.mealPlans.map((p) => p.id === activePlanId ? updatedPlan : p),
    }));
    try {
      void shippie.intent.broadcast('meal-planned', mealPlannedPayload(updatedPlan));
      const items = buildShoppingList(updatedPlan, storeRef.current.recipes, storeRef.current.recipeVersions, { pantry: toPantryLines(storeRef.current.pantry) });
      void shippie.intent.broadcast('shopping-list', planShoppingListRows(items, updatedPlan.id));
    } catch { /* ignore */ }
  }

  /** Add the active recipe version to today's plan, creating a week plan when needed. */
  function handleAddRecipeToPlan(recipeId: string, versionId: string) {
    const date = todayIso();
    const existingPlan = activePlanId
      ? storeRef.current.mealPlans.find((p) => p.id === activePlanId) ?? null
      : storeRef.current.mealPlans[storeRef.current.mealPlans.length - 1] ?? null;
    const plan = existingPlan ?? createPlan({ start: date, end: isoInNDays(6) });
    const updatedPlan = addEntry(plan, { date, recipeId, versionId });

    update((s) => ({
      ...s,
      mealPlans: existingPlan
        ? s.mealPlans.map((p) => p.id === plan.id ? updatedPlan : p)
        : [...s.mealPlans, updatedPlan],
    }));
    setActivePlanId(plan.id);
    try {
      void shippie.intent.broadcast('meal-planned', mealPlannedPayload(updatedPlan));
      const items = buildShoppingList(updatedPlan, storeRef.current.recipes, storeRef.current.recipeVersions, { pantry: toPantryLines(storeRef.current.pantry) });
      void shippie.intent.broadcast('shopping-list', planShoppingListRows(items, updatedPlan.id));
    } catch { /* ignore */ }
  }

  /** Remove entry at `index` from the active plan; broadcasts meal-planned. */
  function handleRemovePlanEntry(index: number) {
    if (!activePlanId) return;
    const plan = storeRef.current.mealPlans.find((p) => p.id === activePlanId);
    if (!plan) return;
    // Compute the updated plan ONCE — used for both the state write and the broadcast.
    const updatedPlan = removeEntry(plan, index);
    update((s) => ({
      ...s,
      mealPlans: s.mealPlans.map((p) => p.id === activePlanId ? updatedPlan : p),
    }));
    try {
      void shippie.intent.broadcast('meal-planned', mealPlannedPayload(updatedPlan));
    } catch { /* ignore */ }
  }

  /** Broadcast the active plan's aggregated shopping list as a shopping-list intent. */
  function broadcastPlanShoppingList() {
    const plan = activePlanId ? store.mealPlans.find((p) => p.id === activePlanId) : null;
    if (!plan) return;
    const items = buildShoppingList(plan, store.recipes, store.recipeVersions, { pantry: toPantryLines(store.pantry) });
    try {
      void shippie.intent.broadcast('shopping-list', planShoppingListRows(items, plan.id));
    } catch { /* ignore */ }
  }

  useEffect(() => {
    if (!backupReady) return;
    const needsRecipe = screen === 'recipe' || screen === 'remix' || screen === 'profile' || screen === 'glance';
    if (!needsRecipe) return;

    const routeRecipe = activeRecipeId
      ? store.recipes.find((recipe) => recipe.id === activeRecipeId) ?? null
      : null;
    const routeVersion = activeRecipeVersionId
      ? store.recipeVersions.find((version) => version.id === activeRecipeVersionId) ?? null
      : null;

    if (screen === 'glance' && routeVersion && activeRecipeId !== routeVersion.recipeId) {
      routeTo('glance', { recipeId: routeVersion.recipeId, versionId: routeVersion.id, replace: true });
      return;
    }

    if (!routeRecipe && !routeVersion) {
      routeTo('discover', { recipeId: null, versionId: null, replace: true });
      return;
    }

    if ((screen === 'remix' || screen === 'profile') && !routeVersion && routeRecipe) {
      const latest = store.recipeVersions
        .filter((version) => version.recipeId === routeRecipe.id)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest) routeTo(screen, { recipeId: routeRecipe.id, versionId: latest.id, replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backupReady, screen, activeRecipeId, activeRecipeVersionId, store.recipes, store.recipeVersions]);

  // ─── Render ───────────────────────────────────────────────
  if (!backupReady) {
    return (
      <div className="palate-app" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <span style={{ fontSize: 13, color: 'var(--secondary, #6b6560)' }}>Loading…</span>
      </div>
    );
  }

  const activeFormula = store.formulas.find((f) => f.id === store.activeFormulaId) ?? store.formulas[0];
  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1100;

  // Recipe lookups for recipe-screen sub-navigation
  const activeRecipe = activeRecipeId
    ? (store.recipes.find((r) => r.id === activeRecipeId) ?? null)
    : null;
  // Meal plan lookup — use activePlanId or default to the most recent plan
  const activePlan = activePlanId
    ? (store.mealPlans.find((p) => p.id === activePlanId) ?? store.mealPlans[store.mealPlans.length - 1] ?? null)
    : (store.mealPlans[store.mealPlans.length - 1] ?? null);
  const activeBaseVersion = activeRecipeVersionId
    ? (store.recipeVersions.find((v) => v.id === activeRecipeVersionId) ?? null)
    : null;
  // Cook mode: the recipe version currently being cooked in Glance
  const cookRecipeVersion = cookRecipeVersionId
    ? (store.recipeVersions.find((v) => v.id === cookRecipeVersionId) ?? null)
    : null;

  // Get dial computed state for rendering
  const dialDisplayState: DialState = {
    minutes: store.dial.minutes,
    status: store.dial.status,
    started_at: store.dial.started_at,
    duration_s: store.dial.duration_s,
  };

  if (isDesktop) {
    return <DesktopCounter
      store={store}
      now={now}
      dialState={dialDisplayState}
      screen={screen}
      shippie={shippie}
      onScreenChange={goScreen}
      onDialWind={handleDialWind}
      onDialStart={handleDialStart}
      onDialStop={handleDialStop}
      onDialReset={handleDialReset}
      onAddTimer={addTimer}
      onQuickTimer={addRunningTimer}
      onPickAdd={handleAddPick}
      onStartCook={startCook}
      onRepeatCook={repeatCook}
      onAdvanceCookStep={advanceActiveCookStep}
      onFinishCook={finishCook}
      onExtendTimer={extendTimer}
      onClearTimer={clearTimer}
      onStartTimer={startTimer}
      tonightsNote={store.tonightsNote}
      onTonightsNoteChange={handleTonightsNoteChange}
      onGlanceAdvance={handleGlanceAdvance}
      onGlanceComplete={handleGlanceComplete}
      onTotalChange={handleTotalChange}
      onFormulaChange={handleFormulaChange}
      onSaveFormula={saveFormula}
      onSaveAsNew={saveFormulaAsNew}
      scaleLoaves={scaleLoaves}
      onPickWorkflow={handlePickWorkflow}
      onSaveWorkflow={saveWorkflow}
      onDeleteWorkflow={deleteWorkflow}
      moreInitialView={moreInitialView}
      onSaveCook={saveCook}
      onDeleteCook={deleteCook}
      onAddBake={addBake}
      onNoteChange={(content) => {
        const note: KitchenNote = { id: newId(), content, created_at: Date.now() };
        update((s) => ({ ...s, notes: [...s.notes, note] }));
      }}
      activeRecipe={activeRecipe}
      activeBaseVersion={activeBaseVersion}
      activeRecipeVersionId={activeRecipeVersionId}
      cookRecipeVersion={cookRecipeVersion}
      onAddRecipe={(recipe, rootVersion) => { addRecipe(recipe, rootVersion); routeTo('recipe', { recipeId: recipe.id, versionId: rootVersion.id }); }}
      onAddRecipeVersion={(version) => { addRecipeVersion(version); routeTo('recipe', { recipeId: version.recipeId, versionId: version.id }); }}
      onOpenRecipe={(id) => routeTo('recipe', { recipeId: id, versionId: null })}
      onOpenRemix={(recipeId, versionId) => routeTo('remix', { recipeId, versionId })}
      onOpenPlannedRecipe={(recipeId, versionId) => {
        routeTo('recipe', { recipeId, versionId: versionId ?? null });
      }}
      onBroadcastShoppingList={broadcastShoppingList}
      shoppingChecked={store.shoppingChecked}
      onToggleShoppingItem={toggleShoppingItem}
      onAddRecipeToPlan={handleAddRecipeToPlan}
      onRestoreVersion={handleRestoreVersion}
      onCookRecipeVersion={(versionId) => {
        setCookRecipeVersionId(versionId);
        update((s) => ({ ...s, glance: { ...s.glance, stepIndex: 0 } }));
        const version = storeRef.current.recipeVersions.find((v) => v.id === versionId);
        routeTo('glance', { recipeId: version?.recipeId ?? activeRecipeId, versionId });
      }}
      onSetCookRecipeVersionId={setCookRecipeVersionId}
      onAddCookNote={addCookNote}
      onSaveTasteProfile={saveTasteProfile}
      onSaveStarterRecipe={handleStarterRecipe}
      activePlan={activePlan}
      onCreatePlan={handleCreatePlan}
      onAddPlanEntry={handleAddPlanEntry}
      onRemovePlanEntry={handleRemovePlanEntry}
      onBroadcastPlanShoppingList={broadcastPlanShoppingList}
      buildPublishPreview={buildPublishPreview}
      onPublish={handlePublish}
      loadPublished={(sort) => publishTransport.list(sort)}
      seededExamples={discoverSeeds}
      onImportPublished={handleImportPublished}
      onAddPantry={handleAddPantry}
      onRemovePantry={handleRemovePantry}
    />;
  }

  const isImmersiveScreen = screen === 'glance' || screen === 'capture' || screen === 'recipe' || screen === 'remix' || screen === 'profile';
  const hideHeader = isImmersiveScreen || screen === 'discover' || screen === 'shared';

  return (
    <div className={`palate-app${screen === 'discover' ? ' palate-app--discover' : ''}`}>
      {!hideHeader && (
        <header className="app-header">
          <div className="brand-mark-left">
            <img src={assetUrl('brand/palate-logo.png')} alt="" aria-hidden="true" className="brand-mark" />
            <span className="wordmark">palate.</span>
          </div>
          <span className="offline-status">
            <OfflineIcon />
            offline · all local
          </span>
        </header>
      )}

      <main className={`screen-content${hideHeader ? ' screen-content--edge' : ''}`}>
        {screen === 'rail' && (
          <Rail
            timers={store.timers}
            ferments={store.ferments}
            cooks={store.cooks}
            activeCookId={store.activeCookId}
            activeCookRunId={store.activeCookRunId}
            glanceStepIndex={store.glance.stepIndex}
            formulas={store.formulas}
            workflows={store.workflows}
            cookRuns={store.cookRuns}
            now={now}
            onAddTimer={addTimer}
            onQuickTimer={addRunningTimer}
            onPickAdd={handleAddPick}
            onStartCook={startCook}
            onRepeatCook={repeatCook}
            onAdvanceCookStep={advanceActiveCookStep}
            onFinishCook={finishCook}
            onExtendTimer={extendTimer}
            onClearTimer={clearTimer}
            onStartTimer={startTimer}
          />
        )}
        {screen === 'dial' && (
          <Dial
            dialState={dialDisplayState}
            now={now}
            size={330}
            onWind={handleDialWind}
            onStart={handleDialStart}
            onStop={handleDialStop}
            onReset={handleDialReset}
          />
        )}
        {screen === 'glance' && (
          <Glance
            stepIndex={store.glance.stepIndex}
            workflowId={store.glance.workflowId}
            workflows={store.workflows}
            shippie={shippie}
            onAdvance={handleGlanceAdvance}
            onComplete={handleGlanceComplete}
            onPickWorkflow={cookRecipeVersion ? undefined : handlePickWorkflow}
            onExit={() => {
              setCookRecipeVersionId(null);
              if (cookRecipeVersion) {
                routeTo('recipe', { recipeId: cookRecipeVersion.recipeId, versionId: cookRecipeVersion.id });
              } else {
                goScreen('rail');
              }
            }}
            recipeVersion={cookRecipeVersion ?? undefined}
            onAddTimer={addTimer}
          />
        )}
        {screen === 'scale' && activeFormula && (
          <Scale
            formulas={store.formulas}
            activeFormulaId={activeFormula.id}
            totalDoughG={activeFormula.total_dough_g}
            preferredLoaves={scaleLoaves}
            shippie={shippie}
            onTotalChange={handleTotalChange}
            onFormulaChange={handleFormulaChange}
            onSaveFormula={saveFormula}
            onSaveAsNew={saveFormulaAsNew}
          />
        )}
        {screen === 'more' && (
          <More
            bakes={store.bakes}
            ferments={store.ferments}
            formulas={store.formulas}
            notes={store.notes}
            workflows={store.workflows}
            cooks={store.cooks}
            cookRuns={store.cookRuns}
            activeCookId={store.activeCookId}
            tonightsNote={store.tonightsNote}
            initialView={moreInitialView}
            onAddBake={addBake}
            onNoteChange={(content) => {
              const note: KitchenNote = { id: newId(), content, created_at: Date.now() };
              update((s) => ({ ...s, notes: [...s.notes, note] }));
            }}
            onTonightsNoteChange={handleTonightsNoteChange}
            onSaveWorkflow={saveWorkflow}
            onDeleteWorkflow={deleteWorkflow}
            onSaveCook={saveCook}
            onDeleteCook={deleteCook}
          />
        )}
        {screen === 'shelf' && (
          <Shelf
            recipes={store.recipes}
            versions={store.recipeVersions}
            onCapture={() => goScreen('capture')}
            onOpenRecipe={(id) => routeTo('recipe', { recipeId: id, versionId: null })}
            onDiscover={() => goScreen('shared')}
            onPantry={() => goScreen('pantry')}
          />
        )}
        {screen === 'discover' && (
          <Discover
            recipes={store.recipes}
            versions={store.recipeVersions}
            onCapture={() => goScreen('capture')}
            onOpenRecipe={(recipeId, versionId) => routeTo('recipe', { recipeId, versionId })}
            onRemixRecipe={(recipeId, versionId) => routeTo('remix', { recipeId, versionId })}
            onCookRecipe={(recipeId, versionId) => {
              setCookRecipeVersionId(versionId);
              update((s) => ({ ...s, glance: { ...s.glance, stepIndex: 0 } }));
              routeTo('glance', { recipeId, versionId });
            }}
            onUseStarter={handleStarterRecipe}
          />
        )}
        {screen === 'shared' && (
          <SharedDiscover
            loadPublished={(sort) => publishTransport.list(sort)}
            seededExamples={discoverSeeds}
            onImport={handleImportPublished}
            onBack={() => goScreen('shelf')}
          />
        )}
        {screen === 'pantry' && (
          <Pantry
            pantry={store.pantry}
            onAdd={handleAddPantry}
            onRemove={handleRemovePantry}
            onBack={() => goScreen('shelf')}
          />
        )}
        {screen === 'capture' && (
          <Capture
            onSave={(recipe, rootVersion) => {
              addRecipe(recipe, rootVersion);
              routeTo('recipe', { recipeId: recipe.id, versionId: rootVersion.id });
            }}
            onCancel={() => goScreen('discover')}
          />
        )}
        {screen === 'recipe' && activeRecipe && (
          <RecipeView
            recipe={activeRecipe}
            versions={store.recipeVersions}
            initialVersionId={activeRecipeVersionId ?? undefined}
            onRemix={(recipeId, versionId) => {
              routeTo('remix', { recipeId, versionId });
            }}
            onBack={() => goScreen('shelf')}
            onBroadcastShoppingList={broadcastShoppingList}
            shoppingChecked={store.shoppingChecked}
            onToggleShoppingItem={toggleShoppingItem}
            onAddRecipeToPlan={handleAddRecipeToPlan}
            onRestoreVersion={handleRestoreVersion}
            onCook={(versionId) => {
              setCookRecipeVersionId(versionId);
              update((s) => ({ ...s, glance: { ...s.glance, stepIndex: 0 } }));
              routeTo('glance', { recipeId: activeRecipe.id, versionId });
            }}
            cookNotes={store.cookNotes}
            onAddCookNote={(body, versionId, rating) => {
              if (!activeRecipeId) return;
              addCookNote({ id: newId(), recipeId: activeRecipeId, versionId, body, rating, createdAt: Date.now() });
            }}
            buildPublishPreview={buildPublishPreview}
            onPublish={handlePublish}
          />
        )}
        {screen === 'remix' && activeRecipe && activeBaseVersion && (
          <Remix
            recipe={activeRecipe}
            baseVersion={activeBaseVersion}
            allVersions={store.recipeVersions}
            shippie={shippie}
            tasteProfile={store.tasteProfile}
            onOpenProfile={() => routeTo('profile')}
            onSave={(newVersion) => {
              addRecipeVersion(newVersion);
              routeTo('recipe', { recipeId: newVersion.recipeId, versionId: newVersion.id });
            }}
            onBack={() => goScreen('recipe')}
          />
        )}
        {screen === 'profile' && (
          <Profile
            profile={store.tasteProfile}
            onSave={saveTasteProfile}
            onBack={() => goScreen('remix')}
          />
        )}
        {screen === 'plan' && (
          <Plan
            plan={activePlan}
            recipes={store.recipes}
            versions={store.recipeVersions}
            onCreatePlan={handleCreatePlan}
            onAddEntry={handleAddPlanEntry}
            onRemoveEntry={handleRemovePlanEntry}
            onBroadcastShoppingList={broadcastPlanShoppingList}
            onOpenRecipe={(recipeId, versionId) => {
              routeTo('recipe', { recipeId, versionId: versionId ?? null });
            }}
          />
        )}
      </main>

      {!isImmersiveScreen && (
        <nav className="screen-switcher" role="tablist" aria-label="Palate sections">
          {NAV_SCREENS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={screen === s}
              aria-label={navLabel(s)}
              className={`switcher-btn${screen === s ? ' active' : ''}`}
              onClick={() => goScreen(s)}
            >
              {navLabel(s)}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

// ─── Desktop Counter layout ───────────────────────────────────

interface DesktopProps {
  store: PalateState;
  now: number;
  dialState: DialState;
  screen: Screen;
  shippie: ReturnType<typeof createShippieIframeSdk>;
  onScreenChange: (s: Screen) => void;
  onDialWind: (m: number) => void;
  onDialStart: () => void;
  onDialStop: () => void;
  onDialReset: () => void;
  onAddTimer: (l: string, d: number, c?: string) => void;
  onQuickTimer: (l: string, d: number, c?: string) => void;
  onExtendTimer: (id: string) => void;
  onClearTimer: (id: string) => void;
  onStartTimer: (id: string) => void;
  onPickAdd: (kind: AddKind) => void;
  onStartCook: (id: string) => void;
  onRepeatCook: (id: string) => void;
  onAdvanceCookStep: () => void;
  onFinishCook: (draft: { notes?: string; changes?: string }) => void;
  tonightsNote: string;
  onTonightsNoteChange: (s: string) => void;
  onGlanceAdvance: (nextIndex: number) => void;
  onGlanceComplete: () => void;
  onTotalChange: (g: number) => void;
  onFormulaChange: (id: string) => void;
  onSaveFormula: (f: Formula) => void;
  onSaveAsNew: (f: Formula) => void;
  scaleLoaves: number;
  onPickWorkflow: (id: string) => void;
  onSaveWorkflow: (w: GlanceWorkflow) => void;
  onDeleteWorkflow: (id: string) => void;
  moreInitialView: MoreView;
  onSaveCook: (cook: Cook) => void;
  onDeleteCook: (id: string) => void;
  onAddBake: (b: Bake) => void;
  onNoteChange: (content: string) => void;
  // Recipe studio props
  activeRecipe: Recipe | null;
  activeBaseVersion: RecipeVersion | null;
  activeRecipeVersionId: string | null;
  cookRecipeVersion: RecipeVersion | null;
  onAddRecipe: (recipe: Recipe, rootVersion: RecipeVersion) => void;
  onAddRecipeVersion: (version: RecipeVersion) => void;
  onOpenRecipe: (id: string) => void;
  onOpenRemix: (recipeId: string, versionId: string) => void;
  onOpenPlannedRecipe: (recipeId: string, versionId?: string) => void;
  onBroadcastShoppingList: (version: RecipeVersion) => void;
  shoppingChecked: Record<string, boolean>;
  onToggleShoppingItem: (key: string, checked: boolean) => void;
  onAddRecipeToPlan: (recipeId: string, versionId: string) => void;
  onRestoreVersion: (newVersion: RecipeVersion) => void;
  onCookRecipeVersion: (versionId: string) => void;
  onSetCookRecipeVersionId: (id: string | null) => void;
  onAddCookNote: (note: CookNote) => void;
  onSaveTasteProfile: (profile: PalateState['tasteProfile']) => void;
  onSaveStarterRecipe: (template: StarterRecipeTemplate, action: 'save' | 'remix' | 'cook') => void;
  // Meal planner props
  activePlan: MealPlan | null;
  onCreatePlan: (plan: MealPlan) => void;
  onAddPlanEntry: (entry: MealPlan['entries'][number]) => void;
  onRemovePlanEntry: (index: number) => void;
  onBroadcastPlanShoppingList: () => void;
  // Publish / Discover props
  buildPublishPreview: (versionId: string, includeNoteIds: string[]) => PublishedRecipe;
  onPublish: (published: PublishedRecipe) => Promise<{ ok: boolean; location: 'local' | 'server' }>;
  loadPublished: (sort: import('./lib/publish.ts').LeaderboardSort) => Promise<PublishedRecipe[]>;
  seededExamples: PublishedRecipe[];
  onImportPublished: (published: PublishedRecipe) => void;
  onAddPantry: (name: string, qty?: number, unit?: Unit) => void;
  onRemovePantry: (id: string) => void;
}

function DesktopCounter({ store, now, dialState, screen, shippie, onScreenChange, onDialWind, onDialStart, onDialStop, onDialReset, onAddTimer, onQuickTimer, onPickAdd, onStartCook, onRepeatCook, onAdvanceCookStep, onFinishCook, onExtendTimer, onClearTimer, onStartTimer, tonightsNote, onTonightsNoteChange, onGlanceAdvance, onGlanceComplete, onTotalChange, onFormulaChange, onSaveFormula, onSaveAsNew, scaleLoaves, onPickWorkflow, onSaveWorkflow, onDeleteWorkflow, moreInitialView, onSaveCook, onDeleteCook, onAddBake, onNoteChange, activeRecipe, activeBaseVersion, activeRecipeVersionId, cookRecipeVersion, onAddRecipe, onAddRecipeVersion, onOpenRecipe, onOpenRemix, onOpenPlannedRecipe, onBroadcastShoppingList, shoppingChecked, onToggleShoppingItem, onAddRecipeToPlan, onRestoreVersion, onCookRecipeVersion, onSetCookRecipeVersionId, onAddCookNote, onSaveTasteProfile, onSaveStarterRecipe, activePlan, onCreatePlan, onAddPlanEntry, onRemovePlanEntry, onBroadcastPlanShoppingList, buildPublishPreview, onPublish, loadPublished, seededExamples, onImportPublished, onAddPantry, onRemovePantry }: DesktopProps) {
  const desktopActiveFormula = store.formulas.find((f) => f.id === store.activeFormulaId) ?? store.formulas[0];
  const desktopFocus = screen === 'dial' ? 'dial' : null;
  return (
    <div className="palate-desktop">
      <header className="desktop-header">
        <div className="desktop-header-left">
          <img src={assetUrl('brand/palate-logo.png')} alt="" aria-hidden="true" className="desktop-logo" />
          <span className="desktop-wordmark">palate.</span>
        </div>
        <span className="offline-status desktop-offline">
          <OfflineIcon />
          offline · all local
        </span>
      </header>

      {/* Top-level switcher for glance/scale on desktop */}
      <nav className="screen-switcher desktop-switcher" role="tablist" aria-label="Palate sections">
        {NAV_SCREENS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={screen === s}
            aria-label={navLabel(s)}
            className={`switcher-btn${screen === s ? ' active' : ''}`}
            onClick={() => onScreenChange(s)}
          >
            {navLabel(s)}
          </button>
        ))}
      </nav>

      {/* Full-bleed screens on desktop */}
      {(screen === 'discover' || screen === 'shared' || screen === 'pantry' || screen === 'glance' || screen === 'scale' || screen === 'more' ||
        screen === 'shelf' || screen === 'capture' || screen === 'recipe' || screen === 'remix' || screen === 'profile' || screen === 'plan') ? (
        <div className="desktop-fullbleed">
          {screen === 'discover' && (
            <Discover
              recipes={store.recipes}
              versions={store.recipeVersions}
              onCapture={() => onScreenChange('capture')}
              onOpenRecipe={onOpenPlannedRecipe}
              onRemixRecipe={onOpenRemix}
              onCookRecipe={(recipeId, versionId) => {
                onOpenPlannedRecipe(recipeId, versionId);
                onCookRecipeVersion(versionId);
              }}
              onUseStarter={onSaveStarterRecipe}
            />
          )}
          {screen === 'glance' && (
            <Glance stepIndex={store.glance.stepIndex} workflowId={store.glance.workflowId} workflows={store.workflows} shippie={shippie}
              onAdvance={onGlanceAdvance} onComplete={onGlanceComplete}
              onPickWorkflow={cookRecipeVersion ? undefined : onPickWorkflow}
              onExit={() => {
                onSetCookRecipeVersionId(null);
                if (cookRecipeVersion) onOpenPlannedRecipe(cookRecipeVersion.recipeId, cookRecipeVersion.id);
                else onScreenChange('rail');
              }}
              recipeVersion={cookRecipeVersion ?? undefined}
              onAddTimer={onAddTimer}
            />
          )}
          {screen === 'scale' && desktopActiveFormula && (
            <Scale formulas={store.formulas} activeFormulaId={desktopActiveFormula.id}
              totalDoughG={desktopActiveFormula.total_dough_g} preferredLoaves={scaleLoaves} shippie={shippie}
              onTotalChange={onTotalChange} onFormulaChange={onFormulaChange} onSaveFormula={onSaveFormula} onSaveAsNew={onSaveAsNew} />
          )}
          {screen === 'more' && (
            <More bakes={store.bakes} ferments={store.ferments} formulas={store.formulas} notes={store.notes}
              workflows={store.workflows}
              cooks={store.cooks}
              cookRuns={store.cookRuns}
              activeCookId={store.activeCookId}
              tonightsNote={tonightsNote}
              initialView={moreInitialView}
              onAddBake={onAddBake} onNoteChange={onNoteChange} onTonightsNoteChange={onTonightsNoteChange}
              onSaveWorkflow={onSaveWorkflow} onDeleteWorkflow={onDeleteWorkflow}
              onSaveCook={onSaveCook} onDeleteCook={onDeleteCook} />
          )}
          {screen === 'shelf' && (
            <Shelf
              recipes={store.recipes}
              versions={store.recipeVersions}
              onCapture={() => onScreenChange('capture')}
              onOpenRecipe={(id) => onOpenRecipe(id)}
              onDiscover={() => onScreenChange('shared')}
              onPantry={() => onScreenChange('pantry')}
            />
          )}
          {screen === 'shared' && (
            <SharedDiscover
              loadPublished={loadPublished}
              seededExamples={seededExamples}
              onImport={onImportPublished}
              onBack={() => onScreenChange('shelf')}
            />
          )}
          {screen === 'pantry' && (
            <Pantry
              pantry={store.pantry}
              onAdd={onAddPantry}
              onRemove={onRemovePantry}
              onBack={() => onScreenChange('shelf')}
            />
          )}
          {screen === 'capture' && (
            <Capture
              onSave={(recipe, rootVersion) => { onAddRecipe(recipe, rootVersion); }}
              onCancel={() => onScreenChange('discover')}
            />
          )}
          {screen === 'recipe' && activeRecipe && (
            <RecipeView
              recipe={activeRecipe}
              versions={store.recipeVersions}
              initialVersionId={activeRecipeVersionId ?? undefined}
              onRemix={(recipeId, versionId) => { onOpenRemix(recipeId, versionId); }}
              onBack={() => onScreenChange('shelf')}
              onBroadcastShoppingList={onBroadcastShoppingList}
              shoppingChecked={shoppingChecked}
              onToggleShoppingItem={onToggleShoppingItem}
              onAddRecipeToPlan={onAddRecipeToPlan}
              onRestoreVersion={(newVersion) => { onRestoreVersion(newVersion); }}
              onCook={(versionId) => { onCookRecipeVersion(versionId); }}
              cookNotes={store.cookNotes}
              onAddCookNote={(body, versionId, rating) => {
                if (!activeRecipe) return;
                onAddCookNote({ id: newId(), recipeId: activeRecipe.id, versionId, body, rating, createdAt: Date.now() });
              }}
              buildPublishPreview={buildPublishPreview}
              onPublish={onPublish}
            />
          )}
          {screen === 'remix' && activeRecipe && activeBaseVersion && (
            <Remix
              recipe={activeRecipe}
              baseVersion={activeBaseVersion}
              allVersions={store.recipeVersions}
              shippie={shippie}
              tasteProfile={store.tasteProfile}
              onOpenProfile={() => onScreenChange('profile')}
              onSave={(newVersion) => { onAddRecipeVersion(newVersion); }}
              onBack={() => onScreenChange('recipe')}
            />
          )}
          {screen === 'profile' && (
            <Profile
              profile={store.tasteProfile}
              onSave={onSaveTasteProfile}
              onBack={() => onScreenChange('remix')}
            />
          )}
          {screen === 'plan' && (
            <Plan
              plan={activePlan}
              recipes={store.recipes}
              versions={store.recipeVersions}
              onCreatePlan={onCreatePlan}
              onAddEntry={onAddPlanEntry}
              onRemoveEntry={onRemovePlanEntry}
              onBroadcastShoppingList={onBroadcastPlanShoppingList}
              onOpenRecipe={onOpenPlannedRecipe}
            />
          )}
        </div>
      ) : (
        <div className={`desktop-counter-grid${desktopFocus ? ' has-focus' : ''}`}>
          {/* Column 1: Rail */}
          <div className="desktop-col">
            <div className="desktop-col-label">the rail</div>
            <Rail timers={store.timers} ferments={store.ferments} now={now}
              cooks={store.cooks} activeCookId={store.activeCookId} activeCookRunId={store.activeCookRunId} glanceStepIndex={store.glance.stepIndex}
              formulas={store.formulas} workflows={store.workflows} cookRuns={store.cookRuns}
              onAddTimer={onAddTimer} onQuickTimer={onQuickTimer} onPickAdd={onPickAdd} onStartCook={onStartCook} onRepeatCook={onRepeatCook}
              onAdvanceCookStep={onAdvanceCookStep} onFinishCook={onFinishCook} onExtendTimer={onExtendTimer}
              onClearTimer={onClearTimer} onStartTimer={onStartTimer} />
          </div>

          {/* Column 2: Dial + Tonight's Note */}
          <div className={`desktop-col${desktopFocus === 'dial' ? ' desktop-col-active' : ''}`}>
            <div className="desktop-col-label">the dial</div>
            <Dial dialState={dialState} now={now} size={240}
              compact
              onWind={onDialWind} onStart={onDialStart} onStop={onDialStop} onReset={onDialReset} />
            <div style={{ fontSize: '10.5px', color: 'var(--tertiary)', textAlign: 'center' }}>
              mirrors the phone dial — wind either one
            </div>
            <div className="desktop-col-label" style={{ marginTop: 20 }}>tonight's note</div>
            <div className="tonights-note-card">
              <textarea
                className="note-textarea"
                placeholder="Salt the duck legs tonight for tomorrow. Wind the dial when the milk goes on."
                value={tonightsNote}
                onChange={(e) => onTonightsNoteChange(e.target.value)}
                onBlur={(e) => onTonightsNoteChange(e.target.value)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
