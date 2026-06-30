import { useState, useEffect, useCallback } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { SaveRow, TripRow, TripDayRow } from '../db/schema.ts';
import {
  listSaves,
  removeSave,
  setSaveTrip,
  addItineraryItem,
  listTrips,
  listTripDays,
} from '../db/queries.ts';
import { Pill } from '../components/Pill.tsx';
import { FilterChip } from '../components/FilterChip.tsx';
import { BottomSheet } from '../components/BottomSheet.tsx';
import { Toast, useToast } from '../components/Toast.tsx';

interface SavedScreenProps {
  db: ShippieLocalDb;
  onCreateTrip?: () => void;
  onExplore?: () => void;
  onOpenCity?: (cityId: string) => void;
  /** Bumped by identity-sync reconciler; triggers a saves re-query. */
  dataRevision?: number;
}

type FilterValue = 'all' | 'place' | 'food' | 'tip' | string; // last form = city name

type SheetStep =
  | { step: 'trip'; save: SaveRow }
  | { step: 'day'; save: SaveRow; trip: TripRow; days: TripDayRow[] };

// Map the design's filter labels to DB categories
function categoryGroup(cat: string): string {
  const c = cat.toLowerCase();
  if (c === 'food') return 'food';
  if (c === 'tip') return 'tip';
  return 'place'; // place, experience, neighbourhood all map to "Places"
}

