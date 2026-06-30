import { useState, useEffect, useRef } from 'react';

interface OverflowMenuProps {
  onOpenPassport: () => void;
  onExport: () => void;
}

export function OverflowMenu({ onOpenPassport, onExport }: OverflowMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  return (
    <div data-testid="overflow-menu" ref={containerRef} style={{ position: 'relative' }}>
      <button
        data-testid="overflow-trigger"
        onClick={() => setOpen((v) => !v)}
        style={{
          fontSize: 12,
          fontWeight: 600,
          letterSpacing: '.04em',
          opacity: 0.9,
          background: 'none',
          border: 'none',
          color: '#fff',
          cursor: 'pointer',
          fontFamily: 'inherit',
          padding: '4px 0',
          minHeight: 44,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        ●●●
      </button>
      {open && (
        <div
          data-testid="overflow-popover"
          style={{
            position: 'absolute',
            top: 40,
            right: 0,
            background: '#fff',
            border: '1px solid #e2ddd8',
            borderRadius: 12,
            boxShadow: '0 8px 24px -10px rgba(0,0,0,.22)',
            minWidth: 160,
            padding: '8px 0',
            zIndex: 20,
          }}
        >
          <button
            data-testid="overflow-settings"
            onClick={() => { setOpen(false); onOpenPassport(); }}
            style={{
              display: 'block',
              width: '100%',
              background: 'none',
              border: 'none',
              textAlign: 'left',
              padding: '10px 16px',
              fontSize: 13,
              color: '#0e0e0e',
              cursor: 'pointer',
              fontFamily: 'inherit',
              minHeight: 44,
            }}
          >
            Settings
          </button>
          <button
            data-testid="overflow-export"
            onClick={() => { setOpen(false); onExport(); }}
            style={{
              display: 'block',
              width: '100%',
              background: 'none',
              border: 'none',
              textAlign: 'left',
              padding: '10px 16px',
              fontSize: 13,
              color: '#0e0e0e',
              cursor: 'pointer',
              fontFamily: 'inherit',
              minHeight: 44,
            }}
          >
            Export data
          </button>
          <div style={{ height: 1, background: '#f0ede8', margin: '6px 0' }} />
          <div
            aria-label="Built on Shippie"
            style={{
              fontSize: 11,
              color: '#9a9590',
              textAlign: 'center',
              paddingBottom: 8,
              padding: '0 16px 8px',
            }}
          >
            Built on <a href="https://shippie.app" target="_blank" rel="noreferrer" style={{ color: 'inherit', fontWeight: 700 }}>Shippie</a>
          </div>
        </div>
      )}
    </div>
  );
}
