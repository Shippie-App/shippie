interface BoardingPassCardProps {
  name: string;
  country: string;
  tagline: string;
  cityColour: string;
  stats: Array<{ label: string; value: string }>;
  onClick?: () => void;
}

export function BoardingPassCard({ name, country, tagline, cityColour, stats, onClick }: BoardingPassCardProps) {
  return (
    <div
      onClick={onClick}
      style={{
        position: 'relative',
        width: 302,
        flex: '0 0 auto',
        background: cityColour,
        color: '#fff',
        borderRadius: 20,
        padding: '24px 24px 0',
        scrollSnapAlign: 'start',
        boxShadow: '0 18px 34px -22px rgba(0,0,0,.65)',
        cursor: onClick ? 'pointer' : undefined,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: 11, letterSpacing: '.18em', textTransform: 'uppercase', opacity: .8 }}>
          {country}
        </div>
        <div style={{ fontSize: 9, letterSpacing: '.16em', opacity: .6 }}>BOARDING</div>
      </div>
      <div style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 54, lineHeight: .98, marginTop: 10 }}>
        {name}
      </div>
      <div style={{ fontSize: 13, opacity: .85, marginTop: 8, minHeight: 36, lineHeight: 1.35 }}>
        {tagline}
      </div>

      {/* Tear-line with two fog notch circles */}
      <div style={{ position: 'relative', margin: '16px -24px 0', height: 0, borderTop: '2px dashed rgba(255,255,255,.45)' }}>
        <div style={{ position: 'absolute', left: -9, top: -9, width: 18, height: 18, borderRadius: '50%', background: '#f0ede8' }} />
        <div style={{ position: 'absolute', right: -9, top: -9, width: 18, height: 18, borderRadius: '50%', background: '#f0ede8' }} />
      </div>

      {/* 3-stat strip */}
      <div style={{ display: 'flex', padding: '16px 0 22px' }}>
        {stats.map((s) => (
          <div key={s.label} style={{ flex: 1 }}>
            <div style={{ fontSize: 9, letterSpacing: '.13em', textTransform: 'uppercase', opacity: .6 }}>
              {s.label}
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 3 }}>{s.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
