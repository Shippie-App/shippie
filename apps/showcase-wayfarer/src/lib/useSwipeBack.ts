import { useEffect } from 'react';

/**
 * Arms touch-based swipe-back gesture on pushed screens.
 * Only fires when `enabled` is true (a pushed screen is open).
 * - touchstart: arm only if touch starts within 24px of left edge
 * - touchmove: abort if vertical-dominant or multi-touch
 * - touchend: if armed + deltaX > threshold, call onBack()
 */
export function useSwipeBack(onBack: () => void, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;

    let armed = false;
    let startX = 0;
    let startY = 0;
    let deltaX = 0;
    let deltaY = 0;
    let aborted = false;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        armed = false;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      if (touch.clientX < 24) {
        armed = true;
        startX = touch.clientX;
        startY = touch.clientY;
        deltaX = 0;
        deltaY = 0;
        aborted = false;
      } else {
        armed = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!armed) return;
      if (e.touches.length !== 1) {
        armed = false;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      deltaX = touch.clientX - startX;
      deltaY = touch.clientY - startY;
      // Abort if vertical-dominant
      if (Math.abs(deltaY) > Math.abs(deltaX)) {
        aborted = true;
        armed = false;
      }
    };

    const onTouchEnd = () => {
      if (!armed || aborted) {
        armed = false;
        return;
      }
      armed = false;
      const threshold = Math.min(80, window.innerWidth * 0.30);
      if (deltaX > threshold) {
        onBack();
      }
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, [enabled, onBack]);
}
