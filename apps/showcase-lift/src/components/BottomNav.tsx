import type { MainTab } from '../state/lift-state.tsx';
import { NavToday, NavPlan, NavYou } from './icons.tsx';

interface BottomNavProps {
  active: MainTab;
  onChange: (tab: MainTab) => void;
  onSettings: () => void;
  hasOpenWorkout: boolean;
}

interface TabDef {
  id: MainTab;
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string }>;
}

// Nav 4→3: Today / Train / You.
// Train uses NavPlan (4-square grid) — the grid represents a structured training block.
const TABS: TabDef[] = [
  { id: 'today', label: 'Today', Icon: NavToday },
  { id: 'train', label: 'Train', Icon: NavPlan  },
  { id: 'you',   label: 'You',   Icon: NavYou   },
];

export function BottomNav({ active, onChange, hasOpenWorkout }: BottomNavProps) {
  return (
    <nav className="lift-bottom-nav" aria-label="Sections">
      {TABS.map((t) => {
        const isActive = active === t.id;
        return (
          <button
            key={t.id}
            type="button"
            className={`lift-bottom-nav__btn ${isActive ? 'lift-bottom-nav__btn--active' : ''}`}
            onClick={() => onChange(t.id)}
            aria-current={isActive ? 'page' : undefined}
          >
            <t.Icon
              size={t.id === 'today' ? 22 : 20}
              color={isActive ? 'var(--lift-accent)' : 'var(--lift-text-muted)'}
            />
            <span className="lift-bottom-nav__label">{t.label}</span>
            {t.id === 'today' && hasOpenWorkout ? (
              <span className="lift-bottom-nav__dot" aria-hidden="true" />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
