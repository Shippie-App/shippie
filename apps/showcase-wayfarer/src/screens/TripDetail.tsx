import { useState, useEffect, useCallback } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { TripRow, TripCityRow, TripDayRow, ItineraryItemRow, SaveRow, ExpenseRow } from '../db/schema.ts';
import {
  getTrip,
  listTripCities,
  listTripDays,
  listDayItems,
  listSaves,
  addItineraryItem,
  reorderItems,
  setSaveTrip,
  listTripExpenses,
  setTripShareCode,
  setTripTravellers,
  parseTripTravellers,
  getCity,
} from '../db/queries.ts';
import { generateShareCode } from '../lib/shareCode.ts';
import { newId } from '../lib/id.ts';
import { formatDateRange, tripCountdown } from '../lib/dates.ts';
import { cityCurrencyCode } from '../lib/rates.ts';
import { readCachedGuide } from '../lib/guide-cache.ts';
import { useSharedTrip } from '../sync/useSharedTrip.ts';
import { BottomSheet } from '../components/BottomSheet.tsx';
import { Toast, useToast } from '../components/Toast.tsx';
import { Expenses } from '../components/Expenses.tsx';

interface TripDetailProps {
  db: ShippieLocalDb;
  tripId: string;
  onBack: () => void;
  onOpenCity?: (cityId: string) => void;
  onShareTrip?: (tripId: string, tripName: string, shareCode: string) => void;
  /** Reports live relay peer count up to the host (Share screen "N travellers"). */
  onPeerCount?: (count: number) => void;
}

type SheetStep =
  | { kind: 'addFromSaves'; dayId: string; dayN: number }
  | { kind: 'addNote'; dayId: string; dayN: number }
  | { kind: 'expenses' };

