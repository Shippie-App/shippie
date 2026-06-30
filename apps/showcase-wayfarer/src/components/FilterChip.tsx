interface FilterChipProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

export function FilterChip({ label, active, onClick }: FilterChipProps) {
  return (
    <button
      data-active={active}
      onClick={onClick}
      style={{
        background: active ? '#0e0e0e' : '#fff',
        color: active ? '#fff' : '#6b6661',
        border: active ? '1px solid #0e0e0e' : '1px solid #e2ddd8',
        borderRadius: 999,
        padding: '7px 14px',
        fontSize: 12,
        fontWeight: active ? 600 : 500,
        whiteSpace: 'nowrap',
        cursor: 'pointer',
        fontFamily: 'inherit',
        flex: '0 0 auto',
      }}
    >
      {label}
    </button>
  );
}
