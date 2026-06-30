/**
 * JournalCard — the trip card used in the Trips list.
 *
 * Left "spine" bar:
 *   single city  → solid cityColour
 *   multi-city   → CSS linear-gradient evenly splitting all city colours top-to-bottom
 *
 * White body, 1px solid #e2ddd8, rounded RIGHT corners only (topLeft/bottomLeft = 0).
 */

interface CityInfo {
  name: string;
  colour: string;
}

interface JournalCardProps {
  name: string;
  dateLabel: string;
  cities: CityInfo[];
  statDays: number;
  statPlanned: number;
  statUnplanned: number;
  onClick?: () => void;
  countdown?: { label: string; imminent: boolean } | null;
}

function spineBackground(cities: CityInfo[]): string {
  if (cities.length === 0) return '#cfc8c0';
  if (cities.length === 1) return cities[0]!.colour;
  // Build an even gradient across all city colours
  const stops = cities
    .map((c, i) => {
      const pct = (i / cities.length) * 100;
      const pctEnd = ((i + 1) / cities.length) * 100;
      return `${c.colour} ${pct}%, ${c.colour} ${pctEnd}%`;
    })
    .join(', ');
  return `linear-gradient(180deg, ${stops})`;
}

export function JournalCard({
  name,
  dateLabel,
  cities,
  statDays,
  statPlanned,
  statUnplanned,
  onClick,
  countdown,
}: JournalCardProps) {
  const bg = spineBackground(cities);
  const isGradient = cities.length > 1;

  return (
    <div
      data-testid="journal-card"
      onClick={onClick}
      style={{
        display: 'flex',
        background: '#fff',
        border: '1px solid #e2ddd8',
        borderRadius: '0 16px 16px 0',
        overflow: 'hidden',
        cursor: onClick ? 'pointer' : undefined,
        boxShadow: '0 12px 26px -22px rgba(0,0,0,.4)',
      }}
    >
      {/* Left spine bar */}
      <div
        data-testid="journal-card-spine"
        style={{
          width: 12,
          flex: '0 0 auto',
          background: isGradient ? bg : bg,
          // inline the gradient string as background so tests can inspect it
        }}
      />

      {/* Body */}
      <div style={{ flex: 1, padding: 18 }}>
        {/* Trip name */}
        <div
          style={{
            fontFamily: "'DM Serif Display', serif",
            fontStyle: 'italic',
            fontSize: 30,
            color: '#0e0e0e',
            lineHeight: 1,
          }}
        >
          {name}
        </div>

        {/* Dates */}
        <div
          style={{
            fontSize: 11,
            letterSpacing: '.13em',
            textTransform: 'uppercase',
            color: '#9a9590',
            marginTop: 7,
            fontWeight: 600,
          }}
        >
          {dateLabel}
        </div>

        {countdown && (
          <div
            data-testid="countdown-pill"
            style={{
              fontSize: 11,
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
        {cities.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 12, flexWrap: 'wrap' }}>
            {cities.map((c) => (
              <span
                key={c.name}
                style={{
                  display: 'inline-block',
                  padding: '3px 10px',
                  borderRadius: 999,
                  background: c.colour,
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '.01em',
                }}
              >
                {c.name}
              </span>
            ))}
          </div>
        )}

        {/* Stat strip */}
        <div
          style={{
            display: 'flex',
            marginTop: 16,
            borderTop: '1px solid #f0ede8',
            paddingTop: 13,
          }}
        >
          <div style={{ flex: 1 }}>
            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontStyle: 'italic',
                fontSize: 22,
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
                fontSize: 22,
                color: '#0e0e0e',
                lineHeight: 1,
              }}
            >
              {statPlanned}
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
              Planned
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <div
              style={{
                fontFamily: "'DM Serif Display', serif",
                fontStyle: 'italic',
                fontSize: 22,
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
      </div>
    </div>
  );
}
