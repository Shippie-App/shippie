import { useState, useEffect, useCallback } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { CityRow, PassportRow } from '../db/schema.ts';
import { addSave, listSaves } from '../db/queries.ts';
import { emitSaveIntent } from '../app/intents.ts';
import { flagIncorrect } from '../app/feedback.ts';
import { expandDetail, type ExpandKind } from '../lib/guide.ts';
import { SectionRule } from '../components/SectionRule.tsx';
import { SafetyMeter } from '../components/SafetyMeter.tsx';
import { SaveChip } from '../components/SaveChip.tsx';
import { CurrencyConverter } from '../components/CurrencyConverter.tsx';
import { cityCurrencyCode } from '../lib/rates.ts';
import { canShowVisaForPassport, readCachedGuide } from '../lib/guide-cache.ts';
import type { CityGuide } from '../data/seed-guides.ts';

interface CityGuideScreenProps {
  db: ShippieLocalDb;
  city: CityRow;
  passport: PassportRow | null;
  onBack: () => void;
  /** Navigate to New Trip with this city pre-selected. */
  onPlanHere?: () => void;
}

// Keywords that mark a tip as relevant to a saved travel interest. Used to show
// the small "for you" tag — works on seed guides too, not just freshly generated
// ones whose last five tips are explicitly tailored.
const INTEREST_KEYWORDS: Record<string, string[]> = {
  food: ['food', 'eat', 'restaurant', 'dish', 'meal', 'street food', 'cuisine', 'dinner', 'noodle', 'bakery'],
  history: ['history', 'historic', 'old town', 'castle', 'ruin', 'ancient', 'heritage', 'monument'],
  nightlife: ['bar', 'club', 'nightlife', 'cocktail', 'pub', 'night out'],
  nature: ['park', 'hike', 'beach', 'trail', 'garden', 'forest', 'lake', 'waterfall', 'nature'],
  art: ['gallery', 'mural', 'street art', 'exhibition', 'art museum'],
  markets: ['market', 'bazaar', 'flea', 'stall'],
  coffee: ['coffee', 'café', 'cafe', 'espresso', 'roaster', 'barista'],
  architecture: ['architecture', 'cathedral', 'modernist', 'facade'],
  music: ['live music', 'concert', 'jazz', 'gig', 'vinyl'],
  outdoors: ['cycle', 'kayak', 'climb', 'surf', 'hike', 'outdoor'],
  shopping: ['shop', 'shopping', 'boutique', 'design store', 'vintage', 'mall'],
  wellness: ['spa', 'bath', 'sauna', 'onsen', 'yoga', 'wellness', 'massage'],
};

/** True when a tip's text matches any of the user's saved interests. */
export function tipMatchesInterest(text: string, preferences: string[]): boolean {
  const t = text.toLowerCase();
  return preferences.some((p) => (INTEREST_KEYWORDS[p] ?? []).some((kw) => t.includes(kw)));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseTempRange(range: string): { min: number; max: number } | null {
  const nums = range.match(/-?\d+/g)?.map(Number) ?? [];
  if (nums.length < 2) return null;
  const a = nums[0]!;
  const b = nums[1]!;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

function climateBars(range: string): number[] {
  const parsed = parseTempRange(range);
  if (!parsed) return [];
  const { min, max } = parsed;
  const spread = Math.max(1, max - min);
  return MONTHS.map((_, i) => {
    const seasonal = (1 - Math.cos(((i - 1) / 11) * Math.PI * 2)) / 2;
    return Math.round(min + spread * seasonal);
  });
}

function climateAvoidance(range: string, bestMonths: string): string {
  const parsed = parseTempRange(range);
  const best = bestMonths.toLowerCase();
  if (best.includes('dry')) return 'Rainy months can be harder for outdoor plans.';
  if (!parsed) return 'Use the best-months note when picking dates.';
  if (parsed.max >= 34) return 'Avoid the hottest stretch if you dislike heavy heat.';
  if (parsed.min <= 0) return 'Deep winter needs proper cold-weather planning.';
  return 'Shoulder months usually mean easier crowds and kinder weather.';
}

// ── Inline loading dots ────────────────────────────────────────────────────
function LoadingDots() {
  return (
    <span
      data-testid="loading-dots"
      aria-label="Loading"
      style={{ display: 'inline-flex', gap: 3, alignItems: 'center', height: 16 }}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          style={{
            width: 4, height: 4, borderRadius: '50%', background: '#9a9590',
            display: 'inline-block',
            animation: `wf-pulse 1.1s ease-in-out ${i * 0.18}s infinite`,
          }}
        />
      ))}
    </span>
  );
}

