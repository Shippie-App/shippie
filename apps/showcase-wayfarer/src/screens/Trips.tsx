import { useState, useEffect, useCallback } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type { TripRow, TripCityRow, SaveRow } from '../db/schema.ts';
import {
  listTrips,
  listTripCities,
  listTripDays,
  listDayItems,
  listSaves,
} from '../db/queries.ts';
import { JournalCard } from '../components/JournalCard.tsx';
import { BottomSheet } from '../components/BottomSheet.tsx';
import { formatDateRange, tripCountdown } from '../lib/dates.ts';

interface TripsScreenProps {
  db: ShippieLocalDb;
  onOpenTrip: (tripId: string) => void;
  onOpenNewTrip: () => void;
  /**
   * Join by 6-word code. Receives the canonical (` · `-separated) code. The
   * host binds the doc + projector; on first sync the projector materialises
   * the local trip and the host navigates into it. Returns whether a join was
   * initiated (false = empty code).
   */
  onJoinByCode?: (canonicalCode: string) => void;
  /** Bumped by identity-sync reconciler; triggers a trip-list re-query. */
  dataRevision?: number;
}

interface TripStats {
  days: number;
  planned: number;
  unplanned: number;
}

async function deriveTripStats(
  db: ShippieLocalDb,
  trip: TripRow,
  tripCities: TripCityRow[],
  allSaves: SaveRow[],
): Promise<TripStats> {
  const days = await listTripDays(db, trip.id);
  let planned = 0;
  for (const day of days) {
    const items = await listDayItems(db, day.id);
    planned += items.length;
  }

  // Unplanned: saves whose city_id is in this trip's cities AND in_trip_id is null
  const tripCityIds = new Set(tripCities.map((tc) => tc.city_id));
  const tripCityNames = new Set(tripCities.map((tc) => tc.city_name));
  const unplanned = allSaves.filter((s) => {
    const inTrip = (s.city_id && tripCityIds.has(s.city_id)) ||
      tripCityNames.has(s.city_name);
    return inTrip && !s.in_trip_id;
  }).length;

  return { days: days.length, planned, unplanned };
}

interface TripVM {
  trip: TripRow;
  cities: TripCityRow[];
  stats: TripStats;
}

