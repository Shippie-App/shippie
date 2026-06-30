import { useState, useEffect, useRef } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { CityRow, PassportRow } from '../db/schema.ts';
import { listCities } from '../db/queries.ts';
import { getOrGenerateGuide } from '../lib/guide.ts';
import { canShowVisaForPassport, readCachedGuide } from '../lib/guide-cache.ts';
import { BoardingPassCard } from '../components/BoardingPassCard.tsx';
import { GeneratingOverlay } from '../components/GeneratingOverlay.tsx';
import { Toast, useToast } from '../components/Toast.tsx';
import { CITIES_ATLAS, nearestCities, searchAtlas } from '../data/cities-atlas.ts';
import type { AtlasCity } from '../data/cities-atlas.ts';

// Well-known cities subset for Discover rotation (major capitals + famous cities)
const WELL_KNOWN_SLUGS = [
  'Tokyo', 'Bangkok', 'Lisbon', 'Amsterdam', 'Reykjavik', 'Mexico City',
  'Hanoi', 'Porto', 'Oaxaca', 'Paris', 'Barcelona', 'New York',
  'London', 'Rome', 'Berlin', 'Madrid', 'Vienna', 'Prague',
  'Singapore', 'Seoul', 'Istanbul', 'Dubai', 'Sydney', 'Buenos Aires',
  'Rio de Janeiro', 'Cape Town', 'Nairobi', 'Mumbai', 'Shanghai', 'Beijing',
  'San Francisco', 'Miami', 'Kyoto', 'Marrakech', 'Bogotá', 'Lima',
  'Athens', 'Budapest', 'Stockholm', 'Copenhagen',
];
const wellKnownCities = CITIES_ATLAS.filter((c) => WELL_KNOWN_SLUGS.includes(c.name));

interface ExploreProps {
  db: ShippieLocalDb;
  onNavigateCity: (cityId: string) => void;
  onOpenPassport: () => void;
  passport: PassportRow | null;
  onOpenBrowse: () => void;
  /** Bumped by identity-sync reconciler; triggers a city-list re-query. */
  dataRevision?: number;
}

type NearState = 'idle' | 'loading' | 'denied' | 'cities';

