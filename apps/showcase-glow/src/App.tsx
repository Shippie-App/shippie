/**
 * Glow — top-level shell.
 *
 * First run shows onboarding; after that, the four-tab app (Home / Routine /
 * Scan / Progress). Everything is local-first: the store loads from the local
 * DB (or an in-memory fallback when standalone) and never blocks on network or
 * AI. The Shippie SDK is used only for cross-app intents + opt-in AI.
 */
import { useMemo, useState } from 'react';
import { createShippieIframeSdk } from '@shippie/iframe-sdk';
import { useStore } from './store.ts';
import { BottomNav, type Tab } from './components/BottomNav.tsx';
import { Onboarding } from './components/Onboarding.tsx';
import { HomeScreen } from './components/HomeScreen.tsx';
import { RoutineScreen } from './components/RoutineScreen.tsx';
import { ScanScreen } from './components/ScanScreen.tsx';
import { ProgressScreen } from './components/ProgressScreen.tsx';
import { CheckinSheet } from './components/CheckinSheet.tsx';
import { ShelfSheet } from './components/ShelfSheet.tsx';
import { ProductSheet } from './components/ProductSheet.tsx';
import { LibrarySheet, type LibraryView } from './components/LibrarySheet.tsx';
import { ProfileSheet } from './components/ProfileSheet.tsx';
import { avoidKeySet, toggleAvoid } from './lib/avoid.ts';
import type { AvoidItem, Product } from './db/schema.ts';
import type { ProductInput } from './db/queries.ts';

const shippie = createShippieIframeSdk({ appId: 'app_glow' });

type ProductEditor =
  | { mode: 'new'; prefill?: { name?: string; brand?: string; ingredients: string } }
  | { mode: 'edit'; product: Product }
  | null;

export function App() {
  const store = useStore(shippie);
  const [tab, setTab] = useState<Tab>('home');
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [productEditor, setProductEditor] = useState<ProductEditor>(null);
  const [library, setLibrary] = useState<LibraryView | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [toast, setToastMsg] = useState<string | null>(null);

  const openIngredient = (key: string) => setLibrary({ mode: 'ingredient', key });

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 2400);
  };

  const aiSdk = useMemo(() => ({ ai: shippie.ai }), []);

  if (!store.ready) {
    return (
      <div className="app">
        <div className="screen" style={{ alignItems: 'center', justifyContent: 'center' }}>
          <span className="wordmark" style={{ fontSize: 26 }}>
            glow
          </span>
        </div>
      </div>
    );
  }

  if (!store.prefs.onboardingComplete) {
    return (
      <div className="app">
        <Onboarding onComplete={(profile, goals, aiConsent) => void store.completeOnboarding(profile, goals, aiConsent)} />
      </div>
    );
  }

  const saveProduct = (input: ProductInput, id?: string) => {
    if (id) void store.updateProduct(id, input);
    else void store.addProduct(input);
    setProductEditor(null);
  };

  const addAvoidItems = async (items: AvoidItem[]) => {
    const key = (item: AvoidItem) => `${item.kind}:${item.value.trim().toLowerCase()}`;
    const seen = new Set(store.avoid.map(key));
    const merged = [...store.avoid];
    let added = 0;
    for (const item of items) {
      const normalized = { ...item, value: item.value.trim() };
      const itemKey = key(normalized);
      if (!normalized.value || seen.has(itemKey)) continue;
      seen.add(itemKey);
      merged.push(normalized);
      added += 1;
    }
    await store.setAvoid(merged);
    showToast(added > 0 ? 'Added to your avoid-list' : 'Already on your avoid-list');
  };

  return (
    <div className="app">
      {tab === 'home' && (
        <HomeScreen
          store={store}
          onNavigate={setTab}
          onStartCheckin={() => setCheckinOpen(true)}
          onOpenShelf={() => setShelfOpen(true)}
          onOpenLibrary={() => setLibrary({ mode: 'browse' })}
          onOpenProfile={() => setProfileOpen(true)}
        />
      )}
      {tab === 'routine' && <RoutineScreen store={store} onOpenIngredient={openIngredient} />}
      {tab === 'scan' && (
        <ScanScreen
          store={store}
          shippie={aiSdk}
          onAddToShelf={(prefill) => setProductEditor({ mode: 'new', prefill })}
          onOpenIngredient={openIngredient}
        />
      )}
      {tab === 'progress' && <ProgressScreen store={store} shippie={aiSdk} onToast={showToast} />}

      <BottomNav tab={tab} onChange={setTab} />

      {checkinOpen && <CheckinSheet store={store} onClose={() => setCheckinOpen(false)} />}

      {shelfOpen && (
        <ShelfSheet
          products={store.products}
          avoid={store.avoid}
          onClose={() => setShelfOpen(false)}
          onEdit={(p) => {
            setShelfOpen(false);
            setProductEditor({ mode: 'edit', product: p });
          }}
          onAdd={() => {
            setShelfOpen(false);
            setProductEditor({ mode: 'new' });
          }}
        />
      )}

      {productEditor && (
        <ProductSheet
          initial={productEditor.mode === 'edit' ? productEditor.product : null}
          prefill={productEditor.mode === 'new' ? productEditor.prefill ?? null : null}
          userGoals={store.goals}
          onClose={() => setProductEditor(null)}
          onSave={saveProduct}
          onDelete={(id) => {
            void store.deleteProduct(id);
            setProductEditor(null);
          }}
          onOpenIngredient={openIngredient}
          onAddAvoid={addAvoidItems}
        />
      )}

      {library && (
        <LibrarySheet
          initial={library}
          onClose={() => setLibrary(null)}
          avoidedKeys={avoidKeySet(store.avoid)}
          onToggleAvoid={(kind, value, label) => void store.setAvoid(toggleAvoid(store.avoid, { kind, value, label }))}
        />
      )}

      {profileOpen && <ProfileSheet store={store} onClose={() => setProfileOpen(false)} />}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
