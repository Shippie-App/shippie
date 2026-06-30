import { useState } from 'react';
import { Sheet } from './Sheet.tsx';
import { ChevronLeft, ChevronRight } from './icons.tsx';
import { SafetyNote } from './SafetyNote.tsx';
import {
  FAMILIES,
  COMMON_INGREDIENTS,
  allFamilies,
  findIngredient,
  ingredientsInFamily,
  searchLibrary,
  type FamilyDef,
} from '../lib/library.ts';
import { GOAL_LABELS, type GoalKey } from '../db/schema.ts';
import type { ActiveDef } from '../lib/ingredients.ts';

export type LibraryView =
  | { mode: 'browse' }
  | { mode: 'family'; key: string }
  | { mode: 'ingredient'; key: string };

interface LibrarySheetProps {
  initial?: LibraryView;
  onClose(): void;
  /** Avoid-list integration (wired in the profile/avoid feature). */
  avoidedKeys?: Set<string>;
  onToggleAvoid?(kind: 'ingredient' | 'family', value: string, label: string): void;
}

function GoalChips({ goals }: { goals: GoalKey[] }) {
  if (goals.length === 0) return null;
  return (
    <div className="chips" style={{ marginTop: 10 }}>
      {goals.map((g) => (
        <span key={g} className="chip chip--on" style={{ cursor: 'default' }}>
          {GOAL_LABELS[g]}
        </span>
      ))}
    </div>
  );
}

export function LibrarySheet({ initial, onClose, avoidedKeys, onToggleAvoid }: LibrarySheetProps) {
  const [view, setView] = useState<LibraryView>(initial ?? { mode: 'browse' });
  const [query, setQuery] = useState('');

  const title =
    view.mode === 'browse'
      ? 'Learn'
      : view.mode === 'family'
        ? FAMILIES[view.key as keyof typeof FAMILIES]?.label ?? 'Family'
        : findIngredient(view.key)?.label ?? 'Ingredient';

  const back =
    view.mode === 'ingredient'
      ? () => {
          const ing = findIngredient(view.key);
          setView(ing ? { mode: 'family', key: ing.family } : { mode: 'browse' });
        }
      : view.mode === 'family'
        ? () => setView({ mode: 'browse' })
        : null;

  return (
    <Sheet title={title} onClose={onClose}>
      {back && (
        <button type="button" className="lib-back" onClick={back}>
          <ChevronLeft size={18} /> Back
        </button>
      )}

      {view.mode === 'browse' && (
        <BrowseView query={query} setQuery={setQuery} onOpenFamily={(k) => setView({ mode: 'family', key: k })} onOpenIngredient={(k) => setView({ mode: 'ingredient', key: k })} />
      )}
      {view.mode === 'family' && (
        <FamilyView
          fam={FAMILIES[view.key as keyof typeof FAMILIES]}
          onOpenIngredient={(k) => setView({ mode: 'ingredient', key: k })}
          onOpenFamily={(k) => setView({ mode: 'family', key: k })}
          avoided={!!avoidedKeys?.has(`family:${view.key}`)}
          onToggleAvoid={onToggleAvoid}
        />
      )}
      {view.mode === 'ingredient' && (
        <IngredientView
          ing={findIngredient(view.key)}
          onOpenFamily={(k) => setView({ mode: 'family', key: k })}
          avoided={!!avoidedKeys?.has(`ingredient:${view.key}`)}
          onToggleAvoid={onToggleAvoid}
        />
      )}
    </Sheet>
  );
}

