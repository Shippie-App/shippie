import { useState, useEffect, useRef } from 'react';

interface ToastProps {
  message: string;
  onDismiss: () => void;
  /** Auto-dismiss after ms (default 2200 to match wf-toast animation) */
  duration?: number;
}

export function Toast({ message, onDismiss, duration = 2200 }: ToastProps) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    timerRef.current = setTimeout(onDismiss, duration);
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, [message, onDismiss, duration]);

  return (
    <div
      data-testid="toast"
      style={{
        position: 'absolute',
        left: '50%',
        bottom: 100,
        transform: 'translateX(-50%)',
        background: '#0e0e0e',
        color: '#fff',
        padding: '11px 20px',
        borderRadius: 999,
        fontSize: 13,
        fontWeight: 600,
        animation: 'wf-toast 2.2s ease forwards',
        zIndex: 11,
        whiteSpace: 'nowrap',
        boxShadow: '0 12px 30px -10px rgba(0,0,0,.5)',
      }}
    >
      {message}
    </div>
  );
}

/** Controlled toast state — call showToast(msg) to trigger; auto-clears. */
export function useToast() {
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    // Force re-mount by clearing then immediately setting
    setToast(null);
    setTimeout(() => setToast(msg), 20);
  };

  const dismissToast = () => setToast(null);

  return { toast, showToast, dismissToast };
}