export function Explore({ db, onNavigateCity, onOpenPassport, passport, onOpenBrowse, dataRevision }: ExploreProps) {
  const [cities, setCities] = useState<CityRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [generatingCityName, setGeneratingCityName] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<AtlasCity[]>([]);
  const [nearState, setNearState] = useState<NearState>('idle');
  const [nearCities, setNearCities] = useState<AtlasCity[]>([]);
  const { toast, showToast, dismissToast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listCities(db).then(setCities).catch(console.error);
  }, [db, dataRevision]);

  // Day-of-year discover rotation
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
  const offset = wellKnownCities.length > 0 ? dayOfYear % wellKnownCities.length : 0;
  const doubled = [...wellKnownCities, ...wellKnownCities];
  const discoverCities = doubled.slice(offset, offset + 6);

  // Update suggestions as user types
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) { setSuggestions([]); return; }
    setSuggestions(searchAtlas(q).slice(0, 6));
  }, [searchQuery]);

  const generateCity = async (citySpec: { name: string; country: string; colour: string }) => {
    if (!passport?.nationality_code) {
      onOpenPassport();
      showToast('Set your passport first so visa notes are correct.');
      return;
    }
    setGeneratingCityName(citySpec.name);
    try {
      const preferences = passport?.preferences
        ? passport.preferences.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const result = await getOrGenerateGuide(db, citySpec, passport.nationality_code, preferences);
      if (result.ok && result.city.id) {
        onNavigateCity(result.city.id);
        setCities(await listCities(db));
      } else if (!result.ok) {
        if (result.reason === 'offline') {
          showToast(`You're offline — connect to generate ${citySpec.name}.`);
        } else {
          showToast("Couldn't write that guide just now — try again.");
        }
      }
    } finally {
      setGeneratingCityName(null);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setSuggestions([]);
    const [city, ...rest] = q.split(',').map((s) => s.trim());
    const name = city ?? q;
    // Resolve country + colour from the atlas on an exact name match, so a bare
    // "Marrakech" becomes Morocco + its tile colour rather than "Unknown".
    const cand = searchAtlas(name)[0];
    const match = cand && cand.name.toLowerCase() === name.toLowerCase() ? cand : undefined;
    const country = rest.join(', ') || match?.country || 'Unknown';
    await generateCity({ name: match?.name ?? name, country, colour: match?.colour ?? '#6b6661' });
    setSearchQuery('');
  };

  const handleSuggestionTap = async (city: AtlasCity) => {
    setSuggestions([]);
    setSearchQuery('');
    await generateCity({ name: city.name, country: city.country, colour: city.colour });
  };

  const handleDiscoverTap = async (d: AtlasCity) => {
    if (generatingCityName) return;
    await generateCity({ name: d.name, country: d.country, colour: d.colour });
  };

  const handleFindNearMe = () => {
    if (!navigator.geolocation) {
      setNearState('denied');
      return;
    }
    setNearState('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nearest = nearestCities(pos.coords.latitude, pos.coords.longitude, 6);
        setNearCities(nearest);
        setNearState('cities');
      },
      () => {
        setNearState('denied');
      },
    );
  };

  const isGenerating = generatingCityName !== null;

  return (
    <div style={{ position: 'relative' }}>
      {/* Full-screen generation overlay */}
      {isGenerating && generatingCityName && <GeneratingOverlay cityName={generatingCityName} />}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '24px 22px 0' }}>
        <div>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 36, color: '#0e0e0e', lineHeight: 1 }}>
            wayfarer.
          </div>
          <div style={{ fontSize: 13, color: '#9a9590', marginTop: 5 }}>
            The version a friend would tell you.
          </div>
        </div>
        <button
          onClick={onOpenPassport}
          style={{
            display: 'flex', alignItems: 'center', gap: 7,
            background: '#fff', border: '1px solid #e2ddd8',
            borderRadius: 999, padding: '7px 12px',
            cursor: 'pointer', fontFamily: 'inherit', marginTop: 4,
          }}
        >
          <span style={{ fontSize: 16 }}>{passport?.flag ?? '🌍'}</span>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#0e0e0e' }}>
            {passport?.nationality_name ?? 'Set passport'}
          </span>
        </button>
      </div>

      {/* Search card */}
      <div style={{ padding: '18px 22px 4px', position: 'relative' }}>
        <form onSubmit={handleSearch}>
          <div style={{
            background: '#fff', border: '1px solid #e2ddd8',
            borderRadius: 18, padding: 20,
            boxShadow: '0 12px 26px -20px rgba(0,0,0,.4)',
          }}>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 27, color: '#0e0e0e', lineHeight: 1.1 }}>
              Where are you headed?
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 15, borderTop: '1px solid #f0ede8', paddingTop: 15 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#c47a0a', flex: '0 0 auto' }} />
              <>
                <input
                  ref={inputRef}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onBlur={() => { setTimeout(() => setSuggestions([]), 150); }}
                  placeholder="Search a city — Tokyo, Lisbon, anywhere"
                  style={{
                    flex: 1, background: 'none', border: 'none',
                    fontSize: 14, color: '#9a9590', outline: 'none',
                    fontFamily: 'inherit',
                  }}
                />
                <button
                  type="submit"
                  style={{
                    marginLeft: 'auto',
                    width: 32, height: 32, borderRadius: '50%',
                    background: '#c47a0a', border: 'none',
                    color: '#fff', fontSize: 16, fontWeight: 700,
                    cursor: 'pointer', display: 'flex',
                    alignItems: 'center', justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  →
                </button>
              </>
            </div>
          </div>
        </form>

        {/* Autocomplete suggestions dropdown */}
        {suggestions.length > 0 && (
          <div style={{
            position: 'absolute',
            top: '100%', left: 22, right: 22,
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 12,
            boxShadow: '0 8px 24px -8px rgba(0,0,0,.18)',
            zIndex: 8,
            overflow: 'hidden',
            marginTop: -12,
          }}>
            {suggestions.map((city) => (
              <div
                key={`${city.name}-${city.country}`}
                onMouseDown={() => { handleSuggestionTap(city).catch(console.error); }}
                style={{
                  padding: '0 16px',
                  minHeight: 44,
                  display: 'flex', alignItems: 'center',
                  cursor: 'pointer',
                  borderBottom: '1px solid #f0ede8',
                  fontSize: 14,
                  color: '#0e0e0e',
                  gap: 6,
                }}
              >
                <span style={{
                  width: 8, height: 8, borderRadius: '50%',
                  background: city.colour, flexShrink: 0,
                }} />
                <span>{city.name}</span>
                <span style={{ color: '#9a9590', fontSize: 12 }}>· {city.country}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Featured guides */}
      {cities.length > 0 && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '26px 22px 14px' }}>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 21, color: '#0e0e0e', whiteSpace: 'nowrap' }}>
              Featured guides
            </div>
            <div style={{ flex: 1, height: 1, background: '#e2ddd8' }} />
            <div style={{ fontSize: 12, color: '#9a9590' }}>{cities.length} cities</div>
          </div>
          <div data-wf-carousel="" style={{ display: 'flex', gap: 14, overflowX: 'auto', padding: '2px 22px 6px', paddingRight: 48, scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch' as 'touch' }}>
            {cities.map((city) => {
              const cached = readCachedGuide(city.guide_json);
              const guide = cached?.guide;
              const essentials = guide?.essentials as Record<string, string> | undefined;
              const visa = canShowVisaForPassport(cached, passport?.nationality_code)
                ? (guide?.visa as Record<string, string> | undefined)
                : undefined;
              const water = essentials?.water?.toLowerCase().includes('tap') ? 'Tap OK' : 'Bottled';
              return (
                <BoardingPassCard
                  key={city.id}
                  name={city.name}
                  country={city.country}
                  tagline={city.tagline ?? (guide?.tagline as string) ?? ''}
                  cityColour={city.colour}
                  stats={[
                    { label: 'Temp', value: essentials?.temp_range ?? '—' },
                    { label: 'Visa', value: visa?.duration ?? '—' },
                    { label: 'Water', value: water },
                  ]}
                  onClick={() => onNavigateCity(city.id)}
                />
              );
            })}
          </div>
        </>
      )}

      {/* Discover */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '26px 22px 14px' }}>
        <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 21, color: '#0e0e0e', whiteSpace: 'nowrap' }}>
          Discover
        </div>
        <div style={{ flex: 1, height: 1, background: '#e2ddd8' }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, padding: '0 22px' }}>
        {discoverCities.map((d) => {
          const isLoading = generatingCityName === d.name;
          const isDisabled = generatingCityName !== null && generatingCityName !== d.name;
          return (
            <div
              key={`${d.name}-${d.country}`}
              onClick={() => { handleDiscoverTap(d).catch(console.error); }}
              style={{
                background: d.colour, borderRadius: 16,
                padding: '20px 16px 18px', minHeight: 108,
                display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
                cursor: isDisabled ? 'not-allowed' : 'pointer',
                opacity: isDisabled ? 0.5 : 1,
                transition: 'opacity 0.2s',
              }}
            >
              {isLoading ? (
                <>
                  <div style={{
                    fontFamily: "'DM Sans', sans-serif",
                    fontSize: 13, color: 'rgba(255,255,255,.9)',
                    lineHeight: 1.4,
                    animation: 'wf-pulse 1.2s ease-in-out infinite',
                  }}>
                    Finding the local version…
                  </div>
                  <div style={{ fontSize: 10, letterSpacing: '.16em', textTransform: 'uppercase', color: 'rgba(255,255,255,.6)', marginTop: 8 }}>
                    {d.country}
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 29, lineHeight: 1, color: '#fff' }}>
                    {d.name}
                  </div>
                  <div style={{ fontSize: 10, letterSpacing: '.16em', textTransform: 'uppercase', color: 'rgba(255,255,255,.82)', marginTop: 8 }}>
                    {d.country}
                  </div>
                </>
              )}
            </div>
          );
        })}

        {/* Browse all cities entry tile */}
        <div
          onClick={onOpenBrowse}
          style={{
            background: 'transparent',
            border: '1px dashed #e2ddd8',
            borderRadius: 16,
            padding: '20px 16px 18px',
            minHeight: 108,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'flex-start',
            cursor: 'pointer',
            gridColumn: 'span 2',
          }}
        >
          <div style={{ fontSize: 14, color: '#c47a0a', fontWeight: 600 }}>
            Browse all cities →
          </div>
          <div style={{ fontSize: 12, color: '#9a9590', marginTop: 4 }}>
            {CITIES_ATLAS.length} destinations worldwide
          </div>
        </div>
      </div>

      {/* Near you section */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '26px 22px 14px' }}>
        <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 21, color: '#0e0e0e', whiteSpace: 'nowrap' }}>
          Near you
        </div>
        <div style={{ flex: 1, height: 1, background: '#e2ddd8' }} />
      </div>

      <div style={{ padding: '0 22px' }}>
        {nearState === 'idle' && (
          <button
            onClick={handleFindNearMe}
            style={{
              background: '#c47a0a',
              color: '#fff',
              border: 'none',
              borderRadius: 12,
              padding: '13px 20px',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit',
              minHeight: 44,
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            Find cities near me
          </button>
        )}

        {nearState === 'loading' && (
          <div style={{ fontSize: 13, color: '#9a9590', padding: '8px 0' }}>
            Finding your location…
          </div>
        )}

        {nearState === 'denied' && (
          <div style={{ fontSize: 13, color: '#9a9590', padding: '8px 0' }}>
            Location unavailable
          </div>
        )}

        {nearState === 'cities' && nearCities.length > 0 && (
          <div style={{
            display: 'flex', gap: 12,
            overflowX: 'auto',
            WebkitOverflowScrolling: 'touch' as 'touch',
            paddingBottom: 4,
          }}>
            {nearCities.map((city) => (
              <div
                key={`${city.name}-${city.country}`}
                onClick={() => { handleDiscoverTap(city).catch(console.error); }}
                style={{
                  background: city.colour,
                  borderRadius: 14,
                  padding: '16px 14px 14px',
                  minWidth: 130, minHeight: 90,
                  display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
                  cursor: 'pointer',
                  flex: '0 0 auto',
                  opacity: generatingCityName !== null && generatingCityName !== city.name ? 0.5 : 1,
                  transition: 'opacity 0.2s',
                }}
              >
                <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 20, lineHeight: 1, color: '#fff' }}>
                  {city.name}
                </div>
                <div style={{ fontSize: 10, letterSpacing: '.14em', textTransform: 'uppercase', color: 'rgba(255,255,255,.82)', marginTop: 6 }}>
                  {city.country}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ height: 104 }} />

      {/* Toast */}
      {toast && <Toast message={toast} onDismiss={dismissToast} />}
    </div>
  );
}
