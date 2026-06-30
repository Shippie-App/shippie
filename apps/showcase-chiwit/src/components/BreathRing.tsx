interface BreathRingProps {
  running: boolean;
}

export function BreathRing({ running }: BreathRingProps) {
  return (
    <div className={`chiwit-breath-ring ${running ? 'is-running' : ''}`} aria-hidden="true">
      <span className="chiwit-breath-ring__circle" />
      <span className="chiwit-breath-ring__cue chiwit-breath-ring__cue--in">in</span>
      <span className="chiwit-breath-ring__cue chiwit-breath-ring__cue--hold">hold</span>
      <span className="chiwit-breath-ring__cue chiwit-breath-ring__cue--out">out</span>
    </div>
  );
}
