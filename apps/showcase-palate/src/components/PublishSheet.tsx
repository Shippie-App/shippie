// palate. — Publish privacy-review sheet (Wave 3)
//
// Opt-in only. Shows, from the REAL sanitized output, exactly what WILL be
// shared (actual ingredient lines + step text + tags + safe-constraint values,
// not just counts — the sanitizer copies free text verbatim, so the user must
// be able to read it) and what is excluded. Lets the user opt specific cook
// notes in. Publishing ships the very object that was previewed.
//
// Imports only the pure `publish.ts` (no transport, no storage) so it stays
// safe inside pure-logic test graphs.

import React, { useMemo, useState } from 'react';
import type { PublishedRecipe } from '../lib/publish.ts';

interface CandidateNote {
  id: string;
  body: string;
  rating?: number;
}

interface Props {
  recipeTitle: string;
  /** This recipe's own cook notes — the only notes that can be opted in. */
  candidateNotes: CandidateNote[];
  /** Build the exact sanitized payload for the current opt-in selection. */
  buildPreview: (includeNoteIds: string[]) => PublishedRecipe;
  /** Ship the previewed payload. Returns honest location. */
  onConfirm: (published: PublishedRecipe) => Promise<{ ok: boolean; location: 'local' | 'server' }>;
  onClose: () => void;
}

type Phase = 'review' | 'publishing' | 'done' | 'error';

const EXCLUDED: string[] = [
  'Cook notes (unless you opt them in below)',
  'The original source URL',
  'Your meal plans',
  'Your taste profile (diet, allergies, dislikes)',
  'Private constraints — allergy, budget, macros, taste, skill, on-hand',
];

function formatIngredient(name: string, qty?: number, unit?: string): string {
  const amount = [qty != null ? String(qty) : '', unit ?? ''].join(' ').trim();
  return amount ? `${amount} · ${name}` : name;
}

export function PublishSheet({ recipeTitle, candidateNotes, buildPreview, onConfirm, onClose }: Props) {
  const [includeNoteIds, setIncludeNoteIds] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>('review');
  const [location, setLocation] = useState<'local' | 'server'>('local');

  // Rebuild the payload whenever the opt-in selection changes — this is the
  // single source of truth: what is rendered below is exactly what ships.
  const preview = useMemo(() => buildPreview(includeNoteIds), [buildPreview, includeNoteIds]);

  function toggleNote(id: string) {
    setIncludeNoteIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function handleConfirm() {
    setPhase('publishing');
    try {
      const result = await onConfirm(preview);
      if (!result.ok) {
        setPhase('error');
        return;
      }
      setLocation(result.location);
      setPhase('done');
    } catch {
      setPhase('error');
    }
  }

  return (
    <div className="publish-sheet-backdrop" role="dialog" aria-modal="true" aria-label="Share recipe">
      <div className="publish-sheet">
        <div className="publish-sheet-head">
          <span className="publish-sheet-kicker">Share recipe</span>
          <h2 className="publish-sheet-title">{recipeTitle}</h2>
          <button type="button" className="publish-sheet-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {phase === 'done' ? (
          <div className="publish-sheet-body">
            <div className="publish-done">
              <span className="publish-done-mark" aria-hidden="true">✓</span>
              <h3>Shared on this device</h3>
              <p>
                This recipe is now in Discover on this device. The moderated Shippie path isn't wired
                yet — nothing left your device.
              </p>
              <button type="button" className="publish-confirm-btn" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="publish-sheet-body">
              {/* What WILL be shared — rendered from the real sanitized object */}
              <section className="publish-block">
                <h3 className="publish-block-head publish-block-head--share">What will be shared</h3>

                <div className="publish-field">
                  <span className="publish-field-label">Title</span>
                  <span className="publish-field-value">{preview.title}</span>
                </div>

                <div className="publish-field">
                  <span className="publish-field-label">Ingredients ({preview.ingredients.length})</span>
                  <ul className="publish-mini-list">
                    {preview.ingredients.map((ing) => (
                      <li key={ing.id}>{formatIngredient(ing.name, ing.qty, ing.unit)}</li>
                    ))}
                  </ul>
                </div>

                <div className="publish-field">
                  <span className="publish-field-label">Method ({preview.steps.length} steps)</span>
                  <ol className="publish-mini-list publish-mini-list--ol">
                    {preview.steps.map((s) => (
                      <li key={s.id}>{s.text}</li>
                    ))}
                  </ol>
                </div>

                {preview.tags.length > 0 && (
                  <div className="publish-field">
                    <span className="publish-field-label">Tags</span>
                    <div className="publish-chips">
                      {preview.tags.map((t) => (
                        <span key={t} className="publish-chip">{t}</span>
                      ))}
                    </div>
                  </div>
                )}

                {preview.constraints.length > 0 && (
                  <div className="publish-field">
                    <span className="publish-field-label">Safe constraints</span>
                    <div className="publish-chips">
                      {preview.constraints.map((c, i) => (
                        <span key={`${c.kind}-${i}`} className="publish-chip">
                          {c.kind}: {String(c.value)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="publish-field">
                  <span className="publish-field-label">Lineage</span>
                  <span className="publish-field-value">
                    {preview.lineageSummary.depth} version{preview.lineageSummary.depth !== 1 ? 's' : ''} ·{' '}
                    {preview.lineageSummary.remixCount} remix{preview.lineageSummary.remixCount !== 1 ? 'es' : ''}
                  </span>
                </div>

                {preview.notes.length > 0 && (
                  <div className="publish-field">
                    <span className="publish-field-label">Cook notes ({preview.notes.length})</span>
                    <ul className="publish-mini-list">
                      {preview.notes.map((n, i) => (
                        <li key={i}>
                          {n.rating != null && <span className="publish-note-stars">{'★'.repeat(n.rating)} </span>}
                          {n.body}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              {/* Opt-in cook notes */}
              {candidateNotes.length > 0 && (
                <section className="publish-block">
                  <h3 className="publish-block-head">Include cook notes? (off by default)</h3>
                  <ul className="publish-optin-list">
                    {candidateNotes.map((n) => (
                      <li key={n.id} className="publish-optin-item">
                        <label>
                          <input
                            type="checkbox"
                            checked={includeNoteIds.includes(n.id)}
                            onChange={() => toggleNote(n.id)}
                          />
                          <span className="publish-optin-body">
                            {n.rating != null && <span className="publish-note-stars">{'★'.repeat(n.rating)} </span>}
                            {n.body}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* What stays private */}
              <section className="publish-block">
                <h3 className="publish-block-head publish-block-head--exclude">What stays private</h3>
                <ul className="publish-exclude-list">
                  {EXCLUDED.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="publish-sheet-foot">
              {phase === 'error' && (
                <span className="publish-error">Couldn't share — nothing left your device. Try again.</span>
              )}
              <button type="button" className="publish-cancel-btn" onClick={onClose} disabled={phase === 'publishing'}>
                Cancel
              </button>
              <button
                type="button"
                className="publish-confirm-btn"
                onClick={handleConfirm}
                disabled={phase === 'publishing'}
              >
                {phase === 'publishing' ? 'Sharing…' : 'Share on this device'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
