import { HomeIcon, RoutineIcon, ScanIcon, ProgressIcon } from './icons.tsx';

export type Tab = 'home' | 'routine' | 'scan' | 'progress';

const ITEMS: Array<{ id: Tab; label: string; Icon: typeof HomeIcon }> = [
  { id: 'home', label: 'Home', Icon: HomeIcon },
  { id: 'routine', label: 'Routine', Icon: RoutineIcon },
  { id: 'scan', label: 'Scan', Icon: ScanIcon },
  { id: 'progress', label: 'Progress', Icon: ProgressIcon },
];

export function BottomNav({ tab, onChange }: { tab: Tab; onChange(t: Tab): void }) {
  return (
    <nav className="nav">
      {ITEMS.map(({ id, label, Icon }) => {
        const on = tab === id;
        return (
          <button key={id} type="button" className={`nav__item${on ? ' nav__item--on' : ''}`} onClick={() => onChange(id)}>
            <Icon size={22} stroke={on ? '#2C2A27' : '#C4C0BB'} />
            <span className="nav__label">{label}</span>
            {on && <span className="nav__dot" />}
          </button>
        );
      })}
    </nav>
  );
}
