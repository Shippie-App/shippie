export type AddKind = 'timer' | 'temp' | 'step' | 'formula' | 'calc' | 'note';

interface AddChooserProps {
  onPick: (kind: AddKind) => void;
  onClose: () => void;
}

const OPTIONS: Array<{ kind: AddKind; label: string; hint: string }> = [
  { kind: 'timer', label: 'timer', hint: 'rail ticket' },
  { kind: 'temp', label: 'temp', hint: 'probe' },
  { kind: 'step', label: 'step', hint: 'workflow' },
  { kind: 'formula', label: 'formula', hint: 'scale' },
  { kind: 'calc', label: 'calc', hint: 'DDT' },
  { kind: 'note', label: 'note', hint: 'kitchen' },
];

export function AddChooser({ onPick, onClose }: AddChooserProps) {
  return (
    <div className="add-chooser" role="dialog" aria-label="Add to Palate">
      <div className="add-chooser-top">
        <span className="add-chooser-title">add</span>
        <button className="add-chooser-close" type="button" onClick={onClose} aria-label="Close add chooser">x</button>
      </div>
      <div className="add-chooser-grid">
        {OPTIONS.map((option) => (
          <button
            key={option.kind}
            type="button"
            className="add-chooser-option"
            onClick={() => onPick(option.kind)}
          >
            <span className="add-chooser-label">{option.label}</span>
            <span className="add-chooser-hint">{option.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
