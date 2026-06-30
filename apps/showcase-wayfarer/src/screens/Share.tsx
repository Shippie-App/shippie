/**
 * Share screen — matches the SHARE section in Wayfarer.dc.html exactly.
 *
 * Design:
 *  - Full-screen #0e0e0e background
 *  - Amber kicker "SHARE THIS TRIP" (uppercase, tracked)
 *  - Trip name in DM Serif italic 36px white
 *  - Instruction prose
 *  - Code card (#1a1a1a): 6 words in DM Serif italic 30px white, separated
 *    by " · " in amber (#c47a0a)
 *  - "Copy code" amber CTA
 *  - Privacy note (verbatim from design): small dot + "The trip lives on your
 *    devices. The relay passes messages — it stores nothing."
 *  - Traveller count (amber dot) when > 1
 */

interface ShareScreenProps {
  tripName: string;
  shareCode: string;
  /** Live peer count from relay (self excluded). */
  peerCount: number;
  onBack: () => void;
  onCopy: () => void;
}

export function ShareScreen({ tripName, shareCode, peerCount, onBack, onCopy }: ShareScreenProps) {
  const words = shareCode.split(' · ');
  const travellerCount = peerCount + 1; // self + peers

  return (
    <div
      data-testid="share-screen"
      style={{
        minHeight: '100%',
        background: '#0e0e0e',
        padding: '16px 24px 60px',
        animation: 'wf-in .28s ease',
      }}
    >
      {/* Back button */}
      <button
        data-testid="share-back-btn"
        onClick={onBack}
        style={{
          background: 'rgba(255,255,255,.12)',
          border: 'none',
          borderRadius: 999,
          color: '#fff',
          fontFamily: 'inherit',
          fontSize: 13,
          fontWeight: 600,
          padding: '8px 14px',
          cursor: 'pointer',
        }}
      >
        &larr; Back
      </button>

      {/* Header */}
      <div style={{ marginTop: 34 }}>
        {/* Amber kicker */}
        <div
          data-testid="share-kicker"
          style={{
            fontSize: 11,
            letterSpacing: '.16em',
            textTransform: 'uppercase',
            color: '#c47a0a',
            fontWeight: 700,
          }}
        >
          Share this trip
        </div>

        {/* Trip name */}
        <div
          data-testid="share-trip-name"
          style={{
            fontFamily: "'DM Serif Display', serif",
            fontStyle: 'italic',
            fontSize: 36,
            color: '#fff',
            lineHeight: 1.05,
            marginTop: 8,
          }}
        >
          {tripName}
        </div>

        {/* Instruction prose */}
        <div
          style={{
            fontSize: 14,
            color: '#9a9590',
            marginTop: 10,
            lineHeight: 1.5,
          }}
        >
          Send this to whoever you&rsquo;re travelling with. They tap &ldquo;Join a trip&rdquo; and type these six words.
        </div>
      </div>

      {/* Code card */}
      <div
        data-testid="share-code-card"
        style={{
          background: '#1a1a1a',
          border: '1px solid #2a2a2a',
          borderRadius: 18,
          padding: '30px 26px',
          marginTop: 26,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            columnGap: 14,
            rowGap: 14,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          {words.map((word, i) => (
            <span key={i}>
              {i > 0 && (
                <span
                  style={{
                    fontFamily: "'DM Serif Display', serif",
                    fontStyle: 'italic',
                    fontSize: 30,
                    color: '#c47a0a',
                    marginRight: 14,
                  }}
                >
                  ·
                </span>
              )}
              <span
                data-testid={`share-word-${i}`}
                style={{
                  fontFamily: "'DM Serif Display', serif",
                  fontStyle: 'italic',
                  fontSize: 30,
                  color: '#fff',
                }}
              >
                {word}
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* Copy code CTA */}
      <button
        data-testid="share-copy-btn"
        onClick={onCopy}
        style={{
          width: '100%',
          marginTop: 18,
          background: '#c47a0a',
          border: 'none',
          borderRadius: 14,
          color: '#fff',
          fontFamily: 'inherit',
          fontSize: 15,
          fontWeight: 700,
          padding: 16,
          cursor: 'pointer',
        }}
      >
        Copy code
      </button>

      {/* Privacy note */}
      <div
        style={{
          display: 'flex',
          gap: 10,
          marginTop: 30,
          alignItems: 'flex-start',
        }}
      >
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#3a3a3a',
            marginTop: 7,
            flex: '0 0 auto',
          }}
        />
        <div
          data-testid="share-privacy-note"
          style={{
            fontSize: 13,
            color: '#7a756f',
            lineHeight: 1.55,
          }}
        >
          The trip lives on your devices. The relay passes messages — it stores nothing.
        </div>
      </div>

      {/* Traveller count */}
      {travellerCount > 1 && (
        <div
          data-testid="share-traveller-count"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            marginTop: 18,
            fontSize: 12,
            color: '#9a9590',
            fontWeight: 500,
          }}
        >
          <span
            style={{
              width: 5,
              height: 5,
              borderRadius: '50%',
              background: '#c47a0a',
              display: 'inline-block',
            }}
          />
          {travellerCount} travellers on this trip
        </div>
      )}
    </div>
  );
}
