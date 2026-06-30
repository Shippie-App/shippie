import { useRef, useState } from 'react';
import { Sheet } from './Sheet.tsx';
import { CameraIcon } from './icons.tsx';
import type { Store } from '../store.ts';
import { CHECKIN_METRICS, CHECKIN_METRIC_LABELS, CHECKIN_TAGS, CHECKIN_TAG_LABELS, type CheckinMetric, type CheckinTag } from '../db/schema.ts';

const SCALE_HINTS: Record<CheckinMetric, string> = {
  redness: '1 flared · 5 calm',
  texture: '1 rough · 5 smooth',
  hydration: '1 tight · 5 plump',
  breakouts: '1 many · 5 clear',
  sensitivity: '1 reactive · 5 comfortable',
};

export function CheckinSheet({ store, onClose }: { store: Store; onClose(): void }) {
  const week = store.checkins.length + 1;
  const [vals, setVals] = useState<Record<CheckinMetric, number>>({
    redness: 3,
    texture: 3,
    hydration: 3,
    breakouts: 3,
    sensitivity: 3,
  });
  const [tags, setTags] = useState<CheckinTag[]>([]);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const toggleTag = (t: CheckinTag) =>
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));

  const submit = async () => {
    setSaving(true);
    if (photo) await store.addPhoto(photo, week);
    await store.addCheckin({ ...vals, tags, note: note.trim() || undefined });
    setSaving(false);
    onClose();
  };

  return (
    <Sheet title={`Weekly check-in · Week ${week}`} onClose={onClose}>
      <button type="button" className="scan-drop" style={{ margin: '0 0 18px' }} onClick={() => fileRef.current?.click()}>
        {photo ? (
          <img src={URL.createObjectURL(photo)} alt="Selected" style={{ width: 90, height: 110, objectFit: 'cover', borderRadius: 12 }} />
        ) : (
          <>
            <CameraIcon size={26} stroke="#BCBAB5" strokeWidth={1.3} />
            <div className="scan-drop__hint">
              Add a progress photo
              <br />
              <span style={{ fontSize: 11 }}>Optional · stays on your device</span>
            </div>
          </>
        )}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="user"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setPhoto(f);
          e.target.value = '';
        }}
      />

      {CHECKIN_METRICS.map((m) => (
        <div className="field" key={m}>
          <div className="field__label">
            {CHECKIN_METRIC_LABELS[m]}
            <span className="field__hint">{SCALE_HINTS[m]}</span>
          </div>
          <div className="scale">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={`scale__btn${vals[m] === n ? ' scale__btn--on' : ''}`}
                onClick={() => setVals((v) => ({ ...v, [m]: n }))}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="field">
        <div className="field__label">Anything affecting your skin?</div>
        <div className="chips">
          {CHECKIN_TAGS.map((t) => (
            <button key={t} type="button" className={`chip${tags.includes(t) ? ' chip--on' : ''}`} onClick={() => toggleTag(t)}>
              {CHECKIN_TAG_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <div className="field__label">Notes <span className="field__hint">private to you</span></div>
        <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything you noticed this week…" />
      </div>

      <div className="sheet-actions">
        <button className="btn-primary" type="button" onClick={submit} disabled={saving}>
          {saving ? 'Saving…' : 'Log this week'}
        </button>
      </div>
    </Sheet>
  );
}
