import type { ReactNode } from 'react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  children?: ReactNode;
  /** testid for the sheet panel (default 'sheet-content') */
  testId?: string;
}

/**
 * A bottom sheet that is ALWAYS pulled fully up and pinned to the real bottom
 * of the screen.
 *
 * It is `position: fixed` (viewport-anchored within the app iframe) rather than
 * absolute — so it can't be mis-anchored to a scrolled container, and it never
 * needs the user to swipe up to reveal its content. The panel is centred to the
 * app's 430px column and grows to fit its content up to 92vh, scrolling inside
 * if taller. The drag handle is decorative; tapping the overlay closes it.
 */
export function BottomSheet({ open, onClose, children, testId = 'sheet-content' }: BottomSheetProps) {
  if (!open) return null;

  return (
    <>
      {/* Overlay */}
      <div
        data-testid="sheet-overlay"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(14,14,14,.5)',
          zIndex: 1000,
          animation: 'wf-fade .2s ease',
        }}
      />
      {/* Centring rail — keeps the sheet aligned to the app column on wide screens */}
      <div
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 1001,
          display: 'flex',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        {/* Sheet */}
        <div
          data-testid={testId}
          onClick={(e) => e.stopPropagation()}
          style={{
            pointerEvents: 'auto',
            width: '100%',
            maxWidth: 430,
            background: '#f0ede8',
            borderRadius: '24px 24px 0 0',
            padding: '10px 22px calc(30px + env(safe-area-inset-bottom))',
            maxHeight: '92vh',
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
            animation: 'wf-up .3s cubic-bezier(.2,.8,.2,1)',
            boxShadow: '0 -20px 50px -20px rgba(0,0,0,.4)',
          }}
        >
          {/* Drag handle (decorative) */}
          <div style={{ width: 42, height: 5, borderRadius: 999, background: '#d2cdc6', margin: '0 auto 18px' }} />
          {children}
        </div>
      </div>
    </>
  );
}
