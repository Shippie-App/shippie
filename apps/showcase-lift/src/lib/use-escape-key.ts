import { useEffect } from 'react';

/** Calls `onEscape` when the user presses the Escape key.
 * Attaches to `window` and cleans up on unmount or dep change. */
export function useEscapeKey(onEscape: () => void): void {
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onEscape();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onEscape]);
}
