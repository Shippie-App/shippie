interface SafetyMeterProps {
  score: number; // 1-5
  colour: string; // city colour for filled dots
}

export function SafetyMeter({ score, colour }: SafetyMeterProps) {
  return (
    <div style={{ display: 'flex', gap: 5 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <div
          key={n}
          style={{
            width: 9,
            height: 9,
            borderRadius: '50%',
            background: n <= score ? colour : '#e2ddd8',
          }}
        />
      ))}
    </div>
  );
}
