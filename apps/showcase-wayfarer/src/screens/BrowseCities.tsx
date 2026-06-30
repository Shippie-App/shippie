import { useState } from 'react';
import type { PassportRow } from '../db/schema.ts';
import type { AtlasCity } from '../data/cities-atlas.ts';
import { CITIES_ATLAS, searchAtlas } from '../data/cities-atlas.ts';
import { FilterChip } from '../components/FilterChip.tsx';

type Region = AtlasCity['region'];

const ALL_REGIONS: Region[] = [
  'Europe',
  'Asia',
  'Africa',
  'Middle East',
  'North America',
  'Latin America',
  'Oceania',
];

interface BrowseCitiesProps {
  passport: PassportRow | null;
  onBack: () => void;
  onCitySelected: (city: AtlasCity) => void;
}

export function BrowseCitiesScreen({ onBack, onCitySelected }: BrowseCitiesProps) {
  const [query, setQuery] = useState('');
  const [activeRegion, setActiveRegion] = useState<Region | null>(null);

  // Compute filtered list
  let filtered: AtlasCity[];
  if (query.trim()) {
    filtered = searchAtlas(query.trim());
    if (activeRegion) filtered = filtered.filter((c) => c.region === activeRegion);
  } else {
    filtered = activeRegion
      ? CITIES_ATLAS.filter((c) => c.region === activeRegion)
      : [...CITIES_ATLAS];
    // Alphabetical when no search
    filtered = filtered.slice().sort((a, b) => a.name.localeCompare(b.name));
  }

  const handleCityTap = (city: AtlasCity) => {
    // The parent (App) drives the full-screen generation overlay and clears it
    // on both success and failure, so we don't keep a duplicate local overlay
    // here — doing so left a stuck overlay when generation failed offline.
    onCitySelected(city);
  };

  return (
    <div style={{ minHeight: '100vh', background: '#f0ede8', fontFamily: "'DM Sans', sans-serif" }}>
      {/* Back header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '14px 22px',
        borderBottom: '1px solid #e2ddd8',
        minHeight: 44,
      }}>
        <button
          onClick={onBack}
          aria-label="Back to Explore"
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '0', minHeight: 44, minWidth: 44,
            fontFamily: 'inherit',
          }}
        >
          <span style={{ color: '#c47a0a', fontSize: 18, lineHeight: 1 }}>←</span>
          <span style={{
            fontFamily: "'DM Serif Display', serif",
            fontStyle: 'italic',
            fontSize: 20,
            color: '#0e0e0e',
            lineHeight: 1,
          }}>
            Explore
          </span>
        </button>
      </div>

      {/* Search field */}
      <div style={{ padding: '14px 22px 0' }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search cities…"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            background: 'none',
            border: 'none',
            borderBottom: '1px solid #e2ddd8',
            padding: '8px 0',
            fontSize: 15,
            color: '#0e0e0e',
            outline: 'none',
            fontFamily: 'inherit',
          }}
        />
      </div>

      {/* Region filter chips */}
      <div style={{
        display: 'flex', gap: 8,
        overflowX: 'auto', padding: '12px 22px',
        WebkitOverflowScrolling: 'touch' as 'touch',
        scrollSnapType: 'x mandatory',
      }}>
        <FilterChip
          label="All"
          active={activeRegion === null}
          onClick={() => setActiveRegion(null)}
        />
        {ALL_REGIONS.map((r) => (
          <FilterChip
            key={r}
            label={r}
            active={activeRegion === r}
            onClick={() => setActiveRegion(activeRegion === r ? null : r)}
          />
        ))}
      </div>

      {/* Count */}
      <div style={{ padding: '0 22px 12px', fontSize: 12, color: '#9a9590' }}>
        {filtered.length} cities
      </div>

      {/* 2-column city tile grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 12,
        padding: '0 22px',
        paddingBottom: 48,
      }}>
        {filtered.map((city) => (
          <button
            key={`${city.name}-${city.country}`}
            onClick={() => handleCityTap(city)}
            style={{
              background: city.colour,
              borderRadius: 16,
              padding: '20px 16px 18px',
              minHeight: 108,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              cursor: 'pointer',
              border: 'none',
              textAlign: 'left',
              fontFamily: 'inherit',
            }}
          >
            <div style={{
              fontFamily: "'DM Serif Display', serif",
              fontStyle: 'italic',
              fontSize: 22,
              lineHeight: 1.1,
              color: '#fff',
            }}>
              {city.name}
            </div>
            <div style={{
              fontSize: 10,
              letterSpacing: '.16em',
              textTransform: 'uppercase',
              color: 'rgba(255,255,255,.82)',
              marginTop: 6,
            }}>
              {city.country}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
