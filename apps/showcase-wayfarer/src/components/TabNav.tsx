import { useEffect, useRef, useState } from 'react';

interface TabNavProps {
  active: 'explore' | 'saved' | 'trips';
  onChange: (tab: 'explore' | 'saved' | 'trips') => void;
  /** The scroll container to listen on for hide/reveal behaviour. */
  scrollRef?: React.RefObject<HTMLElement | null>;
}

const TABS: Array<{ id: 'explore' | 'saved' | 'trips'; label: string; icon: string }> = [
  { id: 'explore', label: 'Explore', icon: '⌖' },
  { id: 'saved', label: 'Saved', icon: '★' },
  { id: 'trips', label: 'Trips', icon: '✈' },
];

/**
 * Sticky bottom navigation that:
 * - Is `position:sticky` at the bottom so it follows the viewport even when
 *   the app is in a flex column (works in PWA standalone, mobile Safari/Chrome,
 *   desktop).
 * - Hides on scroll-down (translateY off screen) and reveals on scroll-up or
 *   when the user is near the top. Never gets permanently stuck hidden.
 * - Respects env(safe-area-inset-bottom) for the iOS home indicator.
 */
export function TabNav({ active, onChange, scrollRef }: TabNavProps) {
  const [hidden, setHidden] = useState(false);
  const lastScrollY = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const container = scrollRef?.current ?? null;
    // Fall back to the nearest .wf-scroll-area in the DOM if no ref given.
    const el: Element | null = container ?? document.querySelector('.wf-scroll-area');
    if (!el) return;

    const THRESHOLD = 8; // px of scroll needed before toggling

    const onScroll = () => {
      const current = (el as HTMLElement).scrollTop;
      const delta = current - lastScrollY.current;

      // Always reveal when near the very top (first 40px).
      if (current < 40) {
        setHidden(false);
        lastScrollY.current = current;
        return;
      }

      if (delta > THRESHOLD) {
        // Scrolling down — hide the nav.
        setHidden(true);
        // Safety net: always reveal after 3 s even if scroll events stop.
        if (hideTimer.current) clearTimeout(hideTimer.current);
        hideTimer.current = setTimeout(() => setHidden(false), 3000);
      } else if (delta < -THRESHOLD) {
        // Scrolling up — reveal.
        setHidden(false);
        if (hideTimer.current) clearTimeout(hideTimer.current);
      }

      lastScrollY.current = current;
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [scrollRef]);

  return (
    <div
      data-testid="tab-nav"
      style={{
        // sticky keeps the nav at the bottom of its flex parent (App's column
        // layout) which naturally follows the viewport.  Works in both
        // standalone PWA mode and normal mobile-web / desktop.
        position: 'sticky',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 5,
        minHeight: 60,
        background: 'rgba(240,237,232,.93)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        borderTop: '1px solid #e2ddd8',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 10px max(14px, env(safe-area-inset-bottom))',
        // Hide-on-scroll-down / reveal-on-scroll-up.
        transform: hidden ? 'translateY(100%)' : 'translateY(0)',
        transition: 'transform 0.22s ease',
        // Prevent layout shift when hidden — keep it in the document flow.
        flexShrink: 0,
      }}
    >
      {TABS.map(({ id, label, icon }) => (
        <button
          key={id}
          data-testid={`tab-btn-${id}`}
          onClick={() => onChange(id)}
          style={{
            flex: 1,
            background: active === id ? '#fff' : 'rgba(255,255,255,.46)',
            border: active === id ? '1px solid #d8d0c4' : '1px solid transparent',
            borderRadius: 999,
            cursor: 'pointer',
            fontFamily: 'inherit',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            padding: '8px 10px',
            minHeight: 44,
            boxShadow: active === id ? '0 6px 18px rgba(14,14,14,.08)' : 'none',
            transition: 'background .16s ease, border-color .16s ease, box-shadow .16s ease',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              minWidth: 14,
              fontSize: 13,
              lineHeight: 1,
              color: active === id ? '#0e0e0e' : '#8f8880',
              textAlign: 'center',
            }}
          >
            {icon}
          </span>
          <span style={{ fontSize: 13, fontWeight: active === id ? 700 : 500, color: active === id ? '#0e0e0e' : '#9a9590' }}>
            {label}
          </span>
        </button>
      ))}
    </div>
  );
}
