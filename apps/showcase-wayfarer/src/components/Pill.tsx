interface PillProps {
  label: string;
  colour: string;
}

export function Pill({ label, colour }: PillProps) {
  return (
    <span style={{
      display: 'inline-block',
      padding: '3px 10px',
      borderRadius: 999,
      background: colour,
      color: '#fff',
      fontSize: 11,
      fontWeight: 600,
      letterSpacing: '.01em',
    }}>
      {label}
    </span>
  );
}