/** ISO "2026-09-14" → "14 Sep" (the design's day-date style); pass-through on miss. */
function formatDayDate(date: string): string {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00` : date);
  if (isNaN(d.getTime())) return date;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Derive stats from loaded data
function calcStats(
  days: TripDayRow[],
  dayItems: Map<string, ItineraryItemRow[]>,
  tripCities: TripCityRow[],
  allSaves: SaveRow[],
): { statDays: number; statItems: number; statUnplanned: number } {
  const statDays = days.length;
  let statItems = 0;
  for (const items of dayItems.values()) statItems += items.length;

  const tripCityIds = new Set(tripCities.map((tc) => tc.city_id));
  const tripCityNames = new Set(tripCities.map((tc) => tc.city_name));
  const statUnplanned = allSaves.filter((s) => {
    const inTrip =
      (s.city_id && tripCityIds.has(s.city_id)) || tripCityNames.has(s.city_name);
    return inTrip && !s.in_trip_id;
  }).length;

  return { statDays, statItems, statUnplanned };
}

export function TripDetailScreen({ db, tripId, onBack, onOpenCity, onShareTrip, onPeerCount }: TripDetailProps) {
  const [trip, setTrip] = useState<TripRow | null>(null);
  const [tripCities, setTripCities] = useState<TripCityRow[]>([]);
  const [days, setDays] = useState<TripDayRow[]>([]);
  const [dayItems, setDayItems] = useState<Map<string, ItineraryItemRow[]>>(new Map());
  const [allSaves, setAllSaves] = useState<SaveRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  /** ISO currency code for the first city in this trip (derived from guide essentials.currency). */
  const [tripCityCurrency, setTripCityCurrency] = useState<string | undefined>(undefined);
  const [sheet, setSheet] = useState<SheetStep | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteTime, setNoteTime] = useState('');
  const [travellerInput, setTravellerInput] = useState('');
  const [selfName, setSelfName] = useState(() => {
    if (typeof window === 'undefined') return 'You';
    return window.localStorage.getItem('wayfarer:split-name') || 'You';
  });
  // For drag reorder: track the drag source
  const [dragSrc, setDragSrc] = useState<{ dayId: string; index: number } | null>(null);
  const { toast, showToast, dismissToast } = useToast();

  const reload = useCallback(async () => {
    const [t, tc, s] = await Promise.all([
      getTrip(db, tripId),
      listTripCities(db, tripId),
      listSaves(db),
    ]);
    if (!t) return;
    setTrip(t);
    setTripCities(tc);
    setAllSaves(s);
    const exp = await listTripExpenses(db, tripId);
    setExpenses(exp);
    const d = await listTripDays(db, tripId);
    setDays(d);
    const itemsMap = new Map<string, ItineraryItemRow[]>();
    for (const day of d) {
      itemsMap.set(day.id, await listDayItems(db, day.id));
    }
    setDayItems(itemsMap);

    // Derive the trip's city currency from the first city's guide essentials.
    // This becomes the smart default currency for new expenses.
    const firstCity = tc[0];
    if (firstCity) {
      const cityRow = await getCity(db, firstCity.city_id);
      if (cityRow?.guide_json) {
        try {
          const guide = readCachedGuide(cityRow.guide_json)?.guide;
          const essentialsCurrency = guide?.essentials?.currency;
          setTripCityCurrency(cityCurrencyCode(firstCity.city_name, essentialsCurrency));
        } catch {
          setTripCityCurrency(cityCurrencyCode(firstCity.city_name));
        }
      } else {
        setTripCityCurrency(cityCurrencyCode(firstCity.city_name));
      }
    }
  }, [db, tripId]);

  useEffect(() => {
    reload().catch(console.error);
  }, [reload]);

  // --- Live sync: bind the shared doc + relay + projector when the trip is shared ---
  const shared = useSharedTrip({
    db,
    trip,
    onReconciled: () => { reload().catch(console.error); },
  });

  // Thread the relay peer count up to the host (Share screen "N travellers").
  useEffect(() => {
    onPeerCount?.(shared.peerCount);
  }, [shared.peerCount, onPeerCount]);

  if (!trip) {
    return (
      <div style={{ padding: 22, fontFamily: "'DM Sans', sans-serif", color: '#9a9590' }}>
        Loading…
      </div>
    );
  }

  const dateLabel = formatDateRange(trip.date_from, trip.date_to);
  const countdown = tripCountdown(trip.date_from, trip.date_to, Date.now());

  const { statDays, statItems, statUnplanned } = calcStats(days, dayItems, tripCities, allSaves);

  // Saves filtered to this trip's cities (for the "From saves" sheet tab)
  const tripCityIds = new Set(tripCities.map((tc) => tc.city_id));
  const tripCityNames = new Set(tripCities.map((tc) => tc.city_name));
  const tripSaves = allSaves.filter(
    (s) =>
      // Only saves for this trip's cities that haven't already been placed.
      !s.in_trip_id &&
      ((s.city_id && tripCityIds.has(s.city_id)) || tripCityNames.has(s.city_name)),
  );

  /**
   * Write an itinerary item. When the trip is shared, the write goes through
   * the Y.Doc and the projector is the single DB writer (avoids double-insert
   * + propagates to peers). Solo trips keep the direct-insert path unchanged.
   */
  const writeItem = async (
    data: Omit<ItineraryItemRow, 'id' | 'created_at' | 'updated_at'>,
  ): Promise<void> => {
    if (shared.shared) {
      const now = new Date().toISOString();
      const row: ItineraryItemRow = { id: newId('item'), ...data, created_at: now, updated_at: now };
      shared.applyItem(row); // projector inserts into local-db + relays to peers
    } else {
      await addItineraryItem(db, data);
    }
  };

  // --- Sheet handlers ---
  const handleAddFromSave = async (dayId: string, save: SaveRow) => {
    const existingItems = dayItems.get(dayId) ?? [];
    await writeItem({
      trip_id: tripId,
      day_id: dayId,
      save_id: save.id,
      time_of_day: null,
      category: save.category,
      name: save.name,
      note: save.note ?? null,
      from_save: 1,
      sort_order: existingItems.length,
    });
    // Mark the save as placed so it leaves the Unplanned count + the From-saves list.
    await setSaveTrip(db, save.id, tripId);
    setSheet(null);
    showToast(`Added ${save.name} ✓`);
    await reload();
  };

  const handleAddNote = async (dayId: string) => {
    if (!noteText.trim()) return;
    const existingItems = dayItems.get(dayId) ?? [];
    await writeItem({
      trip_id: tripId,
      day_id: dayId,
      save_id: null,
      time_of_day: noteTime || null,
      category: 'note',
      name: noteText.trim(),
      note: null,
      from_save: 0,
      sort_order: existingItems.length,
    });
    setNoteText('');
    setNoteTime('');
    setSheet(null);
    showToast('Note added ✓');
    await reload();
  };

  // --- Travellers (drives expense split) ---
  const travellers = parseTripTravellers(trip);
  const firstExplorableCity = tripCities.find((tc) => !tc.city_id.startsWith('other:'));

  const updateSelfName = (value: string) => {
    const next = value.trimStart().slice(0, 24);
    setSelfName(next);
    if (typeof window !== 'undefined') {
      if (next.trim()) window.localStorage.setItem('wayfarer:split-name', next.trim());
      else window.localStorage.removeItem('wayfarer:split-name');
    }
  };

  const handleAddTraveller = async () => {
    const name = travellerInput.trim();
    if (!name) return;
    // De-dupe (case-insensitive) and never allow a literal "You".
    if (name.toLowerCase() === 'you' || travellers.some((t) => t.toLowerCase() === name.toLowerCase())) {
      setTravellerInput('');
      return;
    }
    await setTripTravellers(db, tripId, [...travellers, name]);
    setTravellerInput('');
    await reload();
  };

  const handleRemoveTraveller = async (name: string) => {
    await setTripTravellers(db, tripId, travellers.filter((t) => t !== name));
    await reload();
  };

  // --- Drag-reorder helpers ---
  const handleDragStart = (dayId: string, index: number) => {
    setDragSrc({ dayId, index });
  };

  const handleDrop = async (dayId: string, targetIndex: number) => {
    if (!dragSrc || dragSrc.dayId !== dayId) return;
    const items = [...(dayItems.get(dayId) ?? [])];
    const [moved] = items.splice(dragSrc.index, 1);
    if (!moved) return;
    items.splice(targetIndex, 0, moved);
    const updates = items.map((it, i) => ({ id: it.id, sort_order: i }));
    await reorderItems(db, updates);
    setDragSrc(null);
    await reload();
  };

  const sheetDay = sheet && sheet.kind !== 'expenses' ? (days.find((d) => d.id === sheet.dayId) ?? null) : null;

  return (
    <div>
      {/* Hero */}
      <div style={{ padding: '16px 22px 6px' }}>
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
            fontSize: 44,
            lineHeight: 1,
            color: '#0e0e0e',
            marginTop: 18,
          }}
        >
          {trip.name}
        </div>

        {dateLabel ? (
          <div
            style={{
              fontSize: 11,
              letterSpacing: '.13em',
              textTransform: 'uppercase',
              color: '#9a9590',
              marginTop: 8,
              fontWeight: 600,
            }}
          >
            {dateLabel}
          </div>
        ) : null}

        {countdown && (
          <div
            data-testid="trip-detail-countdown"
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: countdown.imminent ? '#c47a0a' : '#9a9590',
              marginTop: 4,
              letterSpacing: '.04em',
            }}
          >
            {countdown.label}
          </div>
        )}

        {/* City pills */}
        {tripCities.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              marginTop: 12,
              flexWrap: 'wrap',
            }}
          >
            {tripCities.map((tc) => {
              const clickable = !!onOpenCity && !tc.city_id.startsWith('other:');
              const Tag = clickable ? 'button' : 'span';
              return (
                <Tag
                  key={tc.id}
                  onClick={clickable ? () => onOpenCity?.(tc.city_id) : undefined}
                  style={{
                    display: 'inline-block',
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: tc.city_colour,
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '.01em',
                    border: 'none',
                    fontFamily: 'inherit',
                    cursor: clickable ? 'pointer' : 'default',
                  }}
                  aria-label={clickable ? `Open ${tc.city_name} guide` : undefined}
                >
                  {tc.city_name}
                </Tag>
              );
            })}
          </div>
        )}

        {/* Stats grid */}
        <div
          style={{
            display: 'flex',
            gap: 18,
            marginTop: 18,
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 14,
            padding: '14px 18px',
          }}
        >
          <div style={{ flex: 1 }}>
            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontStyle: 'italic',
                fontSize: 24,
                color: '#0e0e0e',
                lineHeight: 1,
              }}
            >
              {statDays}
            </div>
            <div
              style={{
                fontSize: 10,
                letterSpacing: '.1em',
                textTransform: 'uppercase',
                color: '#9a9590',
                marginTop: 3,
              }}
            >
              Days
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontStyle: 'italic',
                fontSize: 24,
                color: '#0e0e0e',
                lineHeight: 1,
              }}
            >
              {statItems}
            </div>
            <div
              style={{
                fontSize: 10,
                letterSpacing: '.1em',
                textTransform: 'uppercase',
                color: '#9a9590',
                marginTop: 3,
              }}
            >
              Items
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontStyle: 'italic',
                fontSize: 24,
                color: '#c47a0a',
                lineHeight: 1,
              }}
            >
              {statUnplanned}
            </div>
            <div
              style={{
                fontSize: 10,
                letterSpacing: '.1em',
                textTransform: 'uppercase',
                color: '#9a9590',
                marginTop: 3,
              }}
            >
              Unplanned
            </div>
          </div>
        </div>

        {/* Share trip — generates/persists code then pushes Share screen */}
        <button
          data-testid="share-trip-btn"
          onClick={() => {
            if (!onShareTrip) return;
            (async () => {
              let code = trip.share_code ?? null;
              if (!code) {
                code = generateShareCode(new Set());
                await setTripShareCode(db, tripId, code);
                setTrip((prev) => prev ? { ...prev, share_code: code } : prev);
              }
              onShareTrip(tripId, trip.name, code);
            })().catch(console.error);
          }}
          style={{
            width: '100%',
            marginTop: 12,
            background: '#0e0e0e',
            border: 'none',
            borderRadius: 14,
            color: '#fff',
            fontFamily: 'inherit',
            fontSize: 14,
            fontWeight: 600,
            padding: 14,
            cursor: 'pointer',
          }}
        >
          Share trip
        </button>
      </div>

      {/* Day timeline */}
      <div style={{ padding: '18px 22px 110px' }}>
        {days.map((day) => {
          const items = dayItems.get(day.id) ?? [];
          // Find which city this day belongs to — use city_name from day row
          const dayCity = tripCities.find((tc) => tc.city_name === day.city_name);
          const cityColour = dayCity?.city_colour ?? tripCities[0]?.city_colour ?? '#9a9590';

          return (
            <div key={day.id} style={{ marginBottom: 26 }}>
              {/* Day header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 10,
                  marginBottom: 13,
                }}
              >
                <div
                  data-testid={`day-header-${day.day_number}`}
                  style={{
                    fontFamily: "'DM Serif Display', serif",
                    fontStyle: 'italic',
                    fontSize: 24,
                    color: '#0e0e0e',
                  }}
                >
                  Day {day.day_number}
                </div>
                {day.date ? (
                  <div style={{ fontSize: 12, color: '#9a9590' }}>{formatDayDate(day.date)}</div>
                ) : null}
                {day.city_name ? (
                  <button
                    onClick={dayCity && onOpenCity && !dayCity.city_id.startsWith('other:') ? () => onOpenCity(dayCity.city_id) : undefined}
                    disabled={!dayCity || !onOpenCity || dayCity.city_id.startsWith('other:')}
                    style={{
                      display: 'inline-block',
                      padding: '2px 9px',
                      borderRadius: 999,
                      background: cityColour,
                      color: '#fff',
                      fontSize: 10,
                      fontWeight: 600,
                      letterSpacing: '.03em',
                      border: 'none',
                      fontFamily: 'inherit',
                      cursor: dayCity && onOpenCity && !dayCity.city_id.startsWith('other:') ? 'pointer' : 'default',
                    }}
                    aria-label={dayCity && onOpenCity ? `Open ${day.city_name} guide` : undefined}
                  >
                    {day.city_name}
                  </button>
                ) : null}
                {(() => {
                  const homeCurrency = trip.home_currency ?? 'GBP';
                  const symbol =
                    homeCurrency === 'GBP' ? '£' :
                    homeCurrency === 'USD' ? '$' :
                    homeCurrency === 'EUR' ? '€' :
                    homeCurrency;
                  if (!day.date) return null;
                  const dayExpenses = expenses.filter((e) => e.created_at.startsWith(day.date!));
                  if (dayExpenses.length === 0) return null;
                  const dayTotal = dayExpenses.reduce((sum, e) => sum + (e.amount_home ?? 0), 0);
                  return (
                    <div
                      data-testid={`day-spend-${day.day_number}`}
                      style={{ fontSize: 11, color: '#9a9590', marginLeft: 'auto' }}
                    >
                      {symbol}{dayTotal.toFixed(2)} today
                    </div>
                  );
                })()}
              </div>

              {/* Items */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {items.map((item, index) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => handleDragStart(day.id, index)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDrop(day.id, index).catch(console.error)}
                    data-testid={`item-${item.id}`}
                    style={{
                      display: 'flex',
                      gap: 12,
                      background: '#fff',
                      border: '1px solid #e2ddd8',
                      borderRadius: 13,
                      padding: '13px 14px',
                      cursor: 'grab',
                    }}
                  >
                    {/* Time chip */}
                    <div
                      style={{
                        background: '#0e0e0e',
                        color: '#fff',
                        fontSize: 10,
                        fontWeight: 700,
                        letterSpacing: '.05em',
                        padding: '5px 7px',
                        borderRadius: 7,
                        minWidth: 38,
                        textAlign: 'center',
                        height: 'fit-content',
                        flex: '0 0 auto',
                      }}
                    >
                      {item.time_of_day ?? '—'}
                    </div>

                    <div style={{ flex: 1 }}>
                      {item.category ? (
                        <div
                          style={{
                            fontSize: 10,
                            letterSpacing: '.12em',
                            textTransform: 'uppercase',
                            color: '#9a9590',
                            fontWeight: 600,
                          }}
                        >
                          {item.category}
                        </div>
                      ) : null}
                      <div
                        style={{
                          fontSize: 15,
                          fontWeight: 700,
                          color: '#0e0e0e',
                          marginTop: 2,
                        }}
                      >
                        {item.name}
                      </div>
                      {item.note ? (
                        <div
                          style={{
                            fontSize: 13,
                            color: '#6b6661',
                            marginTop: 4,
                            lineHeight: 1.4,
                          }}
                        >
                          {item.note}
                        </div>
                      ) : null}
                    </div>

                    {/* Amber dot — from_save */}
                    <div
                      data-testid={item.from_save === 1 ? 'from-save-dot' : undefined}
                      style={{
                        display: item.from_save === 1 ? 'block' : 'none',
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: '#c47a0a',
                        flex: '0 0 auto',
                        marginTop: 6,
                      }}
                    />
                  </div>
                ))}

                {/* Add from saves CTA */}
                <button
                  data-testid={`add-to-day-${day.id}`}
                  onClick={() => setSheet({ kind: 'addFromSaves', dayId: day.id, dayN: day.day_number })}
                  style={{
                    textAlign: 'left',
                    background: 'transparent',
                    border: '1px dashed #cfc8c0',
                    borderRadius: 13,
                    padding: '12px 14px',
                    fontFamily: 'inherit',
                    fontSize: 13,
                    color: '#9a9590',
                    cursor: 'pointer',
                  }}
                >
                  + Add from saves or type a note
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Expenses FAB */}
      <button
        data-testid="expenses-fab"
        onClick={() => setSheet({ kind: 'expenses' })}
        style={{
          position: 'absolute',
          bottom: 90,
          right: 22,
          width: 52,
          height: 52,
          borderRadius: '50%',
          background: '#c47a0a',
          color: '#fff',
          border: 'none',
          fontFamily: "'DM Serif Display', serif",
          fontStyle: 'italic',
          fontSize: 22,
          cursor: 'pointer',
          zIndex: 6,
          boxShadow: '0 4px 16px rgba(196,122,10,.35)',
        }}
      >
        £
      </button>

      {/* Bottom sheet */}
      <BottomSheet open={!!sheet} onClose={() => setSheet(null)}>
        {sheet?.kind === 'addFromSaves' && (
          <>
            {/* Tab row */}
            <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
              <button
                data-testid="sheet-tab-saves"
                onClick={() =>
                  setSheet({ kind: 'addFromSaves', dayId: sheet.dayId, dayN: sheet.dayN })
                }
                style={{
                  background: '#0e0e0e',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 999,
                  padding: '7px 14px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                From saves
              </button>
              <button
                data-testid="sheet-tab-note"
                onClick={() =>
                  setSheet({ kind: 'addNote', dayId: sheet.dayId, dayN: sheet.dayN })
                }
                style={{
                  background: '#fff',
                  color: '#6b6661',
                  border: '1px solid #e2ddd8',
                  borderRadius: 999,
                  padding: '7px 14px',
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                Add note
              </button>
            </div>

            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontStyle: 'italic',
                fontSize: 26,
                color: '#0e0e0e',
              }}
            >
              Pull from your saves
            </div>
            <div
              style={{
                fontSize: 13,
                color: '#9a9590',
                marginTop: 5,
                marginBottom: 18,
              }}
            >
              Adding to Day {sheet.dayN}
            </div>

            {tripSaves.length === 0 ? (
              <div
                style={{
                  fontSize: 14,
                  color: '#9a9590',
                  textAlign: 'center',
                  padding: '16px 0',
                }}
              >
                <div>No saves yet for this trip's cities.</div>
                {firstExplorableCity && onOpenCity ? (
                  <button
                    onClick={() => {
                      setSheet(null);
                      onOpenCity(firstExplorableCity.city_id);
                    }}
                    style={{ marginTop: 14, background: '#0e0e0e', border: 'none', borderRadius: 999, color: '#fff', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, padding: '10px 18px', cursor: 'pointer' }}
                  >
                    Explore {firstExplorableCity.city_name}
                  </button>
                ) : null}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {tripSaves.map((save) => (
                  <button
                    key={save.id}
                    data-testid={`save-item-${save.id}`}
                    onClick={() =>
                      handleAddFromSave(sheet.dayId, save).catch(console.error)
                    }
                    style={{
                      textAlign: 'left',
                      background: '#fff',
                      border: '1px solid #e2ddd8',
                      borderRadius: 14,
                      padding: '14px 16px',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div
                        style={{ fontSize: 15, fontWeight: 700, color: '#0e0e0e' }}
                      >
                        {save.name}
                      </div>
                      {save.note ? (
                        <div
                          style={{ fontSize: 12, color: '#6b6661', marginTop: 3 }}
                        >
                          {save.note}
                        </div>
                      ) : null}
                    </div>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: save.city_colour,
                        color: '#fff',
                        fontSize: 11,
                        fontWeight: 600,
                        letterSpacing: '.01em',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {save.city_name}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {sheet?.kind === 'addNote' && (
          <>
            {/* Tab row */}
            <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
              <button
                data-testid="sheet-tab-saves"
                onClick={() =>
                  setSheet({ kind: 'addFromSaves', dayId: sheet.dayId, dayN: sheet.dayN })
                }
                style={{
                  background: '#fff',
                  color: '#6b6661',
                  border: '1px solid #e2ddd8',
                  borderRadius: 999,
                  padding: '7px 14px',
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                From saves
              </button>
              <button
                data-testid="sheet-tab-note"
                onClick={() =>
                  setSheet({ kind: 'addNote', dayId: sheet.dayId, dayN: sheet.dayN })
                }
                style={{
                  background: '#0e0e0e',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 999,
                  padding: '7px 14px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                Add note
              </button>
            </div>

            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontStyle: 'italic',
                fontSize: 26,
                color: '#0e0e0e',
                marginBottom: 18,
              }}
            >
              Add note
            </div>

            <div style={{ marginBottom: 12 }}>
              <div
                style={{
                  fontSize: 11,
                  letterSpacing: '.12em',
                  textTransform: 'uppercase',
                  color: '#9a9590',
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                Time (optional)
              </div>
              <input
                data-testid="note-time-input"
                value={noteTime}
                onChange={(e) => setNoteTime(e.target.value)}
                placeholder="09:00"
                style={{
                  width: '100%',
                  background: '#fff',
                  border: '1px solid #e2ddd8',
                  borderRadius: 13,
                  padding: '12px 14px',
                  fontFamily: 'inherit',
                  fontSize: 15,
                  color: '#0e0e0e',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ marginBottom: 16 }}>
              <div
                style={{
                  fontSize: 11,
                  letterSpacing: '.12em',
                  textTransform: 'uppercase',
                  color: '#9a9590',
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                Note
              </div>
              <textarea
                data-testid="note-text-input"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Something to remember…"
                rows={3}
                style={{
                  width: '100%',
                  background: '#fff',
                  border: '1px solid #e2ddd8',
                  borderRadius: 13,
                  padding: '12px 14px',
                  fontFamily: 'inherit',
                  fontSize: 15,
                  color: '#0e0e0e',
                  outline: 'none',
                  resize: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <button
              data-testid="add-note-submit"
              onClick={() => handleAddNote(sheet.dayId).catch(console.error)}
              style={{
                width: '100%',
                background: '#0e0e0e',
                color: '#fff',
                border: 'none',
                borderRadius: 13,
                padding: 14,
                fontFamily: 'inherit',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Add to Day {sheetDay?.day_number ?? ''}
            </button>
          </>
        )}
        {sheet?.kind === 'expenses' && (
          <>
            {/* Who's on this trip — names become the split options below */}
            <div style={{ marginBottom: 20 }}>
              <div
                style={{
                  fontSize: 11,
                  letterSpacing: '.12em',
                  textTransform: 'uppercase',
                  color: '#9a9590',
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                Your split name
              </div>
              <input
                data-testid="self-split-name-input"
                value={selfName}
                onChange={(e) => updateSelfName(e.target.value)}
                placeholder="You"
                style={{
                  width: '100%',
                  background: '#fff',
                  border: '1px solid #e2ddd8',
                  borderRadius: 13,
                  padding: '12px 14px',
                  fontFamily: 'inherit',
                  fontSize: 15,
                  color: '#0e0e0e',
                  outline: 'none',
                  boxSizing: 'border-box',
                  marginBottom: 14,
                }}
              />
              <div
                style={{
                  fontSize: 11,
                  letterSpacing: '.12em',
                  textTransform: 'uppercase',
                  color: '#9a9590',
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                Who's on this trip
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
                {/* You — always present, not removable */}
                <span
                  style={{
                    background: '#0e0e0e', color: '#fff', borderRadius: 999,
                    padding: '8px 14px', fontSize: 13, fontWeight: 600,
                  }}
                >
                  {selfName.trim() || 'You'}
                </span>
                {travellers.map((name) => (
                  <span
                    key={name}
                    data-testid={`traveller-chip-${name.toLowerCase()}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 7,
                      background: '#fff', border: '1px solid #e2ddd8', borderRadius: 999,
                      padding: '8px 10px 8px 14px', fontSize: 13, fontWeight: 600, color: '#0e0e0e',
                    }}
                  >
                    {name}
                    <button
                      data-testid={`remove-traveller-${name.toLowerCase()}`}
                      onClick={() => handleRemoveTraveller(name).catch(console.error)}
                      aria-label={`Remove ${name}`}
                      style={{
                        background: '#f0ede8', border: 'none', borderRadius: '50%',
                        width: 20, height: 20, lineHeight: '18px', color: '#9a9590',
                        cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, padding: 0,
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  data-testid="traveller-name-input"
                  value={travellerInput}
                  onChange={(e) => setTravellerInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddTraveller().catch(console.error); } }}
                  placeholder="Add a travel partner…"
                  style={{
                    flex: 1, minWidth: 0, background: '#fff', border: '1px solid #e2ddd8',
                    borderRadius: 13, padding: '12px 14px', fontFamily: 'inherit',
                    fontSize: 15, color: '#0e0e0e', outline: 'none', boxSizing: 'border-box',
                  }}
                />
                <button
                  data-testid="add-traveller-btn"
                  onClick={() => handleAddTraveller().catch(console.error)}
                  disabled={!travellerInput.trim()}
                  style={{
                    background: travellerInput.trim() ? '#0e0e0e' : '#e2ddd8',
                    color: travellerInput.trim() ? '#fff' : '#9a9590',
                    border: 'none', borderRadius: 13, padding: '0 18px',
                    fontSize: 13, fontWeight: 700, fontFamily: 'inherit',
                    cursor: travellerInput.trim() ? 'pointer' : 'default',
                    minHeight: 44, flexShrink: 0,
                  }}
                >
                  Add
                </button>
              </div>
            </div>

            <Expenses
              db={db}
              trip={trip}
              days={days}
              travellers={travellers}
              meLabel={selfName.trim() || 'You'}
              onExpenseAdded={() => reload().catch(console.error)}
              onSharedExpense={shared.shared
                ? (row) => { shared.applyExpenseToDoc(row); reload().catch(console.error); }
                : undefined}
              tripCityCurrency={tripCityCurrency}
            />
          </>
        )}
      </BottomSheet>

      {toast && <Toast message={toast} onDismiss={dismissToast} />}
    </div>
  );
}