// ── Toast ──────────────────────────────────────────────────────────────────
function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3200);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div
      data-testid="flag-toast"
      style={{
        position: 'fixed', bottom: 88, left: '50%', transform: 'translateX(-50%)',
        background: '#0e0e0e', color: '#fff', fontSize: 13, fontWeight: 500,
        padding: '10px 18px', borderRadius: 999, zIndex: 999,
        whiteSpace: 'nowrap', animation: 'wf-fade .2s ease',
        maxWidth: 'calc(100vw - 40px)',
        boxShadow: '0 4px 16px rgba(0,0,0,.25)',
      }}
      role="status"
      aria-live="polite"
    >
      {message}
    </div>
  );
}

// ── ExpandableItem ─────────────────────────────────────────────────────────
interface ExpandableItemProps {
  city: string;
  country: string;
  kind: ExpandKind;
  title: string;
  context: string;
  colour: string;
  onFlagToast: (msg: string) => void;
  action?: React.ReactNode;
  children: React.ReactNode;
}

function ExpandableItem({
  city, country, kind, title, context, colour, onFlagToast, action, children,
}: ExpandableItemProps) {
  const [expanded, setExpanded] = useState(false);
  const [expandText, setExpandText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [flagged, setFlagged] = useState(false);

  const handleExpand = useCallback(async () => {
    if (expanded) { setExpanded(false); return; }
    setExpanded(true);
    // Use cached expansion if already fetched
    if (expandText !== null) return;
    setLoading(true);
    setFailed(false);
    const result = await expandDetail({ city, country, kind, title, context });
    setLoading(false);
    if (result.ok) {
      setExpandText(result.text);
    } else {
      setFailed(true);
    }
  }, [expanded, expandText, city, country, kind, title, context]);

  const handleFlag = useCallback(async () => {
    if (flagged) return;
    setFlagged(true);
    await flagIncorrect({ city, kind, title, detail: expandText ?? context });
    onFlagToast('Thanks — flagged for review.');
  }, [flagged, city, kind, title, expandText, context, onFlagToast]);

  return (
    <div>
      {children}
      {/* Tap-to-expand affordance */}
      <div
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'flex-start',
          flexWrap: 'wrap', gap: 6, marginTop: 8,
        }}
      >
        <button
          data-testid={`expand-btn-${kind}`}
          onClick={handleExpand}
          aria-expanded={expanded}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            background: 'rgba(255,255,255,.42)',
            border: expanded ? '1px solid rgba(61,58,55,.13)' : '1px solid rgba(196,122,10,.2)',
            borderRadius: 999,
            padding: '5px 9px',
            cursor: 'pointer', fontFamily: 'inherit', fontSize: 12,
            color: expanded ? '#8f8880' : colour,
            fontWeight: 600, minHeight: 32,
          }}
        >
          {expanded ? 'Less' : 'More detail'}
          <span style={{
            fontSize: 10, display: 'inline-block',
            transform: expanded ? 'rotate(180deg)' : 'none',
            transition: 'transform .18s ease',
          }}>▾</span>
        </button>
        {action && <div style={{ display: 'inline-flex', flex: '0 0 auto' }}>{action}</div>}
      </div>

      {/* Expansion panel */}
      {expanded && (
        <div
          data-testid="expand-panel"
          style={{
            overflow: 'hidden',
            animation: 'wf-fade .18s ease',
          }}
        >
          {loading && (
            <div style={{ padding: '4px 0 8px' }}>
              <LoadingDots />
            </div>
          )}
          {!loading && failed && (
            <div
              data-testid="expand-error"
              style={{ fontSize: 13, color: '#9a9590', padding: '4px 0 8px', lineHeight: 1.5 }}
            >
              Couldn't load more just now.
            </div>
          )}
          {!loading && expandText && (
            <div>
              <div
                data-testid="expand-text"
                style={{ fontSize: 14, color: '#3d3a37', lineHeight: 1.6, padding: '2px 0 8px' }}
              >
                {expandText}
              </div>
              {/* Flag as incorrect affordance */}
              <button
                data-testid="flag-btn"
                onClick={handleFlag}
                disabled={flagged}
                style={{
                  background: 'none', border: 'none', padding: '4px 0 6px',
                  cursor: flagged ? 'default' : 'pointer',
                  fontFamily: 'inherit', fontSize: 11,
                  color: flagged ? '#c4bfba' : '#9a9590',
                  minHeight: 44, display: 'flex', alignItems: 'center',
                }}
              >
                {flagged ? 'Flagged' : 'Flag as incorrect'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CityGuideScreen({ db, city, passport, onBack, onPlanHere }: CityGuideScreenProps) {
  const cachedGuide = readCachedGuide(city.guide_json);
  const guide: CityGuide | null = cachedGuide?.guide ?? null;
  const [savedNames, setSavedNames] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    listSaves(db, { city_id: city.id }).then((saves) => {
      setSavedNames(new Set(saves.map((s) => s.name)));
    }).catch(console.error);
  }, [db, city.id]);

  const handleSave = async (
    category: 'place' | 'food' | 'tip' | 'experience' | 'neighbourhood',
    name: string,
    note: string,
  ) => {
    if (savedNames.has(name)) {
      setToast(`${name} is already saved.`);
      return;
    }
    const save = await addSave(db, {
      city_id: city.id,
      city_name: city.name,
      city_colour: city.colour,
      category,
      name,
      note,
      source: 'guide',
      in_trip_id: null,
    });
    setSavedNames((prev) => new Set([...prev, name]));
    emitSaveIntent(category, { id: save.id, city: city.name, name, note, category });
    setToast(`${name} saved.`);
  };

  const showToast = useCallback((msg: string) => setToast(msg), []);

  if (!guide) {
    return (
      <div>
        <div style={{ background: city.colour, color: '#fff', padding: '16px 22px 30px' }}>
          <button onClick={onBack} style={{ background: 'rgba(255,255,255,.16)', border: 'none', borderRadius: 999, color: '#fff', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, padding: '8px 14px', cursor: 'pointer' }}>
            ← Guides
          </button>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 60, lineHeight: .95, marginTop: 26 }}>{city.name}</div>
        </div>
        <div style={{ padding: '32px 22px', textAlign: 'center' }}>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 24, color: '#0e0e0e' }}>
            Guide unavailable offline
          </div>
          <div style={{ fontSize: 14, color: '#9a9590', marginTop: 8, lineHeight: 1.5 }}>
            Connect to generate your guide for {city.name}.
          </div>
        </div>
      </div>
    );
  }

  const gemCategoryMap: Record<string, 'place' | 'experience' | 'neighbourhood'> = {
    neighbourhood: 'neighbourhood', district: 'neighbourhood', market: 'place',
    viewpoint: 'place', garden: 'place', escape: 'experience', nightlife: 'experience',
    quiet: 'place', ritual: 'experience',
  };
  const gemCategory = (type: string): 'place' | 'experience' | 'neighbourhood' =>
    gemCategoryMap[type.toLowerCase()] ?? 'place';

  const ordinals = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

  // Preferences from passport for the "for you" marker
  const userPreferences = passport?.preferences
    ? passport.preferences.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const hasPreferences = userPreferences.length > 0;
  // The last 5 tips (indices 5–9) are tailored when preferences were set at generation time.
  const tailoredStartIndex = 5;

  const languageBasics = guide.language_basics ?? [];
  const temps = climateBars(guide.essentials.temp_range);
  const minTemp = temps.length ? Math.min(...temps) : 0;
  const maxTemp = temps.length ? Math.max(...temps) : 0;
  const showVisa = canShowVisaForPassport(cachedGuide, passport?.nationality_code);

  return (
    <div style={{ animation: 'wf-in .28s ease' }}>
      {/* Hero */}
      <div style={{ background: city.colour, color: '#fff', padding: '16px 22px 30px' }}>
        <button onClick={onBack} style={{ background: 'rgba(255,255,255,.16)', border: 'none', borderRadius: 999, color: '#fff', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, padding: '8px 14px', cursor: 'pointer' }}>
          ← Guides
        </button>
        <div style={{ fontSize: 11, letterSpacing: '.18em', textTransform: 'uppercase', opacity: .8, marginTop: 20 }}>{city.country}</div>
        <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 60, lineHeight: .95, marginTop: 6 }}>{city.name}</div>
        <div style={{ fontSize: 15, opacity: .92, marginTop: 10 }}>{guide.tagline}</div>
        {onPlanHere && (
          <button
            data-testid="plan-trip-here-btn"
            onClick={onPlanHere}
            style={{
              marginTop: 16,
              background: 'rgba(255,255,255,.18)',
              border: '1px solid rgba(255,255,255,.35)',
              borderRadius: 999,
              color: '#fff',
              fontFamily: 'inherit',
              fontSize: 13,
              fontWeight: 600,
              padding: '8px 16px',
              cursor: 'pointer',
            }}
          >
            Plan a trip here
          </button>
        )}
      </div>

      <div style={{ padding: '0 22px 110px' }}>
        {/* Essentials */}
        <SectionRule label="Essentials" />
        {/* Visa card — black */}
        <div style={{ display: 'flex', background: '#0e0e0e', borderRadius: 14, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ width: 4, alignSelf: 'stretch', background: '#c47a0a', flex: '0 0 auto', borderRadius: 2 }} />
          <div style={{ flex: 1, padding: '16px 18px', color: '#fff' }}>
            <div style={{ fontSize: 10, letterSpacing: '.13em', textTransform: 'uppercase', color: '#c47a0a', fontWeight: 700 }}>
              {passport?.nationality_name ? `On a ${passport.nationality_name} passport` : 'Passport needed'}
            </div>
            {showVisa ? (
              <>
                <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 24, marginTop: 4 }}>
                  {guide.visa.requirement} · {guide.visa.duration}
                </div>
                <div style={{ fontSize: 13, color: '#c9c4be', marginTop: 6, lineHeight: 1.45 }}>{guide.visa.notes}</div>
              </>
            ) : (
              <>
                <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 24, marginTop: 4 }}>
                  Check official rules
                </div>
                <div style={{ fontSize: 13, color: '#c9c4be', marginTop: 6, lineHeight: 1.45 }}>
                  Set your passport, then generate this guide again before booking or travelling.
                </div>
              </>
            )}
          </div>
        </div>
        {/* 2-col essentials grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {[
            { label: 'Currency', value: guide.essentials.currency },
            { label: 'Best rate', value: guide.essentials.best_rate },
            { label: 'Best months', value: guide.essentials.best_months },
            { label: 'Language', value: guide.essentials.language },
            { label: 'Water', value: guide.essentials.water },
            { label: 'Power', value: guide.essentials.power },
            { label: 'Tipping', value: guide.essentials.tipping },
          ].map((e) => (
            <div key={e.label} style={{ background: '#fff', border: '1px solid #e2ddd8', borderRadius: 12, padding: '13px 14px' }}>
              <div style={{ fontSize: 10, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 600 }}>{e.label}</div>
              <div style={{ fontSize: 14, color: '#0e0e0e', marginTop: 5, lineHeight: 1.35, fontWeight: 500 }}>{e.value}</div>
            </div>
          ))}
        </div>

        {temps.length > 0 && (
          <div
            data-testid="monthly-temp-chart"
            style={{
              background: '#fff',
              border: '1px solid #e2ddd8',
              borderRadius: 14,
              padding: '14px 16px',
              marginTop: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 10, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 700 }}>Monthly temperature</div>
                <div style={{ fontSize: 15, color: '#0e0e0e', fontWeight: 700, marginTop: 3 }}>{guide.essentials.temp_range}</div>
              </div>
              <div style={{ fontSize: 12, color: '#9a9590', textAlign: 'right', lineHeight: 1.35 }}>
                {climateAvoidance(guide.essentials.temp_range, guide.essentials.best_months)}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 4, alignItems: 'end', height: 48, borderBottom: '1px solid #e2ddd8', paddingBottom: 2 }}>
              {temps.map((temp, i) => {
                const pct = maxTemp === minTemp ? 55 : 22 + ((temp - minTemp) / (maxTemp - minTemp)) * 78;
                return (
                  <div key={MONTHS[i]} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 3, height: '100%' }}>
                    <div
                      title={`${MONTHS[i]} ${temp}°C`}
                      style={{
                        width: '100%',
                        height: `${pct}%`,
                        borderRadius: '999px 999px 4px 4px',
                        background: temp >= 30 ? '#c47a0a' : temp <= 5 ? '#6d91a8' : city.colour,
                        opacity: 0.82,
                      }}
                    />
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#9a9590', marginTop: 4 }}>
              <span>Jan</span><span>Apr</span><span>Jul</span><span>Oct</span><span>Dec</span>
            </div>
          </div>
        )}

        {/* Currency converter */}
        <SectionRule label="Convert" />
        <div
          data-testid="city-guide-currency-converter"
          style={{
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 16,
            padding: '18px 18px 14px',
            marginBottom: 4,
          }}
        >
          <CurrencyConverter
            db={db}
            localCurrency={cityCurrencyCode(city.name, guide.essentials.currency)}
            homeCurrency={passport?.home_currency ?? 'GBP'}
          />
        </div>

        {/* Words to know — only rendered when language_basics has entries */}
        {languageBasics.length > 0 && (
          <>
            <SectionRule label="Words to know" />
            <div
              data-testid="words-to-know"
              style={{
                background: '#fff',
                border: '1px solid #e2ddd8',
                borderRadius: 14,
                overflow: 'hidden',
              }}
            >
              {languageBasics.map((phrase, i) => (
                <div
                  key={phrase.en}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 8,
                    padding: '13px 16px',
                    borderBottom: i < languageBasics.length - 1 ? '1px solid #e2ddd8' : 'none',
                    alignItems: 'start',
                  }}
                >
                  <div style={{ fontSize: 13, color: '#6b6661' }}>{phrase.en}</div>
                  <div>
                    <div style={{ fontSize: 14, color: '#0e0e0e', fontWeight: 600 }}>{phrase.local}</div>
                    {phrase.pronunciation && (
                      <div style={{ fontSize: 11, color: '#9a9590', marginTop: 3, lineHeight: 1.3 }}>
                        pronounced {phrase.pronunciation}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Getting Around */}
        <SectionRule label="Getting around" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {guide.transport.map((tr) => (
            <div key={tr.mode}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#0e0e0e' }}>{tr.mode}</div>
              <div style={{ fontSize: 14, color: '#6b6661', marginTop: 4, lineHeight: 1.5 }}>{tr.desc}</div>
            </div>
          ))}
        </div>

        {/* Safety */}
        <SectionRule label="Safety" />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#0e0e0e' }}>{guide.safety.overall}</div>
          <div style={{ marginLeft: 'auto' }}>
            <SafetyMeter score={guide.safety.score} colour={city.colour} />
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
          {guide.safety.tips.map((tip, i) => (
            <div key={i} style={{ display: 'flex', gap: 10 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#c47a0a', flex: '0 0 auto', marginTop: 7 }} />
              <div style={{ fontSize: 14, color: '#3d3a37', lineHeight: 1.5 }}>{tip}</div>
            </div>
          ))}
        </div>

        {/* Recommendations */}
        <SectionRule label="Places" />
        <div style={{ display: 'flex', gap: 13, overflowX: 'auto', margin: '0 -22px', padding: '2px 22px 6px', scrollSnapType: 'x mandatory' }}>
          {guide.hidden_gems.map((gem) => (
            <div key={gem.name} style={{
              width: 255, flex: '0 0 auto', background: '#fff',
              border: '1px solid #e2ddd8', borderRadius: 14,
              padding: 17, scrollSnapAlign: 'start',
              display: 'flex', flexDirection: 'column',
            }}>
              <div style={{ fontSize: 10, letterSpacing: '.14em', textTransform: 'uppercase', color: city.colour, fontWeight: 700 }}>
                {gem.type}
              </div>
              <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 25, color: '#0e0e0e', lineHeight: 1.05, marginTop: 6 }}>
                {gem.name}
              </div>
              <ExpandableItem
                city={city.name}
                country={city.country ?? ''}
                kind="gem"
                title={gem.name}
                context={gem.why}
                colour={city.colour}
                onFlagToast={showToast}
                action={(
                  <SaveChip
                    saved={savedNames.has(gem.name)}
                    onToggle={() => handleSave(gemCategory(gem.type), gem.name, gem.why)}
                  />
                )}
              >
                <div style={{ fontSize: 13, color: '#6b6661', marginTop: 9, lineHeight: 1.5 }}>{gem.why}</div>
              </ExpandableItem>
            </div>
          ))}
        </div>

        {/* Food */}
        <SectionRule label="Food" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {guide.food.must_try.map((f) => (
            <div key={f.name} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#0e0e0e' }}>{f.name}</div>
                <ExpandableItem
                  city={city.name}
                  country={city.country ?? ''}
                  kind="food"
                  title={f.name}
                  context={f.note}
                  colour={city.colour}
                  onFlagToast={showToast}
                  action={(
                    <SaveChip
                      saved={savedNames.has(f.name)}
                      onToggle={() => handleSave('food', f.name, f.note)}
                    />
                  )}
                >
                  <div style={{ fontSize: 14, color: '#6b6661', marginTop: 4, lineHeight: 1.5 }}>{f.note}</div>
                </ExpandableItem>
              </div>
            </div>
          ))}
        </div>
        <div style={{ background: '#fff', border: '1px solid #e2ddd8', borderRadius: 12, padding: '14px 16px', marginTop: 14 }}>
          <div style={{ fontSize: 10, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 600 }}>Budget</div>
          <div style={{ fontSize: 15, color: '#0e0e0e', marginTop: 4, fontWeight: 600 }}>{guide.food.budget}</div>
          <div style={{ fontSize: 13, color: '#6b6661', marginTop: 8, lineHeight: 1.45 }}>{guide.food.note}</div>
        </div>

        {/* Tips */}
        <SectionRule label="Tips" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {guide.local_tips.map((tip, i) => {
            // Tag a tip "for you" when the user set interests AND either it's one
            // of the explicitly-tailored last five OR its text matches an interest.
            const isTailored = hasPreferences && (i >= tailoredStartIndex || tipMatchesInterest(tip, userPreferences));
            const tipKey = tip.length > 40 ? tip.slice(0, 40) + '…' : tip;
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 13 }}>
                <div style={{
                  fontFamily: "'DM Serif Display', serif", fontStyle: 'italic',
                  fontSize: 28, color: city.colour, lineHeight: 1,
                  width: 82, flex: '0 0 82px',
                }}>
                  {ordinals[i] ?? String(i + 1)}
                </div>
                <div style={{ flex: 1 }}>
                  {isTailored && (
                    <div data-testid="for-you-marker" style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                      fontSize: 10, fontWeight: 700, letterSpacing: '.1em',
                      textTransform: 'uppercase', color: '#c47a0a',
                      marginBottom: 4,
                    }}>
                      ✦ for you
                    </div>
                  )}
                  <ExpandableItem
                    city={city.name}
                    country={city.country ?? ''}
                    kind="tip"
                    title={tipKey}
                    context={tip}
                    colour={city.colour}
                    onFlagToast={showToast}
                    action={(
                      <SaveChip
                        saved={savedNames.has(tipKey)}
                        onToggle={() => handleSave('tip', tipKey, tip)}
                      />
                    )}
                  >
                    <div style={{ fontSize: 14, color: '#3d3a37', lineHeight: 1.5 }}>{tip}</div>
                  </ExpandableItem>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <Toast message={toast} onDone={() => setToast(null)} />
      )}
    </div>
  );
}
