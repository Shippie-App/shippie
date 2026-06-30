// palate. — DiffView component
// Renders a RecipeDiff as a list of coloured rows using design tokens.
// Also exports the pure `formatDiff` helper which is tested independently.

import React from 'react';
import type { RecipeDiff } from '../lib/recipe-types.ts';

// ─── types ───────────────────────────────────────────────────────────────────

export type DiffRowKind = 'added' | 'removed' | 'changed' | 'step-changed';

export interface DiffRow {
  kind: DiffRowKind;
  /** Ingredient name (e.g. 'flour') or positional label (e.g. 'step 3'). */
  label: string;
  /** Previous value — present for 'changed' and 'step-changed'. */
  from?: string;
  /** Next value — present for 'changed' and 'step-changed'. */
  to?: string;
}

export type DiffRows = DiffRow[];

// ─── pure helper ─────────────────────────────────────────────────────────────

/**
 * Convert a RecipeDiff into a flat list of typed rows, ordered:
 * added → removed → changed → step-changed.
 *
 * Returns an empty array when the diff has no changes.
 */
export function formatDiff(diff: RecipeDiff): DiffRows {
  const rows: DiffRows = [];
  for (const name of diff.ingredientsAdded) {
    rows.push({ kind: 'added', label: name });
  }
  for (const name of diff.ingredientsRemoved) {
    rows.push({ kind: 'removed', label: name });
  }
  for (const ch of diff.ingredientsChanged) {
    rows.push({ kind: 'changed', label: ch.name, from: ch.from, to: ch.to });
  }
  for (const ch of diff.stepsChanged) {
    rows.push({ kind: 'step-changed', label: `step ${ch.index + 1}`, from: ch.from, to: ch.to });
  }
  return rows;
}

// ─── component ───────────────────────────────────────────────────────────────

interface Props {
  diff: RecipeDiff;
  className?: string;
}

/**
 * Renders a RecipeDiff as terracotta (removed/from) + sage (added/to) rows.
 * Returns null when the diff is empty so callers can guard cleanly.
 */
export function DiffView({ diff, className }: Props) {
  const rows = formatDiff(diff);
  if (rows.length === 0) return null;

  return (
    <div
      className={`diff-view${className ? ` ${className}` : ''}`}
      style={{ fontSize: 13, lineHeight: '1.6', padding: '4px 0' }}
    >
      {rows.map((row, i) => {
        if (row.kind === 'added') {
          return (
            <div
              key={i}
              className="diff-row diff-row--added"
              style={{ color: 'var(--sage)', marginBottom: 2 }}
            >
              + {row.label}
            </div>
          );
        }
        if (row.kind === 'removed') {
          return (
            <div
              key={i}
              className="diff-row diff-row--removed"
              style={{ color: 'var(--terracotta)', marginBottom: 2 }}
            >
              − {row.label}
            </div>
          );
        }
        if (row.kind === 'changed') {
          return (
            <div
              key={i}
              className="diff-row diff-row--changed"
              style={{ color: 'var(--secondary)', marginBottom: 2 }}
            >
              {row.label}:{' '}
              <span style={{ color: 'var(--terracotta)' }}>{row.from}</span>
              {' → '}
              <span style={{ color: 'var(--sage)' }}>{row.to}</span>
            </div>
          );
        }
        // step-changed
        {
          const truncate = (s: string | undefined, max = 40) =>
            s && s.length > max ? `${s.slice(0, max)}…` : (s ?? '');
          return (
            <div
              key={i}
              className="diff-row diff-row--step-changed"
              style={{ color: 'var(--secondary)', marginBottom: 2 }}
            >
              {row.label}:{' '}
              <span style={{ color: 'var(--terracotta)' }}>{truncate(row.from)}</span>
              {' → '}
              <span style={{ color: 'var(--sage)' }}>{truncate(row.to)}</span>
            </div>
          );
        }
      })}
    </div>
  );
}