export function SavedScreen({ db, onCreateTrip, onExplore, onOpenCity, dataRevision }: SavedScreenProps) {
  const [saves, setSaves] = useState<SaveRow[]>([]);
  const [filter, setFilter] = useState<FilterValue>('all');
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [sheet, setSheet] = useState<SheetStep | null>(null);
  const { toast, showToast, dismissToast } = useToast();

  const reload = useCallback(async () => {
    const [s, t] = await Promise.all([listSaves(db), listTrips(db)]);
    setSaves(s);
    setTrips(t);
  }, [db]);

  useEffect(() => { reload().catch(console.error); }, [reload, dataRevision]);

  // --- Filter chips ---
  const cityNames = [...new Set(saves.map((s) => s.city_name))];

  const chipDefs: Array<{ key: FilterValue; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'place', label: 'Places' },
    { key: 'food', label: 'Food' },
    { key: 'tip', label: 'Tips' },
    ...cityNames.map((n) => ({ key: n as FilterValue, label: n })),
  ];

  // --- Filtered items ---
  const filtered = saves.filter((s) => {
    if (filter === 'all') return true;
    if (filter === 'place') return categoryGroup(s.category) === 'place';
    if (filter === 'food') return s.category === 'food';
    if (filter === 'tip') return s.category === 'tip';
    return s.city_name === filter; // city filter
  });

  // --- Actions ---
  const handleRemove = async (save: SaveRow) => {
    await removeSave(db, save.id);
    showToast('Removed');
    await reload();
  };

  const handleAddToTrip = (save: SaveRow) => {
    setSheet({ step: 'trip', save });
  };

  const handleTripSelect = async (trip: TripRow, save: SaveRow) => {
    const days = await listTripDays(db, trip.id);
    setSheet({ step: 'day', save, trip, days });
  };

  const handleDaySelect = async (day: TripDayRow, save: SaveRow, trip: TripRow) => {
    await addItineraryItem(db, {
      trip_id: trip.id,
      day_id: day.id,
      save_id: save.id,
      time_of_day: null,
      category: save.category,
      name: save.name,
      note: save.note ?? null,
      from_save: 1,
      sort_order: null,
    });
    await setSaveTrip(db, save.id, trip.id);
    setSheet(null);
    showToast(`Added to ${trip.name} ✓`);
    await reload();
  };

  const headerText = saves.length === 0
    ? ''
    : `${saves.length} save${saves.length !== 1 ? 's' : ''} across ${cityNames.length} cit${cityNames.length !== 1 ? 'ies' : 'y'}`;

  return (
    <div>
      {/* Header */}
      <div style={{ padding: '26px 22px 4px' }}>
        <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 34, color: '#0e0e0e', lineHeight: 1 }}>
          Saved
        </div>
        {headerText ? (
          <div style={{ fontSize: 14, color: '#9a9590', marginTop: 6 }}>{headerText}</div>
        ) : null}
      </div>

      {/* Filter chips */}
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', padding: '16px 22px 8px' }}>
        {chipDefs.map((ch) => (
          <FilterChip
            key={ch.key}
            label={ch.label}
            active={filter === ch.key}
            onClick={() => setFilter(ch.key)}
          />
        ))}
      </div>

      {/* Empty state */}
      {saves.length === 0 && (
        <div style={{ padding: '60px 40px', textAlign: 'center' }}>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 24, color: '#0e0e0e' }}>
            Nothing saved yet.
          </div>
          <div style={{ fontSize: 14, color: '#9a9590', marginTop: 8, lineHeight: 1.5 }}>
            Head to Explore and bookmark things that catch your eye.
          </div>
          {onExplore ? (
            <button
              onClick={onExplore}
              style={{ marginTop: 18, background: '#0e0e0e', border: 'none', borderRadius: 999, color: '#fff', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, padding: '10px 18px', cursor: 'pointer' }}
            >
              Explore places
            </button>
          ) : null}
        </div>
      )}

      {/* Save cards */}
      <div style={{ padding: '8px 22px 0', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {filtered.map((save) => {
          const typeLabel = (
            { place: 'Place', food: 'Food', tip: 'Tip', experience: 'Experience', neighbourhood: 'Neighbourhood' } as Record<string, string>
          )[save.category] ?? save.category;

          return (
            <div
              key={save.id}
              style={{ display: 'flex', background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14, overflow: 'hidden' }}
            >
              {/* Left accent bar — city colour */}
              <div style={{ width: 4, alignSelf: 'stretch', background: save.city_colour, flex: '0 0 auto' }} />
              <div style={{ flex: 1, padding: '15px 16px' }}>
                <div style={{ fontSize: 10, letterSpacing: '.13em', textTransform: 'uppercase', color: '#9a9590', fontWeight: 600 }}>
                  {typeLabel}
                </div>
                <div style={{ fontSize: 17, fontWeight: 700, color: '#0e0e0e', marginTop: 3 }}>
                  {save.name}
                </div>
                {save.note ? (
                  <div style={{ fontSize: 13, color: '#6b6661', marginTop: 5, lineHeight: 1.4 }}>
                    {save.note}
                  </div>
                ) : null}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 }}>
                  {onOpenCity && save.city_id ? (
                    <button
                      onClick={() => onOpenCity(save.city_id!)}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}
                      aria-label={`Open ${save.city_name} guide`}
                    >
                      <Pill label={save.city_name} colour={save.city_colour} />
                    </button>
                  ) : (
                    <Pill label={save.city_name} colour={save.city_colour} />
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    {onOpenCity && save.city_id ? (
                      <button
                        onClick={() => onOpenCity(save.city_id!)}
                        style={{ background: 'none', border: 'none', fontFamily: 'inherit', fontSize: 12, color: save.city_colour, cursor: 'pointer', padding: 0, fontWeight: 700 }}
                      >
                        Explore
                      </button>
                    ) : null}
                    <button
                      onClick={() => handleRemove(save).catch(console.error)}
                      style={{ background: 'none', border: 'none', fontFamily: 'inherit', fontSize: 12, color: '#9a9590', cursor: 'pointer', padding: 0 }}
                    >
                      Remove
                    </button>
                    <button
                      onClick={() => handleAddToTrip(save)}
                      style={{ background: '#c47a0a', border: 'none', borderRadius: 999, fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: '#fff', cursor: 'pointer', padding: '7px 14px' }}
                    >
                      Add to trip
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ height: 104 }} />

      {/* Bottom sheet — Add to trip */}
      <BottomSheet open={!!sheet} onClose={() => setSheet(null)}>
        {sheet?.step === 'trip' && (
          <>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 26, color: '#0e0e0e' }}>
              Add to which trip?
            </div>
            <div style={{ fontSize: 13, color: '#9a9590', marginTop: 5, marginBottom: 18 }}>
              {sheet.save.name}
            </div>
            {trips.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '16px 0' }}>
                <div style={{ fontSize: 14, color: '#9a9590', lineHeight: 1.45 }}>
                  No trips yet. Start one and this save can go straight onto the plan.
                </div>
                {onCreateTrip ? (
                  <button
                    onClick={() => {
                      setSheet(null);
                      onCreateTrip();
                    }}
                    style={{ marginTop: 14, background: '#0e0e0e', border: 'none', borderRadius: 999, color: '#fff', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, padding: '10px 18px', cursor: 'pointer' }}
                  >
                    Create a trip
                  </button>
                ) : null}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {trips.map((trip) => (
                  <button
                    key={trip.id}
                    onClick={() => handleTripSelect(trip, sheet.save).catch(console.error)}
                    style={{ textAlign: 'left', background: '#fff', border: '1px solid #e2ddd8', borderRadius: 14, padding: '15px 16px', cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 21, color: '#0e0e0e' }}>
                      {trip.name}
                    </div>
                    {(trip.date_from || trip.date_to) ? (
                      <div style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#9a9590', marginTop: 4 }}>
                        {[trip.date_from, trip.date_to].filter(Boolean).join(' – ')}
                      </div>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {sheet?.step === 'day' && (
          <>
            <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 26, color: '#0e0e0e' }}>
              Which day?
            </div>
            <div style={{ fontSize: 13, color: '#9a9590', marginTop: 5, marginBottom: 18 }}>
              {sheet.trip.name}
            </div>
            {sheet.days.length === 0 ? (
              <div style={{ fontSize: 14, color: '#9a9590', textAlign: 'center', padding: '16px 0' }}>
                No days yet. Add days to this trip first.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {sheet.days.map((day) => (
                  <button
                    key={day.id}
                    onClick={() => handleDaySelect(day, sheet.save, sheet.trip).catch(console.error)}
                    style={{ background: '#fff', border: '1px solid #e2ddd8', borderRadius: 13, padding: '12px 16px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0e0e0e' }}>
                      Day {day.day_number}
                    </div>
                    {day.date ? (
                      <div style={{ fontSize: 11, color: '#9a9590', marginTop: 2 }}>{day.date}</div>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </BottomSheet>

      {/* Toast */}
      {toast && <Toast message={toast} onDismiss={dismissToast} />}
    </div>
  );
}
