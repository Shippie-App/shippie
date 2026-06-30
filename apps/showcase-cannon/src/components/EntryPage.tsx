/**
 * EntryPage — the one renderer for any codex entry (trophy/season/legend).
 * Same red-cover rhythm as the player page: hero band → lede → drop-cap
 * chapters → timeline → fact-file → a "Connected" rail of related entries →
 * a provenance line. Sanctioned fiction wears a visible label everywhere.
 */
import { useState } from 'react';
import { DetailHeader, Rule, YearTag } from './chrome';
import { ShareButton } from './ShareButton';
import { fetchContributions, submitContribution, type Contribution } from '../lib/api';
import { CANONICAL } from '../lib/share';
import type { CodexEntry } from '../lib/types';

// ── Vault correction composer ───────────────────────────────────────────────

const VaultCorrectionBlock = ({ entryId }: { entryId: string }) => {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [myPending, setMyPending] = useState<Contribution | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);

  // Load caller's own pending suggestion (if any) before opening composer.
  const openComposer = async () => {
    const existing = await fetchContributions('vault-edit', entryId);
    const pending = existing.find((c) => c.mine && c.status === 'pending') ?? null;
    setMyPending(pending);
    if (!pending) setOpen(true);
  };

  const handleSubmit = async () => {
    const text = body.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    const result = await submitContribution('vault-edit', entryId, text);
    setSubmitting(false);
    if (result.ok) {
      setSubmitted(true);
      setBody('');
      setOpen(false);
    } else {
      const msg =
        result.rejected === 'rate-limited'
          ? 'Slow down — try again in a moment.'
          : result.rejected === 'too-long'
            ? 'Too long — keep it under 1000 characters.'
            : "Couldn't send that right now — check your connection.";
      setRejected(msg);
      setTimeout(() => setRejected(null), 3200);
    }
  };

  if (submitted) {
    return (
      <p className="vault-correction-thanks">
        Thanks — suggestions are reviewed before they change the record.
      </p>
    );
  }

  if (myPending) {
    return (
      <div className="vault-correction-pending">
        <span className="contrib-pending-label">In review</span>
        <p className="contrib-report-body contrib-report-body--dim">{myPending.body}</p>
      </div>
    );
  }

  return (
    <div className="vault-correction-block">
      {!open ? (
        <button className="vault-correction-trigger" onClick={openComposer}>
          Suggest a correction / add a memory
        </button>
      ) : (
        <div className="contrib-composer">
          <p className="contrib-composer-note">
            Corrections and memories are reviewed before they change the record.
            Nothing you write here goes public until verified.
          </p>
          <textarea
            className="contrib-textarea"
            value={body}
            maxLength={1000}
            rows={4}
            onChange={(e) => setBody(e.target.value)}
            placeholder="What should be corrected or added? Be specific — a date, a name, a moment you remember."
            autoFocus
          />
          {body.length > 900 && (
            <span className="contrib-count">{1000 - body.length}</span>
          )}
          {rejected && <p className="contrib-error">{rejected}</p>}
          <div className="contrib-actions">
            <button className="contrib-cancel" onClick={() => { setOpen(false); setBody(''); }}>
              Cancel
            </button>
            <button
              className={`contrib-submit${body.trim() ? ' ready' : ''}`}
              onClick={handleSubmit}
              disabled={!body.trim() || submitting}
            >
              {submitting ? 'Sending…' : 'Submit for review'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const EntryPage = ({
  entry,
  onOpen,
  onBack,
  onOpenYear,
  backLabel = 'Back',
  trail,
}: {
  entry: CodexEntry;
  onOpen: (id: string) => void;
  onBack: () => void;
  /** Open the year view for a timeline year — every year is a doorway. */
  onOpenYear?: (year: string) => void;
  /** Label for the back button — names where this step returns to. */
  backLabel?: string;
  /** The full ancestor path for the "where am I" breadcrumb. */
  trail?: string[];
}) => {
  const fiction = entry.continuity === 'sanctioned-fiction';
  const v = entry.verification;
  return (
    <div className="screen detail-screen entry-screen">
      <DetailHeader
        onBack={onBack}
        backLabel={backLabel}
        trail={trail}
        right={
          <ShareButton
            ghost
            label="Share"
            moment={{
              title: `The Cannon — ${entry.title}`,
              text: `${entry.title}${entry.subtitle ? ` · ${entry.subtitle}` : ''} — ${entry.lede}`,
              url: `${CANONICAL}?e=${encodeURIComponent(entry.id)}`,
            }}
          />
        }
      />

      <header className={`player-head${fiction ? ' player-head--fiction' : ''}`}>
        {entry.hero?.stat && (
          <span className="player-head-num" aria-hidden="true">
            {entry.hero.stat}
          </span>
        )}
        {fiction && <span className="fiction-pill">Sanctioned fiction</span>}
        {entry.subtitle && <span className="player-kicker">{entry.subtitle}</span>}
        <h2 className="player-title">{entry.title}</h2>
      </header>
      <p className="player-lede">{entry.lede}</p>

      {entry.chapters.map((c) => (
        <article key={c.title} className="story-chapter">
          <Rule label={c.title} accent="var(--gold)" />
          <p className="story-text">{c.text}</p>
        </article>
      ))}

      {entry.timeline.length > 0 && (
        <>
          <Rule label="Timeline" />
          <ol className="story-timeline">
            {entry.timeline.map((t, i) => (
              <li key={`${t.year}-${i}`}>
                <YearTag year={t.year} onOpenYear={onOpenYear} />
                <span className="story-event">{t.event}</span>
              </li>
            ))}
          </ol>
        </>
      )}

      {entry.facts.length > 0 && (
        <div className="fact-file">
          {entry.facts.map((f) => (
            <div key={f.label}>
              <em>{f.label}</em>
              <strong>{f.value}</strong>
            </div>
          ))}
        </div>
      )}

      {entry.links.length > 0 && (
        <>
          <Rule label="Connected" accent="#EF0107" />
          <div className="connected-rail">
            {entry.links.map((l) => (
              <button key={l.id} className="honour-chip honour-chip--link" onClick={() => onOpen(l.id)}>
                {l.label} <span aria-hidden="true">→</span>
              </button>
            ))}
          </div>
        </>
      )}

      {v && (
        <p className="provenance">
          {fiction ? 'Sanctioned fiction' : 'Curated'}
          {v.verifiedAt
            ? ` · last verified ${new Date(v.verifiedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
            : ''}
          {v.sources ? ` · ${v.sources} source${v.sources === 1 ? '' : 's'}` : ''}
        </p>
      )}

      <VaultCorrectionBlock entryId={entry.id} />
    </div>
  );
};
