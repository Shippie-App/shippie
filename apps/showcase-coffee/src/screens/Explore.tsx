// Explore — public, opt-in, searchable feed of shared bags/recipes/scores.
//
// Design-strict: cream palette, Playfair serif for names/titles, JetBrains Mono
// for numbers, DM Sans for body. Cards reuse Cellar bag-card styling.
// All network calls are offline-graceful; the screen never errors, only shows
// honest empty/loading/offline states.

import { useCallback, useEffect, useRef, useState } from 'react';
import { C, F } from '../tokens.ts';
import type { ExploreFilters, ShareCard } from '../lib/share.ts';
import { fetchExplore, reportShare } from '../lib/share.ts';
import { Chip } from '../components/form.tsx';
import { SearchIcon } from '../components/icons.tsx';

// ─── Types ────────────────────────────────────────────────────
type Kind = 'bag' | 'recipe' | 'score';

export interface ExploreScreenProps {
  /** Pre-set filters (e.g. from a Process quick-link). */
  initialFilters?: ExploreFilters;
  onBack?: () => void;
}

// ─── Section styles ───────────────────────────────────────────
const sectionLabel = {
  fontFamily: F.sans,
  fontSize: 10,
  letterSpacing: '0.1em',
  textTransform: 'uppercase' as const,
  color: C.espressoLight,
  marginBottom: 10,
  display: 'block',
};

// ─── Share card ───────────────────────────────────────────────
// Reuses the Cellar bag-card visual language (cream paper, terracotta accent,
// serif title, mono numbers).
function ExploreCard({ card, onReport }: { card: ShareCard; onReport: (id: string) => Promise<boolean> }) {
  const pl = card.payload as Record<string, unknown>;
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);

  async function handleReport() {
    if (reported) return;
    setReporting(true);
    const ok = await onReport(card.id);
    setReporting(false);
    if (ok) setReported(true);
  }

  return (
    <div
      style={{
        background: C.creamDark,
        borderRadius: 12,
        padding: '14px 16px',
        border: `1px solid ${C.tanLight}`,
        boxShadow: '0 1px 3px rgba(44,26,14,0.04)',
        position: 'relative',
      }}
    >
      {/* Kind badge */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
        <span
          style={{
            fontFamily: F.sans,
            fontSize: 9,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: card.kind === 'bag' ? C.terracotta : card.kind === 'recipe' ? C.sage : C.tan,
          }}
        >
          {card.kind === 'bag' ? 'Bag' : card.kind === 'recipe' ? 'Recipe' : 'Cup Score'}
          {card.handle ? ` · ${card.handle}` : ''}
        </span>
        <button
          type="button"
          onClick={handleReport}
          disabled={reporting || reported}
          aria-label="Report this share"
          style={{
            background: 'none',
            border: 'none',
            fontFamily: F.sans,
            fontSize: 10,
            color: reported ? C.tanLight : C.espressoLight,
            cursor: reported ? 'default' : 'pointer',
            padding: '0 0 0 8px',
            minHeight: 28,
            flexShrink: 0,
          }}
        >
          {reported ? 'Reported' : '···'}
        </button>
      </div>

      {/* Title */}
      <div style={{ fontFamily: F.serif, fontSize: 17, fontWeight: 500, color: C.espresso, lineHeight: 1.2, marginBottom: 4 }}>
        {card.title}
      </div>

      {/* Origin / process meta */}
      {(card.process || card.origin) && (
        <div style={{ fontFamily: F.sans, fontSize: 12, color: C.espressoLight, fontStyle: 'italic', marginBottom: 8 }}>
          {[card.process, card.origin].filter(Boolean).join(' · ')}
        </div>
      )}

      {/* Payload snippets */}
      {card.kind === 'bag' && (
        <div style={{ fontFamily: F.sans, fontSize: 11, color: C.espressoMid }}>
          {[pl.roaster as string, pl.variety as string, pl.roastLevel as string].filter(Boolean).join(' · ')}
        </div>
      )}

      {card.kind === 'recipe' && (
        <div style={{ fontFamily: F.mono, fontSize: 11, color: C.espressoMid }}>
          {[
            pl.dose ? `${pl.dose as number}g` : null,
            pl.ratio as string,
            pl.waterTemp ? `${pl.waterTemp as number}°C` : null,
            pl.clicks ? `${pl.clicks as number} clicks` : null,
          ].filter(Boolean).join(' · ')}
        </div>
      )}

      {card.kind === 'score' && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {(['brightness', 'body', 'sweetness', 'complexity', 'clean'] as const).map((axis) =>
            pl[axis] !== undefined ? (
              <div key={axis} style={{ textAlign: 'center' }}>
                <div style={{ fontFamily: F.sans, fontSize: 8, letterSpacing: '0.06em', color: C.espressoLight, textTransform: 'uppercase' }}>{axis.slice(0, 3)}</div>
                <div style={{ fontFamily: F.mono, fontSize: 12, color: C.terracotta }}>{pl[axis] as number}</div>
              </div>
            ) : null,
          )}
        </div>
      )}

      {/* Date */}
      <div style={{ fontFamily: F.sans, fontSize: 10, color: C.tanLight, marginTop: 10, textAlign: 'right' }}>
        {card.createdAt.slice(0, 10)}
      </div>
    </div>
  );
}

