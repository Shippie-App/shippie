// lot. — app root. Local-first state, three-screen navigation with the
// design's enter/rise transitions, and Shippie intent broadcasts on brew.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createShippieIframeSdk } from '@shippie/iframe-sdk';
import { createLocalNavigation } from '@shippie/sdk/wrapper';

import { C } from './tokens.ts';
import { CUP_AXIS_LABELS, CUP_AXES, type Bag, type BrewActuals, type BrewLog, type BrewMethod, type Recipe } from './types.ts';
import {
  activeRecipeForBag,
  bagsByProcess,
  bagsByStatus,
  brewsForBag,
  distinctOrigins,
  isoNow,
  load,
  newId,
  sampleStore,
  save,
  scoresForBag,
  type Store,
} from './db.ts';
import { derivePalate } from './lib/profile.ts';
import { setActiveRecipe } from './lib/recipe.ts';
import { drain, publish } from './lib/sync.ts';
import { shareItem, unshareItem, type ExploreFilters } from './lib/share.ts';
import { originBySlug, processBySlug, roasterBySlug, varietyBySlug, type WorldNodeType } from './data/world.ts';

import { NavBar, type Tab } from './components/NavBar.tsx';
import type { NodeTypeLabel } from './components/icons.tsx';
import { BrewScreen } from './screens/Brew.tsx';
import { CellarScreen } from './screens/Cellar.tsx';
import { WorldScreen, type CellarLink } from './screens/World.tsx';
import { OriginNode } from './screens/OriginNode.tsx';
import { VarietyNode, ProcessNode, RoasterNode } from './screens/WorldNode.tsx';
import { NodeList } from './screens/NodeList.tsx';
import { BagDetail } from './screens/BagDetail.tsx';
import { ExploreScreen } from './screens/Explore.tsx';
import { CoffeeSplash } from './components/CoffeeSplash.tsx';
import { SwitchBagSheet } from './components/SwitchBagSheet.tsx';
import { AddBagSheet } from './components/AddBagSheet.tsx';
import { CupScoreSheet, draftToScore, type CupScoreDraft } from './components/CupScoreSheet.tsx';
import { RecipeEditorSheet } from './components/RecipeEditorSheet.tsx';

const shippie = createShippieIframeSdk({ appId: 'app_coffee' });

const PALATE_LABELS = CUP_AXES.map((a) => CUP_AXIS_LABELS[a]);

const MG_PER_GRAM: Record<BrewMethod, number> = {
  v60: 4.5, aeropress: 5.0, chemex: 4.0, espresso: 8.0, moka: 6.0, frenchpress: 4.5, coldbrew: 5.5,
};

type Detail =
  | { kind: 'origin'; slug: string }
  | { kind: 'variety'; slug: string }
  | { kind: 'process'; slug: string }
  | { kind: 'roaster'; slug: string }
  | { kind: 'nodeList'; label: NodeTypeLabel }
  | { kind: 'bag'; id: string };

interface Screen {
  tab: Tab;
  detail: Detail | null;
}

type SheetKind = null | 'switch' | 'add' | { cup: { bagId: string; brewLogId?: string } } | { recipe: { bagId: string; recipeId?: string } };

function detailEq(a: Detail | null, b: Detail | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'nodeList' && b.kind === 'nodeList') return a.label === b.label;
  if ('slug' in a && 'slug' in b) return a.slug === b.slug;
  if (a.kind === 'bag' && b.kind === 'bag') return a.id === b.id;
  return false;
}

