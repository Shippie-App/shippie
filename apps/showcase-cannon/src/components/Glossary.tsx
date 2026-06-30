/**
 * Learn the club — plain UK-English terms and chants for newcomers. Verified
 * items render as a calm disclosure list (term + one-line gloss; tap to expand
 * the honest 1–2 sentence answer). A quiet composer lets a fan ask about a word
 * or suggest a chant;
 * submissions are held for review and never shown to others until verified. The
 * caller's own pending submission shows as "In review". No popularity, no
 * counts — just learning, calmly.
 */
import { useState } from 'react';
import { Rule } from './chrome';
import { fetchContributions, submitContribution, type Contribution } from '../lib/api';
import type { GlossaryFeed, GlossaryTerm } from '../lib/types';

type GlossaryKind = NonNullable<GlossaryTerm['kind']>;

const kindLabel = (kind?: GlossaryTerm['kind']) => (kind === 'chant' ? 'Chant' : 'Word');

const GlossaryRow = ({
  term,
  short,
  body,
  kind,
}: {
  term: string;
  short: string;
  body: string;
  kind?: GlossaryTerm['kind'];
}) => {
  const [open, setOpen] = useState(false);
  return (
    <div className={`glossary-row glossary-row--${kind ?? 'term'}${open ? ' open' : ''}`}>
      <button
        className="glossary-row-head"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="glossary-kicker">{kindLabel(kind)}</span>
        <span className="glossary-term">{term}</span>
        <span className="glossary-short">{short}</span>
        <span className="glossary-chev" aria-hidden="true">{open ? '–' : '+'}</span>
      </button>
      {open && <p className="glossary-body">{body}</p>}
    </div>
  );
};

const SuggestTerm = () => {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<GlossaryKind>('term');
  const [term, setTerm] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [myPending, setMyPending] = useState<Contribution | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);

  const handleSubmit = async () => {
    const subjectId = term.trim();
    const text = body.trim();
    if (!subjectId || !text || submitting) return;
    setSubmitting(true);
    // Keep the existing glossary review queue; prefix chants so moderation can
    // tell the two submission types apart without a migration.
    const result = await submitContribution('glossary', kind === 'chant' ? `chant:${subjectId}` : subjectId, text);
    setSubmitting(false);
    if (result.ok) {
      // Reflect the caller's own pending submission immediately as "In review".
      const existing = await fetchContributions('glossary', subjectId);
      const mine = existing.find((c) => c.mine && c.status === 'pending') ?? null;
      if (mine) setMyPending(mine);
      else setSubmitted(true);
      setTerm('');
      setBody('');
      setKind('term');
      setOpen(false);
    } else {
      const msg =
        result.rejected === 'rate-limited'
          ? 'Give it a moment, then try again.'
          : result.rejected === 'too-long'
            ? 'Too long — keep it under 1000 characters.'
            : "Couldn't send that just now — check your connection.";
      setRejected(msg);
      setTimeout(() => setRejected(null), 3200);
    }
  };

  if (myPending) {
    return (
      <div className="glossary-suggest contrib-pending">
        <span className="contrib-pending-label">In review</span>
        <p className="glossary-pending-term">{myPending.subjectId}</p>
        <p className="contrib-report-body contrib-report-body--dim">{myPending.body}</p>
      </div>
    );
  }

  if (submitted) {
    return (
      <p className="glossary-suggest contrib-thanks">
        Thanks — additions are checked before they appear.
      </p>
    );
  }

  return (
    <div className="glossary-suggest">
      {!open ? (
        <button className="contrib-trigger" onClick={() => setOpen(true)}>
          Suggest a word or chant
        </button>
      ) : (
        <div className="contrib-composer">
          <div className="glossary-kind-toggle" role="group" aria-label="Suggestion type">
            {(['term', 'chant'] as GlossaryKind[]).map((k) => (
              <button
                key={k}
                className={`glossary-kind-btn${kind === k ? ' active' : ''}`}
                onClick={() => setKind(k)}
                type="button"
              >
                {k === 'chant' ? 'Chant' : 'Word'}
              </button>
            ))}
          </div>
          <p className="contrib-composer-note">
            Ask about a phrase, add a chant, or suggest a clearer answer. Everything
            is checked before it appears.
          </p>
          <input
            className="glossary-term-input"
            value={term}
            maxLength={80}
            onChange={(e) => setTerm(e.target.value)}
            placeholder={kind === 'chant' ? 'Chant name — e.g. “North London Forever”' : 'Word or question — e.g. “false nine”'}
            aria-label={kind === 'chant' ? 'Chant name' : 'Word or question'}
            autoFocus
          />
          <textarea
            className="contrib-textarea"
            value={body}
            maxLength={1000}
            rows={3}
            onChange={(e) => setBody(e.target.value)}
            placeholder={kind === 'chant' ? 'Where fans hear it, what it means, and any context. No full lyrics.' : 'Your plain English answer — one or two useful sentences.'}
            aria-label={kind === 'chant' ? 'Suggested chant context' : 'Suggested answer'}
          />
          {body.length > 900 && <span className="contrib-count">{1000 - body.length}</span>}
          {rejected && <p className="contrib-error">{rejected}</p>}
          <div className="contrib-actions">
            <button
              className="contrib-cancel"
              onClick={() => { setOpen(false); setTerm(''); setBody(''); setKind('term'); }}
            >
              Cancel
            </button>
            <button
              className={`contrib-submit${term.trim() && body.trim() ? ' ready' : ''}`}
              onClick={handleSubmit}
              disabled={!term.trim() || !body.trim() || submitting}
            >
              {submitting ? 'Sending…' : 'Submit for review'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const GlossaryBlock = ({ glossary }: { glossary: GlossaryFeed }) => {
  const terms = glossary.terms ?? [];
  const words = terms.filter((t) => (t.kind ?? 'term') === 'term');
  const chants = terms.filter((t) => t.kind === 'chant');
  const groups: Array<{ key: GlossaryKind; label: string; items: GlossaryTerm[] }> = [
    { key: 'term' as const, label: 'Words', items: words },
    { key: 'chant' as const, label: 'Chants', items: chants },
  ].filter((g) => g.items.length > 0);
  return (
    <div className="glossary-block">
      <Rule label="Learn the club" accent="var(--gold)" />
      <p className="glossary-intro">Short Arsenal meanings and terrace context in plain UK English.</p>
      <div className="glossary-list">
        {groups.map((group) => (
          <section key={group.key} className="glossary-group" aria-label={group.label}>
            <div className="glossary-group-head">
              <span>{group.label}</span>
              <em>{group.items.length}</em>
            </div>
            {group.items.map((t) => (
              <GlossaryRow key={`${t.kind ?? 'term'}:${t.term}`} term={t.term} short={t.short} body={t.body} kind={t.kind} />
            ))}
          </section>
        ))}
      </div>
      <SuggestTerm />
    </div>
  );
};