// ─── Filter chips ─────────────────────────────────────────────
const KIND_FILTERS: Array<{ id: Kind | ''; label: string }> = [
  { id: '', label: 'All' },
  { id: 'bag', label: 'Bags' },
  { id: 'recipe', label: 'Recipes' },
  { id: 'score', label: 'Scores' },
];

// ─── Main screen ─────────────────────────────────────────────
export function ExploreScreen({ initialFilters = {}, onBack }: ExploreScreenProps) {
  const [q, setQ] = useState(initialFilters.q ?? '');
  const [process, setProcess] = useState(initialFilters.process ?? '');
  const [origin, setOrigin] = useState(initialFilters.origin ?? '');
  const [kind, setKind] = useState<Kind | ''>(initialFilters.kind ?? '');
  const [items, setItems] = useState<ShareCard[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error' | 'offline'>('idle');
  const fetchId = useRef(0);

  const doFetch = useCallback(
    async (filters: ExploreFilters, cursor?: string) => {
      const id = ++fetchId.current;
      setStatus('loading');
      const result = await fetchExplore({ ...filters, cursor });
      if (id !== fetchId.current) return; // stale
      if ('offline' in result && result.offline) {
        setStatus(cursor ? 'error' : 'offline');
        return;
      }
      const res = result as { items: ShareCard[]; nextCursor?: string };
      setItems((prev) => (cursor ? [...prev, ...res.items] : res.items));
      setNextCursor(res.nextCursor);
      setStatus('idle');
    },
    [],
  );

  // Fetch on filter change (debounced for text search)
  useEffect(() => {
    const filters: ExploreFilters = {
      ...(q ? { q } : {}),
      ...(process ? { process } : {}),
      ...(origin ? { origin } : {}),
      ...(kind ? { kind } : {}),
    };
    const timer = setTimeout(() => { void doFetch(filters); }, q ? 350 : 0);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, process, origin, kind]);

  async function handleReport(shareId: string): Promise<boolean> {
    const res = await reportShare(shareId, 'inappropriate');
    return res.ok;
  }

  function loadMore() {
    const filters: ExploreFilters = {
      ...(q ? { q } : {}),
      ...(process ? { process } : {}),
      ...(origin ? { origin } : {}),
      ...(kind ? { kind } : {}),
    };
    void doFetch(filters, nextCursor);
  }

  const isLoading = status === 'loading';
  const isOffline = status === 'offline';
  const isEmpty = !isLoading && !isOffline && items.length === 0;

  return (
    <div style={{ minHeight: '100%', padding: '0 0 32px' }}>
      {/* Header */}
      <div style={{ padding: '16px 20px 12px' }}>
        <h1 style={{ fontFamily: F.serif, fontSize: 26, fontWeight: 600, color: C.espresso, lineHeight: 1.1, marginBottom: 4, fontStyle: 'italic' }}>
          Explore
        </h1>
        <p style={{ fontFamily: F.sans, fontSize: 12, color: C.espressoLight, lineHeight: 1.5 }}>
          Bags, recipes, and scores shared by the lot. community.
        </p>
      </div>

      {/* Search */}
      <div style={{ padding: '0 20px 12px' }}>
        <div style={{ position: 'relative' }}>
          <span style={{ position: 'absolute', top: '50%', left: 12, transform: 'translateY(-50%)', pointerEvents: 'none' }}>
            <SearchIcon />
          </span>
          <input
            type="search"
            placeholder="Search by name, origin, process…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search Explore"
            style={{
              width: '100%',
              background: C.creamDark,
              border: `1px solid ${C.tanLight}`,
              borderRadius: 8,
              color: C.espresso,
              fontFamily: F.sans,
              fontSize: 15,
              padding: '10px 12px 10px 34px',
              minHeight: 44,
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      {/* Kind filter chips */}
      <div style={{ padding: '0 20px 10px', display: 'flex', gap: 6, overflowX: 'auto' }}>
        {KIND_FILTERS.map((f) => (
          <Chip key={f.id} active={kind === f.id} onClick={() => setKind(f.id as Kind | '')}>
            {f.label}
          </Chip>
        ))}
      </div>

      {/* Process filter (shown when set) */}
      {process && (
        <div style={{ padding: '0 20px 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontFamily: F.sans, fontSize: 12, color: C.espressoMid }}>Process: <strong>{process}</strong></span>
          <button type="button" onClick={() => setProcess('')} style={{ background: 'none', border: 'none', fontFamily: F.sans, fontSize: 11, color: C.terracotta, cursor: 'pointer', padding: 0 }}>
            clear
          </button>
        </div>
      )}

      {/* Origin filter (shown when set) */}
      {origin && (
        <div style={{ padding: '0 20px 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontFamily: F.sans, fontSize: 12, color: C.espressoMid }}>Origin: <strong>{origin}</strong></span>
          <button type="button" onClick={() => setOrigin('')} style={{ background: 'none', border: 'none', fontFamily: F.sans, fontSize: 11, color: C.terracotta, cursor: 'pointer', padding: 0 }}>
            clear
          </button>
        </div>
      )}

      {/* Loading state */}
      {isLoading && items.length === 0 && (
        <div style={{ padding: '40px 20px', textAlign: 'center' }}>
          <span style={{ fontFamily: F.sans, fontSize: 13, color: C.espressoLight }}>Loading…</span>
        </div>
      )}

      {/* Offline state */}
      {isOffline && (
        <div style={{ padding: '40px 20px', textAlign: 'center' }}>
          <div style={{ fontFamily: F.serif, fontSize: 20, fontStyle: 'italic', color: C.espressoMid, marginBottom: 8 }}>
            You're offline
          </div>
          <p style={{ fontFamily: F.sans, fontSize: 13, color: C.espressoLight, lineHeight: 1.6 }}>
            Explore is available when connected. Your own bags and recipes are always here.
          </p>
        </div>
      )}

      {/* Empty state */}
      {isEmpty && (
        <div style={{ padding: '40px 20px', textAlign: 'center' }}>
          <div style={{ fontFamily: F.serif, fontSize: 20, fontStyle: 'italic', color: C.espressoMid, marginBottom: 8 }}>
            Nothing here yet
          </div>
          <p style={{ fontFamily: F.sans, fontSize: 13, color: C.espressoLight, lineHeight: 1.6 }}>
            {q || process || origin || kind
              ? 'No matches for those filters. Try clearing one.'
              : 'Be the first to share a bag or recipe with the community.'}
          </p>
        </div>
      )}

      {/* Cards */}
      {items.length > 0 && (
        <div style={{ padding: '4px 20px 0' }}>
          <span style={sectionLabel}>{items.length} {items.length === 1 ? 'share' : 'shares'}{isLoading ? ' · loading…' : ''}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {items.map((card) => (
              <ExploreCard key={card.id} card={card} onReport={handleReport} />
            ))}
          </div>

          {/* Load more */}
          {nextCursor && (
            <button
              type="button"
              onClick={loadMore}
              disabled={isLoading}
              style={{
                display: 'block',
                width: '100%',
                marginTop: 16,
                height: 44,
                borderRadius: 8,
                background: C.creamDark,
                border: `1px solid ${C.tanLight}`,
                color: C.espressoMid,
                fontFamily: F.sans,
                fontSize: 13,
                cursor: isLoading ? 'default' : 'pointer',
              }}
            >
              {isLoading ? 'Loading…' : 'Load more'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