export function TripsScreen({ db, onOpenTrip, onOpenNewTrip, onJoinByCode, dataRevision }: TripsScreenProps) {
  const [tripVMs, setTripVMs] = useState<TripVM[]>([]);
  const [showJoinSheet, setShowJoinSheet] = useState(false);
  const [joinCode, setJoinCode] = useState('');

  const reload = useCallback(async () => {
    const [trips, allSaves] = await Promise.all([listTrips(db), listSaves(db)]);
    const vms: TripVM[] = [];
    for (const trip of trips) {
      const cities = await listTripCities(db, trip.id);
      const stats = await deriveTripStats(db, trip, cities, allSaves);
      vms.push({ trip, cities, stats });
    }
    setTripVMs(vms);
  }, [db]);

  useEffect(() => {
    reload().catch(console.error);
  }, [reload, dataRevision]);

  return (
    <div>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          padding: '26px 22px 4px',
        }}
      >
        <div
          style={{
            fontFamily: "'DM Serif Display', serif",
            fontStyle: 'italic',
            fontSize: 34,
            color: '#0e0e0e',
            lineHeight: 1,
          }}
        >
          Trips
        </div>
        {/* "Join a trip" — opens Join bottom-sheet */}
        <button
          data-testid="join-trip-btn"
          onClick={() => { setJoinCode(''); setShowJoinSheet(true); }}
          style={{
            background: 'none',
            border: 'none',
            fontFamily: 'inherit',
            fontSize: 13,
            fontWeight: 600,
            color: '#c47a0a',
            cursor: 'pointer',
            padding: 0,
          }}
        >
          Join a trip
        </button>
      </div>

      {/* Trip cards */}
      <div style={{ padding: '18px 22px 0', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {tripVMs.map(({ trip, cities, stats }) => {
          const dateLabel = formatDateRange(trip.date_from, trip.date_to);
          const countdown = tripCountdown(trip.date_from, trip.date_to, Date.now());

          return (
            <JournalCard
              key={trip.id}
              name={trip.name}
              dateLabel={dateLabel}
              cities={cities.map((tc) => ({ name: tc.city_name, colour: tc.city_colour }))}
              statDays={stats.days}
              statPlanned={stats.planned}
              statUnplanned={stats.unplanned}
              onClick={() => onOpenTrip(trip.id)}
              countdown={countdown}
            />
          );
        })}

        {/* Pitch copy */}
        <div
          data-testid="trips-empty-pitch"
          style={{
            fontSize: 13,
            color: '#9a9590',
            textAlign: 'center',
            padding: '4px 0 12px',
            lineHeight: 1.5,
          }}
        >
          Turn your saved gems into a day-by-day plan.
        </div>

        {/* New trip CTA */}
        <button
          data-testid="new-trip-btn"
          onClick={onOpenNewTrip}
          style={{
            width: '100%',
            border: '2px dashed #cfc8c0',
            background: 'transparent',
            borderRadius: 16,
            padding: 22,
            fontFamily: "'DM Serif Display', serif",
            fontStyle: 'italic',
            fontSize: 18,
            color: '#6b6661',
            cursor: 'pointer',
          }}
        >
          + Plan a new trip
        </button>
      </div>

      <div style={{ height: 104 }} />

      {/* Join bottom-sheet */}
      <BottomSheet open={showJoinSheet} onClose={() => setShowJoinSheet(false)}>
        <div
          style={{
            fontFamily: "'DM Serif Display', serif",
            fontStyle: 'italic',
            fontSize: 26,
            color: '#0e0e0e',
          }}
        >
          Join a trip
        </div>
        <div
          style={{
            fontSize: 13,
            color: '#9a9590',
            marginTop: 5,
            marginBottom: 18,
          }}
        >
          Type the six words your travel partner sent you.
        </div>
        <input
          data-testid="join-code-input"
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value)}
          placeholder="mango river temple rain silk seven"
          style={{
            width: '100%',
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 13,
            padding: '15px 16px',
            fontFamily: 'inherit',
            fontSize: 15,
            color: '#0e0e0e',
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
        <button
          data-testid="join-trip-submit"
          onClick={() => {
            const normalized = joinCode.trim();
            if (!normalized) return;
            // The code may be space-separated (typed) or · -separated (copied);
            // normalise to the canonical ` · `-separated form before deriving
            // the roomId so both inputs hash to the same room.
            const words = normalized.split(/\s+·\s+|\s+/).filter(Boolean);
            const canonicalCode = words.join(' · ');
            setShowJoinSheet(false);
            setJoinCode('');
            // If we already have a local trip with this code, just open it;
            // otherwise hand the code to the host, which binds + projects + opens.
            const match = tripVMs.find((vm) => vm.trip.share_code === canonicalCode);
            if (match) {
              onOpenTrip(match.trip.id);
            } else {
              onJoinByCode?.(canonicalCode);
            }
          }}
          style={{
            width: '100%',
            marginTop: 14,
            background: '#c47a0a',
            border: 'none',
            borderRadius: 13,
            color: '#fff',
            fontFamily: 'inherit',
            fontSize: 15,
            fontWeight: 700,
            padding: 15,
            cursor: 'pointer',
          }}
        >
          Join trip
        </button>
        <div
          data-testid="join-privacy-note"
          style={{
            fontSize: 12,
            color: '#9a9590',
            marginTop: 16,
            lineHeight: 1.5,
            textAlign: 'center',
          }}
        >
          The trip lives on your devices. The relay passes messages — stores nothing.
        </div>
      </BottomSheet>
    </div>
  );
}
