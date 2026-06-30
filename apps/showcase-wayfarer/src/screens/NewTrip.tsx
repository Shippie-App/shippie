import { useState, useEffect, useRef } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { CityRow } from '../db/schema.ts';
import {
  listCities,
  createTrip,
  addTripCity,
  genTripDays,
} from '../db/queries.ts';
import { CITIES_ATLAS } from '../data/cities-atlas.ts';

interface NewTripProps {
  db: ShippieLocalDb;
  onBack: () => void;
  onCreated: (tripId: string) => void;
}

/** ISO date string for today */
function today(): string {
  const d = new Date();
  return d.toISOString().slice(0, 10);
}

/** Add `days` to an ISO date string */
function addDays(iso: string, days: number): string {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Inclusive day count for a date range, or null if invalid. */
function tripLengthDays(from: string, to: string): number | null {
  if (!from || !to) return null;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (ms < 0) return null;
  return Math.round(ms / 86_400_000) + 1; // inclusive
}

/** Human-readable trip length label */
function tripLengthLabel(from: string, to: string): string | null {
  const days = tripLengthDays(from, to);
  if (days === null) return null;
  return days === 1 ? '1 day' : `${days} days`;
}

/** Quick-duration chips. `days` is added to the start date for the end date. */
const DURATION_PRESETS: { label: string; days: number }[] = [
  { label: 'Weekend', days: 2 },
  { label: '1 week', days: 6 },
  { label: '2 weeks', days: 13 },
];

/** An "other" city added manually — not from the user's guides */
interface OtherCity {
  id: string; // synthetic id prefixed with "other:"
  name: string;
  colour: string;
}

function cityColourFromName(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue}, 52%, 34%)`;
}

/** Search the atlas for suggestions. Returns up to 6 matches. */
function searchAtlas(query: string): string[] {
  if (!query.trim()) return [];
  const q = query.toLowerCase();
  return CITIES_ATLAS
    .filter((c) => c.name.toLowerCase().startsWith(q) || c.name.toLowerCase().includes(q))
    .slice(0, 6)
    .map((c) => c.name);
}

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: '.12em',
  textTransform: 'uppercase' as const,
  color: '#9a9590',
  fontWeight: 600,
  marginBottom: 8,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: '#fff',
  border: '1px solid #e2ddd8',
  borderRadius: 13,
  padding: '14px 16px',
  fontFamily: 'inherit',
  fontSize: 16,
  color: '#0e0e0e',
  outline: 'none',
  boxSizing: 'border-box',
  minWidth: 0,
  maxWidth: '100%',
};

// Native <input type="date"> on iOS ignores width and renders an intrinsic-width
// control that spills past the screen edge. Resetting the appearance forces it to
// honour the box; the field still opens the native picker on tap.
const dateInputStyle: React.CSSProperties = {
  ...inputStyle,
  display: 'block',
  WebkitAppearance: 'none',
  appearance: 'none',
};

export function NewTripScreen({ db, onBack, onCreated }: NewTripProps) {
  const todayStr = today();
  const [name, setName] = useState('');
  const [dateFrom, setDateFrom] = useState(todayStr);
  const [dateTo, setDateTo] = useState(addDays(todayStr, 6));
  const [cities, setCities] = useState<CityRow[]>([]);
  const [selectedCityIds, setSelectedCityIds] = useState<string[]>([]);

  // "+ other city" state
  const [otherCities, setOtherCities] = useState<OtherCity[]>([]);
  const [otherInput, setOtherInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const otherInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    listCities(db).then(setCities).catch(console.error);
  }, [db]);

  // Update suggestions when input changes
  useEffect(() => {
    if (otherInput.trim().length >= 1) {
      const results = searchAtlas(otherInput);
      setSuggestions(results);
      setShowSuggestions(results.length > 0);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, [otherInput]);

  const toggleCity = (id: string) => {
    setSelectedCityIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleOtherCity = (id: string) => {
    setSelectedCityIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const addOtherCity = (cityName: string) => {
    const trimmed = cityName.trim();
    if (!trimmed) return;
    // Prevent duplicates by name
    const alreadyInGuides = cities.some((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    const alreadyOther = otherCities.some((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    if (alreadyInGuides || alreadyOther) {
      // Still select it if it's a guide city
      if (alreadyInGuides) {
        const guideCity = cities.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
        if (guideCity && !selectedCityIds.includes(guideCity.id)) {
          setSelectedCityIds((prev) => [...prev, guideCity.id]);
        }
      }
      setOtherInput('');
      setShowSuggestions(false);
      return;
    }
    const newCity: OtherCity = {
      id: `other:${trimmed}`,
      name: trimmed,
      colour: cityColourFromName(trimmed),
    };
    setOtherCities((prev) => [...prev, newCity]);
    setSelectedCityIds((prev) => [...prev, newCity.id]);
    setOtherInput('');
    setShowSuggestions(false);
  };

  const handleDateFromChange = (val: string) => {
    setDateFrom(val);
    // Snap To if it's now before From
    if (val && dateTo && dateTo < val) {
      setDateTo(val);
    }
  };

  const handleDateToChange = (val: string) => {
    // Snap To to From if user picks a date before From
    if (val && dateFrom && val < dateFrom) {
      setDateTo(dateFrom);
    } else {
      setDateTo(val);
    }
  };

  const lengthLabel = tripLengthLabel(dateFrom, dateTo);

  const canCreate = name.trim().length > 0 && selectedCityIds.length > 0;

  const handleCreate = async () => {
    if (!canCreate) return;
    const trip = await createTrip(db, {
      name: name.trim(),
      date_from: dateFrom || null,
      date_to: dateTo || null,
      share_code: null,
      traveller_count: 1,
      home_currency: null,
    });
    // Build combined ordered list: guide cities first, then other cities, in selection order.
    let sortOrder = 0;
    for (const cid of selectedCityIds) {
      const guideCity = cities.find((c) => c.id === cid);
      if (guideCity) {
        await addTripCity(db, {
          trip_id: trip.id,
          city_id: guideCity.id,
          city_name: guideCity.name,
          city_colour: guideCity.colour,
          sort_order: sortOrder++,
        });
        continue;
      }
      const otherCity = otherCities.find((c) => c.id === cid);
      if (otherCity) {
        // Other cities use a synthetic city_id so TripDetail can show them.
        await addTripCity(db, {
          trip_id: trip.id,
          city_id: otherCity.id,
          city_name: otherCity.name,
          city_colour: otherCity.colour,
          sort_order: sortOrder++,
        });
      }
    }
    // Generate days
    await genTripDays(db, trip.id, dateFrom || '2026-01-01', dateTo || '2026-01-01');
    onCreated(trip.id);
  };

  return (
    <div style={{ padding: '16px 22px 60px' }}>
      {/* Back */}
      <button
        onClick={onBack}
        style={{
          background: '#fff',
          border: '1px solid #e2ddd8',
          borderRadius: 999,
          color: '#0e0e0e',
          fontFamily: 'inherit',
          fontSize: 13,
          fontWeight: 600,
          padding: '8px 14px',
          cursor: 'pointer',
        }}
      >
        ← Trips
      </button>

      <div
        style={{
          fontFamily: "'DM Serif Display', serif",
          fontStyle: 'italic',
          fontSize: 38,
          color: '#0e0e0e',
          lineHeight: 1,
          marginTop: 20,
        }}
      >
        Plan a new trip
      </div>

      {/* Trip name */}
      <div style={{ marginTop: 28 }}>
        <div style={labelStyle}>Trip name</div>
        <input
          data-testid="trip-name-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Japan & Thailand"
          style={inputStyle}
        />
      </div>

      {/* From / To — stacked full-width so the native date control can never
          overflow the screen edge on mobile (the iOS date box ignores width
          when laid out side-by-side). appearance:none keeps it inside the box. */}
      <div
        data-testid="date-row"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          marginTop: 20,
        }}
      >
        <div>
          <div style={labelStyle}>From</div>
          <input
            data-testid="trip-from-input"
            type="date"
            value={dateFrom}
            onChange={(e) => handleDateFromChange(e.target.value)}
            style={dateInputStyle}
          />
        </div>
        <div>
          <div style={labelStyle}>To</div>
          <input
            data-testid="trip-to-input"
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => handleDateToChange(e.target.value)}
            style={dateInputStyle}
          />
        </div>
      </div>

      {/* Quick durations — tap to set the end date relative to the start */}
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        {DURATION_PRESETS.map((preset) => {
          const active = !!lengthLabel && tripLengthDays(dateFrom, dateTo) === preset.days + 1;
          return (
            <button
              key={preset.label}
              data-testid={`duration-preset-${preset.days}`}
              onClick={() => setDateTo(addDays(dateFrom, preset.days))}
              style={{
                background: active ? '#c47a0a' : '#fff',
                color: active ? '#fff' : '#6b6661',
                border: active ? 'none' : '1px solid #e2ddd8',
                borderRadius: 999,
                padding: '8px 14px',
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                fontFamily: 'inherit',
                cursor: 'pointer',
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Trip length */}
      {lengthLabel && (
        <div
          data-testid="trip-length-label"
          style={{
            marginTop: 10,
            fontSize: 13,
            color: '#c47a0a',
            fontWeight: 600,
          }}
        >
          {lengthLabel}
        </div>
      )}

      {/* City chips — from guides */}
      <div style={{ marginTop: 22 }}>
        <div style={labelStyle}>Cities from your guides</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9 }}>
          {cities.map((city) => {
            const active = selectedCityIds.includes(city.id);
            return (
              <button
                key={city.id}
                data-testid={`city-chip-${city.id}`}
                data-active={active}
                onClick={() => toggleCity(city.id)}
                style={
                  active
                    ? {
                        background: city.colour,
                        color: '#fff',
                        border: `2px solid ${city.colour}`,
                        borderRadius: 999,
                        padding: '9px 16px',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }
                    : {
                        background: '#fff',
                        color: '#6b6661',
                        border: '1px solid #e2ddd8',
                        borderRadius: 999,
                        padding: '9px 16px',
                        fontSize: 13,
                        fontWeight: 500,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }
                }
              >
                {active ? `✓ ${city.name}` : city.name}
              </button>
            );
          })}

          {/* Other-city chips */}
          {otherCities.map((city) => {
            const active = selectedCityIds.includes(city.id);
            return (
              <button
                key={city.id}
                data-testid={`city-chip-${city.id}`}
                data-active={active}
                onClick={() => toggleOtherCity(city.id)}
                style={
                  active
                    ? {
                        background: city.colour,
                        color: '#fff',
                        border: `2px solid ${city.colour}`,
                        borderRadius: 999,
                        padding: '9px 16px',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }
                    : {
                        background: '#fff',
                        color: '#6b6661',
                        border: '1px solid #e2ddd8',
                        borderRadius: 999,
                        padding: '9px 16px',
                        fontSize: 13,
                        fontWeight: 500,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }
                }
              >
                {active ? `✓ ${city.name}` : city.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* + Add another city */}
      <div style={{ marginTop: 16, position: 'relative' }}>
        <div style={labelStyle}>Add another city</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
            <input
              ref={otherInputRef}
              data-testid="other-city-input"
              value={otherInput}
              onChange={(e) => setOtherInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (suggestions.length > 0) {
                    addOtherCity(suggestions[0]!);
                  } else if (otherInput.trim()) {
                    addOtherCity(otherInput);
                  }
                }
                if (e.key === 'Escape') {
                  setShowSuggestions(false);
                }
              }}
              onFocus={() => {
                if (suggestions.length > 0) setShowSuggestions(true);
              }}
              onBlur={() => {
                // Small delay so click on suggestion fires first
                setTimeout(() => setShowSuggestions(false), 150);
              }}
              placeholder="e.g. Kyoto"
              style={{ ...inputStyle, fontSize: 15 }}
              autoComplete="off"
            />
            {/* Atlas suggestions dropdown */}
            {showSuggestions && suggestions.length > 0 && (
              <div
                data-testid="city-suggestions"
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  left: 0,
                  right: 0,
                  background: '#fff',
                  border: '1px solid #e2ddd8',
                  borderRadius: 10,
                  overflow: 'hidden',
                  zIndex: 20,
                  boxShadow: '0 4px 16px rgba(0,0,0,0.08)',
                }}
              >
                {suggestions.map((s) => (
                  <button
                    key={s}
                    data-testid={`suggestion-${s}`}
                    onMouseDown={(e) => {
                      e.preventDefault(); // prevent blur-before-click
                      addOtherCity(s);
                    }}
                    style={{
                      display: 'block',
                      width: '100%',
                      background: 'none',
                      border: 'none',
                      borderBottom: '1px solid #e2ddd8',
                      padding: '11px 16px',
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      fontSize: 14,
                      color: '#0e0e0e',
                      cursor: 'pointer',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            data-testid="add-other-city-btn"
            onClick={() => {
              if (suggestions.length > 0) {
                addOtherCity(suggestions[0]!);
              } else if (otherInput.trim()) {
                addOtherCity(otherInput);
              }
            }}
            disabled={!otherInput.trim()}
            style={{
              background: otherInput.trim() ? '#0e0e0e' : '#e2ddd8',
              color: otherInput.trim() ? '#fff' : '#9a9590',
              border: 'none',
              borderRadius: 13,
              padding: '0 18px',
              fontSize: 13,
              fontWeight: 700,
              fontFamily: 'inherit',
              cursor: otherInput.trim() ? 'pointer' : 'default',
              minHeight: 44,
              flexShrink: 0,
              transition: 'background 0.15s',
            }}
          >
            Add
          </button>
        </div>
      </div>

      {/* Create */}
      <div style={{ marginTop: 32 }}>
        <button
          data-testid="create-trip-btn"
          onClick={() => handleCreate().catch(console.error)}
          disabled={!canCreate}
          style={{
            width: '100%',
            background: '#c47a0a',
            color: '#fff',
            border: 'none',
            borderRadius: 14,
            padding: 16,
            fontSize: 15,
            fontWeight: 700,
            fontFamily: 'inherit',
            cursor: canCreate ? 'pointer' : 'default',
            opacity: canCreate ? 1 : 0.4,
          }}
        >
          Create trip
        </button>
      </div>

      {!canCreate && (
        <div
          data-testid="create-trip-hint"
          style={{
            fontSize: 13,
            color: '#9a9590',
            textAlign: 'center',
            marginTop: 10,
            lineHeight: 1.4,
          }}
        >
          Add a trip name and pick at least one city to continue.
        </div>
      )}
    </div>
  );
}