export function App() {
  const [store, setStore] = useState<Store>(() => load());
  const [tab, setTab] = useState<Tab>('brew');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [screenKey, setScreenKey] = useState(0);
  const [rise, setRise] = useState(false);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [activeBagId, setActiveBagId] = useState<string | null>(null);
  const [exploreInitFilters, setExploreInitFilters] = useState<ExploreFilters>({});

  const nav = useMemo(
    () =>
      createLocalNavigation<Screen>(
        { tab: 'brew', detail: null },
        (next) => {
          setTab(next.tab);
          setDetail(next.detail);
          setRise(next.detail != null);
          setScreenKey((k) => k + 1);
        },
        { isEqual: (a, b) => a.tab === b.tab && detailEq(a.detail, b.detail) },
      ),
    [],
  );
  useEffect(() => () => nav.destroy(), [nav]);

  // Debounced persistence.
  useEffect(() => {
    const id = window.setTimeout(() => save(store), 300);
    return () => window.clearTimeout(id);
  }, [store]);

  // Drain the sync queue on open (silent if offline / no endpoint).
  useEffect(() => {
    let cancelled = false;
    void drain(store.syncQueue).then((q) => {
      if (!cancelled) setStore((s) => ({ ...s, syncQueue: q }));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── navigation helpers ─────────────────────────────────────
  const goTab = (t: Tab) => {
    setTab(t);
    setDetail(null);
    setRise(false);
    setScreenKey((k) => k + 1);
    void nav.navigate({ tab: t, detail: null }, { kind: 'crossfade' });
  };
  const open = (d: Detail) => {
    setDetail(d);
    setRise(true);
    setScreenKey((k) => k + 1);
    void nav.navigate({ tab, detail: d }, { kind: 'rise' });
  };
  const back = () => {
    setDetail(null);
    setRise(false);
    setScreenKey((k) => k + 1);
    void nav.backOrReplace({ tab, detail: null }, { kind: 'crossfade' });
  };
  const openHit = (type: WorldNodeType, slug: string) => {
    const kind = type.toLowerCase() as 'origin' | 'variety' | 'process' | 'roaster';
    open({ kind, slug });
  };

  // ─── mutations ──────────────────────────────────────────────
  const activeBags = bagsByStatus(store, 'active');
  const activeBag = activeBags.find((b) => b.id === activeBagId) ?? activeBags[0] ?? null;
  const activeRecipe = activeBag ? activeRecipeForBag(store, activeBag.id) : undefined;

  function logBrew(seconds: number, actuals?: BrewActuals): string | undefined {
    if (!activeBag) return undefined;
    const brew: BrewLog = {
      id: newId('brew'),
      bagId: activeBag.id,
      recipeId: activeRecipe?.id,
      actualDose: actuals?.dose ?? activeRecipe?.dose,
      actualYield: actuals?.yield ?? activeRecipe?.yield,
      actualGrindSetting: actuals?.grindSetting ?? activeRecipe?.grindSetting,
      actualWaterTemp: actuals?.waterTemp ?? activeRecipe?.waterTemp,
      actualTime: seconds,
      stepTimings: (activeRecipe?.steps ?? []).map((s) => ({ label: s.label, targetTime: s.targetTime, actualTime: s.targetTime })),
      notes: actuals?.notes,
      published: false,
      createdAt: isoNow(),
    };
    const grams = actuals?.dose ?? activeRecipe?.dose ?? 18;
    setStore((s) => ({
      ...s,
      brewLogs: [brew, ...s.brewLogs].slice(0, 300),
      bags: s.bags.map((b) => (b.id === activeBag.id ? { ...b, gramsRemaining: Math.max(0, b.gramsRemaining - grams), updatedAt: isoNow() } : b)),
    }));
    const method = activeRecipe?.method ?? 'espresso';
    shippie.intent.broadcast('coffee-brewed', [
      { bag_name: activeBag.name, method, brew_seconds: seconds, brewed_at: brew.createdAt },
    ]);
    shippie.intent.broadcast('caffeine-logged', [
      { kind: 'coffee', method, mg: Math.round(grams * MG_PER_GRAM[method]), bean_name: activeBag.name, logged_at: brew.createdAt },
    ]);
    shippie.feel.texture('milestone');
    return brew.id;
  }

  function createRecipe() {
    if (!activeBag) return;
    setSheet({ recipe: { bagId: activeBag.id } });
  }

  function openRecipeEditor(bagId: string, recipeId?: string) {
    setSheet({ recipe: { bagId, recipeId } });
  }

  function saveRecipe(recipe: Recipe) {
    setStore((s) => {
      const exists = s.recipes.some((r) => r.id === recipe.id);
      const recipes = exists
        ? s.recipes.map((r) => r.id === recipe.id ? recipe : r)
        : [recipe, ...s.recipes];
      return {
        ...s,
        recipes: recipe.isActive ? setActiveRecipe(recipes, recipe.id) : recipes,
      };
    });
    // Opt-in share toggle: handle both on and off (recipe is re-editable, offline-graceful)
    if (recipe.sharedToExplore) {
      void shareItem('recipe', recipe);
    } else {
      void unshareItem('recipe', recipe.id);
    }
    setSheet(null);
  }

  function setActiveRecipeById(id: string) {
    setStore((s) => ({ ...s, recipes: setActiveRecipe(s.recipes, id) }));
  }

  function saveRecipeTweak(actuals: BrewActuals) {
    if (!activeRecipe) return;
    setStore((s) => ({
      ...s,
      recipes: s.recipes.map((recipe) => recipe.id === activeRecipe.id ? {
        ...recipe,
        dose: actuals.dose ?? recipe.dose,
        yield: actuals.yield ?? recipe.yield,
        grindSetting: actuals.grindSetting ?? recipe.grindSetting,
        waterTemp: actuals.waterTemp ?? recipe.waterTemp,
        isDialled: true,
        updatedAt: isoNow(),
      } : recipe),
    }));
  }

  function saveCup(draft: CupScoreDraft, bagId: string, brewLogId?: string) {
    const score = draftToScore(draft, bagId, { id: newId('cup'), createdAt: isoNow() }, brewLogId);
    setStore((s) => ({ ...s, cupScores: [score, ...s.cupScores] }));
    shippie.feel.texture('confirm');
    if (draft.publish) {
      void publish(store.syncQueue, 'cupScore', {
        bagId,
        scores: draft.axes,
        tasteNotes: draft.tasteNotes,
        at: score.createdAt,
      }).then((q) => setStore((s) => ({ ...s, syncQueue: q })));
    }
    // Opt-in: share to Explore (offline-graceful, never blocks save)
    if (draft.shareToExplore) {
      void shareItem('score', { ...score, sharedToExplore: true });
    }
    setSheet(null);
  }

  function addBag(bag: Bag) {
    setStore((s) => ({ ...s, bags: [bag, ...s.bags] }));
    if (bag.status === 'active') setActiveBagId(bag.id);
    setSheet(null);
  }

  function loadSamples() {
    if (store.bags.length > 0 || store.brewLogs.length > 0 || store.cupScores.length > 0) return;
    const samples = sampleStore();
    setStore(samples);
    setActiveBagId(samples.bags.find((b) => b.status === 'active')?.id ?? null);
  }

  function wishlistOrigin(slug: string) {
    const origin = originBySlug(slug);
    if (!origin) return;
    setStore((s) => {
      if (s.bags.some((bag) => bag.status === 'wishlist' && bag.worldNodeSlug === slug)) return s;
      const now = isoNow();
      const bag: Bag = {
        id: newId('bag'),
        name: `${origin.name} exploration`,
        roasterName: 'Wishlist',
        originCountry: origin.country,
        originRegion: origin.name,
        roastLevel: 'medium',
        gramsRemaining: 0,
        gramsOriginal: 250,
        status: 'wishlist',
        worldNodeSlug: slug,
        createdAt: now,
        updatedAt: now,
      };
      return { ...s, bags: [bag, ...s.bags] };
    });
  }

  function toggleFinished(bagId: string) {
    setStore((s) => ({
      ...s,
      bags: s.bags.map((b) =>
        b.id === bagId ? { ...b, status: b.status === 'finished' ? 'active' : 'finished', updatedAt: isoNow() } : b,
      ),
    }));
  }

  // ─── share mutations (opt-in, offline-graceful) ─────────────
  function toggleBagShare(bagId: string, shared: boolean) {
    setStore((s) => ({
      ...s,
      bags: s.bags.map((b) =>
        b.id === bagId ? { ...b, sharedToExplore: shared, updatedAt: isoNow() } : b,
      ),
    }));
    const bag = store.bags.find((b) => b.id === bagId);
    if (!bag) return;
    if (shared) {
      void shareItem('bag', { ...bag, sharedToExplore: true });
    } else {
      void unshareItem('bag', bagId);
    }
  }

  // ─── derived ────────────────────────────────────────────────
  const palate = useMemo(() => derivePalate(store.cupScores), [store.cupScores]);
  const cellarLinks: CellarLink[] = useMemo(
    () =>
      store.bags
        .filter((b) => b.status !== 'finished' && b.worldNodeSlug && originBySlug(b.worldNodeSlug))
        .slice(0, 4)
        .map((b) => {
          const o = originBySlug(b.worldNodeSlug as string);
          return { bag: b.name, node: o?.name ?? '', type: 'Origin' as WorldNodeType, slug: b.worldNodeSlug as string };
        }),
    [store.bags],
  );
  const featured = originBySlug('yirgacheffe') ?? originBySlug(store.bags[0]?.worldNodeSlug ?? '');

  // ─── render ─────────────────────────────────────────────────
  let content: ReactNode = null;
  if (detail) {
    content = renderDetail(detail);
  } else if (tab === 'explore') {
    content = (
      <ExploreScreen
        initialFilters={exploreInitFilters}
      />
    );
  } else if (tab === 'brew') {
    content = activeBag ? (
      <BrewScreen
        bag={activeBag}
        recipe={activeRecipe}
        recipes={store.recipes.filter((r) => r.bagId === activeBag.id)}
        lastScore={[...scoresForBag(store, activeBag.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]}
        onLogBrew={logBrew}
        onLogCup={() => setSheet({ cup: { bagId: activeBag.id } })}
        onSaveCupScore={(draft, brewLogId) => saveCup(draft, activeBag.id, brewLogId)}
        onSwitchBag={() => setSheet('switch')}
        onCreateRecipe={createRecipe}
        onEditRecipe={(recipeId) => openRecipeEditor(activeBag.id, recipeId)}
        onSetActiveRecipe={setActiveRecipeById}
        onSaveRecipeTweak={saveRecipeTweak}
      />
    ) : (
      <EmptyBrew onAdd={() => setSheet('add')} onLoadSamples={loadSamples} />
    );
  } else if (tab === 'cellar') {
    content = (
      <CellarScreen
        bags={store.bags}
        activeBagId={activeBag?.id ?? null}
        palate={palate}
        brewCount={store.brewLogs.length}
        originCount={distinctOrigins(store)}
        onAddBag={() => setSheet('add')}
        onOpenBag={(id) => open({ kind: 'bag', id })}
      />
    );
  } else if (featured) {
    content = (
      <WorldScreen
        featured={featured}
        cellarLinks={cellarLinks}
        palateHint={palate.sampleCount > 0 ? palate.tendency : undefined}
        onOpenOrigin={(slug) => open({ kind: 'origin', slug })}
        onWishlistOrigin={wishlistOrigin}
        onOpenNodeList={(label) => open({ kind: 'nodeList', label })}
        onOpenHit={openHit}
      />
    );
  }

  function renderDetail(d: Detail): ReactNode {
    switch (d.kind) {
      case 'origin': {
        const o = originBySlug(d.slug);
        return o ? (
          <OriginNode origin={o} palateLabels={PALATE_LABELS} onBack={back} onOpenVariety={(slug) => open({ kind: 'variety', slug })} onOpenRoaster={(slug) => open({ kind: 'roaster', slug })} />
        ) : null;
      }
      case 'variety': {
        const v = varietyBySlug(d.slug);
        return v ? <VarietyNode variety={v} onBack={back} onOpenOrigin={(slug) => open({ kind: 'origin', slug })} /> : null;
      }
      case 'process': {
        const p = processBySlug(d.slug);
        const localBags = bagsByProcess(store, d.slug);
        return p ? (
          <ProcessNode
            process={p}
            onBack={back}
            localBags={localBags}
            onFindBeans={() => {
              // Navigate to Explore with this process pre-filtered.
              // goTab already clears detail; calling back() first was a redundant nav event.
              setExploreInitFilters({ process: p.name });
              goTab('explore');
            }}
          />
        ) : null;
      }
      case 'roaster': {
        const r = roasterBySlug(d.slug);
        return r ? <RoasterNode roaster={r} onBack={back} /> : null;
      }
      case 'nodeList':
        return <NodeList label={d.label} onBack={back} onOpen={openHit} />;
      case 'bag': {
        const bag = store.bags.find((b) => b.id === d.id);
        if (!bag) return null;
        return (
          <BagDetail
            bag={bag}
            recipes={store.recipes.filter((r) => r.bagId === bag.id)}
            brews={brewsForBag(store, bag.id)}
            scores={scoresForBag(store, bag.id)}
            onBack={back}
            onBrewThis={() => {
              setActiveBagId(bag.id);
              goTab('brew');
            }}
            onLogCup={() => setSheet({ cup: { bagId: bag.id } })}
            onAddRecipe={() => openRecipeEditor(bag.id)}
            onEditRecipe={(recipeId) => openRecipeEditor(bag.id, recipeId)}
            onSetActiveRecipe={setActiveRecipeById}
            onOpenOrigin={(slug) => open({ kind: 'origin', slug })}
            onToggleFinished={() => toggleFinished(bag.id)}
            onShareToggle={(shared) => toggleBagShare(bag.id, shared)}
          />
        );
      }
    }
  }

  const cupSheet = typeof sheet === 'object' && sheet !== null && 'cup' in sheet ? sheet.cup : null;
  const cupBag = cupSheet ? store.bags.find((b) => b.id === cupSheet.bagId) : null;
  const recipeSheet = typeof sheet === 'object' && sheet !== null && 'recipe' in sheet ? sheet.recipe : null;
  const editingRecipe = recipeSheet?.recipeId ? store.recipes.find((r) => r.id === recipeSheet.recipeId) : undefined;

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: C.cream }}>
      {/* Fixed decorative layer (z-index 0, pointer-events none); the scroll
          column and nav sit above it on z-index 1. Screens paint C.cream
          backgrounds of their own, so the texture shows through the body
          background at the edges and behind transparent regions. */}
      <CoffeeSplash />
      <div style={{ flex: 1, overflowY: 'auto', paddingTop: 'env(safe-area-inset-top, 0px)', position: 'relative', zIndex: 1 }}>
        <div key={screenKey} className={`coffee-page ${rise ? 'slide-up' : 'screen-enter'}`}>
          {content}
        </div>
      </div>
      {!detail && <NavBar active={tab} onNav={goTab} />}

      {sheet === 'switch' && activeBag && (
        <SwitchBagSheet bags={activeBags} activeBagId={activeBag.id} onSelect={setActiveBagId} onClose={() => setSheet(null)} />
      )}
      {sheet === 'add' && <AddBagSheet onClose={() => setSheet(null)} onAdd={addBag} />}
      {cupSheet && cupBag && (
        <CupScoreSheet bag={cupBag} brewLogId={cupSheet.brewLogId} onClose={() => setSheet(null)} onSave={(draft) => saveCup(draft, cupSheet.bagId, cupSheet.brewLogId)} />
      )}
      {recipeSheet && (
        <RecipeEditorSheet
          bagId={recipeSheet.bagId}
          recipe={editingRecipe}
          grinders={store.grinders}
          onClose={() => setSheet(null)}
          onSave={saveRecipe}
        />
      )}
    </div>
  );
}

function EmptyBrew({ onAdd, onLoadSamples }: { onAdd: () => void; onLoadSamples: () => void }) {
  return (
    <div style={{ padding: '60px 24px', textAlign: 'center', minHeight: '100%' }}>
      <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 26, fontStyle: 'italic', color: C.espressoMid, marginBottom: 10 }}>Nothing brewing</div>
      <p style={{ fontFamily: "'DM Sans', sans-serif", fontSize: 13, color: C.espressoLight, marginBottom: 20, lineHeight: 1.6 }}>
        Add a bag to your shelf and lot. will keep its freshness, recipe, and palate.
      </p>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" onClick={onAdd} style={{ fontFamily: "'Playfair Display', serif", fontStyle: 'italic', fontSize: 15, color: C.terracotta, background: 'rgba(196,99,58,0.06)', border: '1px solid rgba(196,99,58,0.5)', borderRadius: 8, padding: '10px 22px', cursor: 'pointer' }}>
          Add a bag
        </button>
        <button type="button" onClick={onLoadSamples} style={{ fontFamily: "'DM Sans', sans-serif", fontSize: 13, color: C.espressoMid, background: 'rgba(255,255,255,0.42)', border: `1px solid ${C.tan}`, borderRadius: 8, padding: '10px 18px', cursor: 'pointer' }}>
          Load samples
        </button>
      </div>
    </div>
  );
}
