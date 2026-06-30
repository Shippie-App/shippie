// palate. — shared recipe discover
// Browse shared recipes from the publish transport + seeded examples.

import { useCallback, useEffect, useState } from 'react';
import { scorePublished, type LeaderboardSort, type PublishedRecipe } from '../lib/publish.ts';

export function mergeDiscoverRows(
  published: PublishedRecipe[],
  seeds: PublishedRecipe[],
  sort: LeaderboardSort,
): PublishedRecipe[] {
  const seen = new Set(published.map((recipe) => recipe.id));
  const merged = [...published, ...seeds.filter((seed) => !seen.has(seed.id))];
  return scorePublished(merged, sort);
}

const SORTS: { key: LeaderboardSort; label: string }[] = [
  { key: 'most-cooked', label: 'Most cooked' },
  { key: 'most-remixed', label: 'Most remixed' },
  { key: 'highest-rated', label: 'Highest rated' },
  { key: 'newest', label: 'Newest' },
];

interface Props {
  loadPublished: (sort: LeaderboardSort) => Promise<PublishedRecipe[]>;
  seededExamples: PublishedRecipe[];
  onImport: (published: PublishedRecipe) => void;
  onBack: () => void;
}

type Status = 'loading' | 'ready' | 'error';

export function SharedDiscover({ loadPublished, seededExamples, onImport, onBack }: Props) {
  const [sort, setSort] = useState<LeaderboardSort>('most-cooked');
  const [status, setStatus] = useState<Status>('loading');
  const [rows, setRows] = useState<PublishedRecipe[]>([]);
  const [imported, setImported] = useState<Set<string>>(new Set());

  const refresh = useCallback(
    async (which: LeaderboardSort) => {
      setStatus('loading');
      try {
        const published = await loadPublished(which);
        setRows(mergeDiscoverRows(published, seededExamples, which));
        setStatus('ready');
      } catch {
        setStatus('error');
      }
    },
    [loadPublished, seededExamples],
  );

  useEffect(() => {
    void refresh(sort);
  }, [sort, refresh]);

  function handleImport(row: PublishedRecipe) {
    onImport(row);
    setImported((prev) => new Set(prev).add(row.id));
  }

  return (
    <div className="shared-discover-screen">
      <div className="discover-header">
        <button type="button" className="recipe-back-btn" onClick={onBack}>
          ← back
        </button>
        <div>
          <span className="shelf-kicker">Recipe remix studio</span>
          <h2 className="shelf-title">shared recipes</h2>
        </div>
      </div>

      <div className="discover-sort" role="tablist" aria-label="Sort shared recipes">
        {SORTS.map((option) => (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={sort === option.key}
            className={`discover-sort-btn${sort === option.key ? ' active' : ''}`}
            onClick={() => setSort(option.key)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {status === 'loading' && (
        <div className="discover-state" aria-live="polite">
          <p>Loading shared recipes...</p>
        </div>
      )}

      {status === 'error' && (
        <div className="discover-state">
          <p>Couldn't load shared recipes.</p>
          <button type="button" className="shelf-add-btn" onClick={() => void refresh(sort)}>
            Try again
          </button>
        </div>
      )}

      {status === 'ready' && rows.length === 0 && (
        <div className="discover-state">
          <h3>Nothing shared yet.</h3>
          <p>Publish a recipe from its page and it'll appear here for you to re-import.</p>
        </div>
      )}

      {status === 'ready' && rows.length > 0 && (
        <ul className="discover-list">
          {rows.map((row) => {
            const wasImported = imported.has(row.id);
            const avg = row.ratingStats.count > 0 ? row.ratingStats.avg.toFixed(1) : '-';
            return (
              <li key={row.id} className="shared-discover-card">
                <div className="discover-card-main">
                  <span className="shared-discover-title">{row.title}</span>
                  <span className="discover-card-by">by {row.authorDisplayName}</span>
                  <div className="discover-card-stats">
                    <span>{row.cookCount} cooked</span>
                    <span>{row.importCount} remixed</span>
                    <span>rating {avg}{row.ratingStats.count > 0 ? ` (${row.ratingStats.count})` : ''}</span>
                  </div>
                  {row.tags.length > 0 && (
                    <div className="publish-chips">
                      {row.tags.map((tag) => (
                        <span key={tag} className="publish-chip">{tag}</span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="discover-import-btn"
                  onClick={() => handleImport(row)}
                  disabled={wasImported}
                >
                  {wasImported ? 'Imported' : 'Import'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