function BrowseView({
  query,
  setQuery,
  onOpenFamily,
  onOpenIngredient,
}: {
  query: string;
  setQuery(q: string): void;
  onOpenFamily(k: string): void;
  onOpenIngredient(k: string): void;
}) {
  const results = searchLibrary(query);
  const showFamilies = query.trim() === '' ? allFamilies() : results.families;
  return (
    <>
      <input className="input" placeholder="Search ingredients or families…" value={query} onChange={(e) => setQuery(e.target.value)} style={{ marginBottom: 16 }} />

      {showFamilies.length > 0 && (
        <>
          <div className="eyebrow">Families</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
            {showFamilies.map((f) => (
              <button key={f.key} type="button" className="lib-row" onClick={() => onOpenFamily(f.key)}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="lib-row__title">{f.label}</div>
                  <div className="lib-row__sub">{f.what}</div>
                </div>
                <ChevronRight stroke="#BCBAB5" />
              </button>
            ))}
          </div>
        </>
      )}

      {query.trim() !== '' && results.ingredients.length > 0 && (
        <>
          <div className="eyebrow">Ingredients</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
            {results.ingredients.map((i) => (
              <button key={i.key} type="button" className="lib-row" onClick={() => onOpenIngredient(i.key)}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="lib-row__title">{i.label}</div>
                  <div className="lib-row__sub">{i.benefit}</div>
                </div>
                <ChevronRight stroke="#BCBAB5" />
              </button>
            ))}
          </div>
        </>
      )}

      {query.trim() === '' && (
        <>
          <div className="eyebrow">Common ingredients, demystified</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {COMMON_INGREDIENTS.map((c) => (
              <div key={c.label} className="card" style={{ padding: '12px 14px', background: 'var(--surface)' }}>
                <div className="lib-row__title">{c.label}</div>
                <div className="lib-row__sub" style={{ marginTop: 4 }}>{c.what}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function AvoidButton({ avoided, onClick }: { avoided: boolean; onClick(): void }) {
  return (
    <button type="button" className={`btn-ghost${avoided ? '' : ''}`} onClick={onClick} style={avoided ? { borderColor: 'var(--hard-border)', color: 'var(--hard-text)' } : undefined}>
      {avoided ? '✓ On your avoid-list — remove' : 'Add to my avoid-list'}
    </button>
  );
}

function FamilyView({
  fam,
  onOpenIngredient,
  onOpenFamily,
  avoided,
  onToggleAvoid,
}: {
  fam?: FamilyDef;
  onOpenIngredient(k: string): void;
  onOpenFamily(k: string): void;
  avoided: boolean;
  onToggleAvoid?(kind: 'ingredient' | 'family', value: string, label: string): void;
}) {
  if (!fam) return <p className="lib-row__sub">Not found.</p>;
  const members = ingredientsInFamily(fam.key);
  return (
    <>
      <p className="lib-what">{fam.what}</p>
      <SafetyNote tone="medical" label="Evidence note">
        Glow simplifies ingredient research into conservative guidance. It does not prove a result for your skin or replace clinical advice.
      </SafetyNote>

      <div className="lib-meta">
        <div className="lib-meta__row"><span>When</span><b>{fam.when}</b></div>
        <div className="lib-meta__row"><span>How often</span><b>{fam.frequency}</b></div>
      </div>

      <GoalChips goals={fam.goals} />

      {fam.pairsWith.length > 0 && (
        <div className="lib-pairs">
          <div className="eyebrow" style={{ marginTop: 16 }}>Pairs well with</div>
          <div className="chips">
            {fam.pairsWith.map((k) => (
              <button key={k} type="button" className="chip" onClick={() => onOpenFamily(k)}>{FAMILIES[k].label}</button>
            ))}
          </div>
        </div>
      )}
      {fam.avoidWith.length > 0 && (
        <div className="lib-pairs">
          <div className="eyebrow" style={{ marginTop: 14 }}>Keep apart from</div>
          <div className="chips">
            {fam.avoidWith.map((k) => (
              <button key={k} type="button" className="chip" style={{ borderColor: 'var(--caution)', color: 'var(--caution-text)' }} onClick={() => onOpenFamily(k)}>{FAMILIES[k].label}</button>
            ))}
          </div>
        </div>
      )}

      <SafetyNote tone="caution" label="Evidence-aware caution">
        {fam.caution}
      </SafetyNote>

      <div className="eyebrow" style={{ marginTop: 18 }}>In this family</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {members.map((m) => (
          <button key={m.key} type="button" className="lib-row" onClick={() => onOpenIngredient(m.key)}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="lib-row__title">{m.label}</div>
              <div className="lib-row__sub">{m.benefit}</div>
            </div>
            <ChevronRight stroke="#BCBAB5" />
          </button>
        ))}
      </div>

      {onToggleAvoid && (
        <div style={{ marginTop: 18 }}>
          <AvoidButton avoided={avoided} onClick={() => onToggleAvoid('family', fam.key, fam.label)} />
        </div>
      )}
    </>
  );
}

function IngredientView({
  ing,
  onOpenFamily,
  avoided,
  onToggleAvoid,
}: {
  ing?: ActiveDef;
  onOpenFamily(k: string): void;
  avoided: boolean;
  onToggleAvoid?(kind: 'ingredient' | 'family', value: string, label: string): void;
}) {
  if (!ing) return <p className="lib-row__sub">Not found.</p>;
  const fam = FAMILIES[ing.family];
  return (
    <>
      <p className="lib-what">{ing.learn}</p>
      <SafetyNote tone="medical" label="Evidence note">
        This is simplified ingredient education, not a diagnosis or treatment plan. Formula strength, frequency, and your skin history matter.
      </SafetyNote>

      <button type="button" className="lib-row" onClick={() => onOpenFamily(ing.family)} style={{ marginBottom: 4 }}>
        <div style={{ flex: 1 }}>
          <div className="lib-row__sub">Family</div>
          <div className="lib-row__title">{fam.label}</div>
        </div>
        <ChevronRight stroke="#BCBAB5" />
      </button>

      <div className="eyebrow" style={{ marginTop: 14 }}>Good for</div>
      <GoalChips goals={ing.serves} />

      <div className="lib-meta" style={{ marginTop: 14 }}>
        <div className="lib-meta__row"><span>When</span><b>{fam.when}</b></div>
        <div className="lib-meta__row"><span>How often</span><b>{fam.frequency}</b></div>
      </div>

      {onToggleAvoid && (
        <div style={{ marginTop: 18 }}>
          <AvoidButton avoided={avoided} onClick={() => onToggleAvoid('ingredient', ing.key, ing.label)} />
        </div>
      )}
    </>
  );
}
