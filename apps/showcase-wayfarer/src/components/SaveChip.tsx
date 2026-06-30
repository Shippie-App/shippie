import { useEffect, useState } from 'react';

interface SaveChipProps {
  saved?: boolean;
  onToggle: () => void;
  label?: string;
}

export function SaveChip({ saved: initialSaved = false, onToggle, label }: SaveChipProps) {
  const [saved, setSaved] = useState(initialSaved);

  useEffect(() => {
    setSaved(initialSaved);
  }, [initialSaved]);

  const handleToggle = () => {
    if (!saved) setSaved(true);
    onToggle();
  };

  return (
    <button
      onClick={handleToggle}
      aria-pressed={saved}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        background: saved ? '#fff8ea' : 'rgba(255,255,255,.58)',
        border: saved ? '1px solid rgba(196,122,10,.28)' : '1px solid rgba(61,58,55,.14)',
        borderRadius: 999,
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontSize: 12,
        fontWeight: saved ? 700 : 600,
        color: saved ? '#7a4b0a' : '#4f4a45',
        padding: '5px 9px',
        minHeight: 32,
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: '#c47a0a',
          display: 'inline-block',
          opacity: saved ? 0.9 : 0.32,
          transform: saved ? 'scale(1)' : 'scale(.68)',
          transition: 'transform 200ms ease, opacity 200ms ease',
        }}
      />
      {label ?? (saved ? 'Saved' : 'Save')}
    </button>
  );
}
