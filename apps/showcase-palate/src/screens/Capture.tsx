// palate. — Capture screen
// Three capture modes:
//   1. URL import  (online-only; fetches page, extracts schema.org Recipe JSON-LD)
//   2. Paste       (offline; parseRecipeText)
//   3. Manual      (offline; title + raw text)
//
// The offline floor (paste/manual) is NEVER affected by online status.

import React, { useState, useEffect } from 'react';
import { parseRecipeText } from '../lib/parse.ts';
import { parseSchemaOrgRecipe } from '../lib/url-import.ts';
import { extractRecipeTextFromFile, runRecipeImageOcr, type RecipeScanProgress } from '../lib/recipe-scan.ts';
import { createRootVersion } from '../lib/lineage.ts';
import type { Recipe, RecipeVersion } from '../lib/types.ts';

// ── Pure helpers (exported for unit tests) ────────────────────────────────────

/**
 * URL import is only available when online.
 * Pure function so it's testable without a DOM.
 */
export function canImportUrl(online: boolean): boolean {
  return online;
}

// ── Screen ────────────────────────────────────────────────────────────────────

type Mode = 'url' | 'paste' | 'scan';

interface Props {
  onSave: (recipe: Recipe, rootVersion: RecipeVersion) => void;
  onCancel: () => void;
}

export function Capture({ onSave, onCancel }: Props) {
  const [mode, setMode] = useState<Mode>('paste');
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  // Track online/offline transitions
  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Auto-switch out of URL mode when going offline — no point staying there.
  useEffect(() => {
    if (!online && mode === 'url') setMode('paste');
  }, [online, mode]);

  // ── Paste/manual state ──────────────────────────────────────────────────────
  const [text, setText] = useState('');
  const [titleOverride, setTitleOverride] = useState('');

  // ── File/photo scan state ──────────────────────────────────────────────────
  const [scanText, setScanText] = useState('');
  const [scanFileName, setScanFileName] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<RecipeScanProgress | null>(null);

  // ── URL import state ────────────────────────────────────────────────────────
  const [url, setUrl] = useState('');
  const [importing, setImporting] = useState(false);

  // ── Shared error ────────────────────────────────────────────────────────────
  const [error, setError] = useState('');

  // ── Handlers ────────────────────────────────────────────────────────────────

  function saveRecipeFromRaw(rawText: string, emptyMessage = 'Paste or type a recipe first.') {
    const raw = rawText.trim();
    if (!raw) {
      setError(emptyMessage);
      return;
    }
    try {
      const recipe = parseRecipeText(
        raw,
        titleOverride.trim() ? { title: titleOverride.trim() } : undefined,
      );
      const rootVersion = createRootVersion(recipe);
      onSave(recipe, rootVersion);
    } catch {
      setError(
        'Could not parse the recipe. Try pasting it with an "Ingredients:" header.',
      );
    }
  }

  function handlePasteSubmit() {
    saveRecipeFromRaw(text);
  }

  function handleScanSubmit() {
    saveRecipeFromRaw(scanText, 'Scan or choose a recipe file first.');
  }

  async function handleScanFile(file: File | null | undefined) {
    if (!file) return;
    setError('');
    setScanText('');
    setScanFileName(file.name);
    setScanProgress({ phase: 'reading' });
    setScanning(true);
    try {
      const result = await extractRecipeTextFromFile(file, {
        runImageOcr: runRecipeImageOcr,
        onProgress: setScanProgress,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setScanText(result.text);
    } finally {
      setScanning(false);
    }
  }

  async function handleUrlImport() {
    if (!canImportUrl(online)) return;
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError('Enter a recipe URL first.');
      return;
    }
    setError('');
    setImporting(true);
    try {
      // NOTE: This is a plain browser fetch. Most recipe sites block cross-origin
      // requests (CORS), so this will silently fail with a TypeError in practice.
      // No Shippie SDK proxy exists for external URLs; paste mode is the reliable
      // fallback.
      let response: Response;
      try {
        response = await fetch(trimmedUrl);
      } catch (err) {
        // TypeError ("Failed to fetch") almost always means a CORS block or
        // network-level refusal — not a connection problem on the user's end.
        if (err instanceof TypeError) {
          setError(
            "That site blocks cross-origin imports. Paste the recipe text instead — it works offline too.",
          );
        } else {
          setError('Failed to reach that page. Check your connection or paste the recipe text instead.');
        }
        return;
      }
      if (!response.ok) {
        setError(`Could not fetch that page (${response.status}). Check the URL and try again.`);
        return;
      }
      const html = await response.text();
      const recipe = parseSchemaOrgRecipe(html);
      if (!recipe) {
        setError(
          "Couldn't find a recipe on that page. Try pasting the recipe text instead.",
        );
        return;
      }
      const rootVersion = createRootVersion(recipe);
      onSave(recipe, rootVersion);
    } finally {
      setImporting(false);
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="capture-screen">
      <div className="capture-header">
        <button type="button" className="capture-back-btn" onClick={onCancel}>
          ← back
        </button>
        <h2 className="capture-title">add recipe</h2>
      </div>

      {/* Mode toggle */}
      <div className="capture-mode-tabs">
        <button
          type="button"
          className={`capture-mode-tab${mode === 'paste' ? ' capture-mode-tab--active' : ''}`}
          onClick={() => { setMode('paste'); setError(''); }}
        >
          paste / type
        </button>
        <button
          type="button"
          className={`capture-mode-tab${mode === 'url' ? ' capture-mode-tab--active' : ''}`}
          onClick={() => { setMode('url'); setError(''); }}
          disabled={!canImportUrl(online)}
          title={canImportUrl(online) ? undefined : 'Needs an internet connection'}
        >
          from URL
          {!canImportUrl(online) && <span className="capture-offline-badge"> (offline)</span>}
        </button>
        <button
          type="button"
          className={`capture-mode-tab${mode === 'scan' ? ' capture-mode-tab--active' : ''}`}
          onClick={() => { setMode('scan'); setError(''); }}
        >
          photo / file
        </button>
      </div>

      {/* ── URL import mode ─────────────────────────────────────────────────── */}
      {mode === 'url' && (
        <>
          {!canImportUrl(online) ? (
            <p className="capture-offline-notice">
              URL import needs an internet connection. Switching to paste mode…
            </p>
          ) : (
            <>
              <div className="capture-field">
                <label className="capture-label" htmlFor="capture-url">
                  recipe page URL
                </label>
                <input
                  id="capture-url"
                  className="capture-input"
                  type="url"
                  placeholder="https://example.com/my-banana-bread"
                  value={url}
                  onChange={(e) => { setUrl(e.target.value); setError(''); }}
                  disabled={importing}
                />
              </div>

              {error && <p className="capture-error">{error}</p>}

              <div className="capture-actions">
                <button
                  type="button"
                  className="capture-save-btn"
                  onClick={handleUrlImport}
                  disabled={importing || !url.trim()}
                >
                  {importing ? 'importing…' : 'import recipe'}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {/* ── Paste / type mode ──────────────────────────────────────────────── */}
      {mode === 'paste' && (
        <>
          <div className="capture-field">
            <label className="capture-label" htmlFor="capture-title-override">
              title <span className="capture-optional">(optional override)</span>
            </label>
            <input
              id="capture-title-override"
              className="capture-input"
              type="text"
              placeholder="e.g. Mum's shortbread"
              value={titleOverride}
              onChange={(e) => { setTitleOverride(e.target.value); setError(''); }}
            />
          </div>

          <div className="capture-field">
            <label className="capture-label" htmlFor="capture-text">
              paste or type your recipe
            </label>
            <textarea
              id="capture-text"
              className="capture-textarea"
              placeholder={
                'Banana Bread\n\nIngredients:\n3 ripe bananas\n200 g flour\n...\n\nMethod:\n1. Mash bananas.\n2. Mix in flour...'
              }
              value={text}
              onChange={(e) => { setText(e.target.value); setError(''); }}
              rows={16}
            />
          </div>

          {error && <p className="capture-error">{error}</p>}

          <div className="capture-actions">
            <button
              type="button"
              className="capture-save-btn"
              onClick={handlePasteSubmit}
            >
              save recipe
            </button>
          </div>
        </>
      )}

      {/* ── Photo / screenshot / file scan mode ───────────────────────────── */}
      {mode === 'scan' && (
        <>
          <div className="capture-field">
            <span className="capture-label" id="capture-file-label">recipe photo or file</span>
            <label className="capture-file-drop" aria-labelledby="capture-file-label">
              <input
                type="file"
                accept=".txt,.md,.markdown,.html,.htm,text/plain,text/markdown,text/html,image/*"
                onChange={(event) => void handleScanFile(event.currentTarget.files?.[0])}
                disabled={scanning}
              />
              <span>{scanFileName || 'choose screenshot, photo, text, or HTML'}</span>
            </label>
            {scanProgress && (
              <p className="capture-scan-status" aria-live="polite">
                {scanStatusLabel(scanProgress)}
              </p>
            )}
          </div>

          <div className="capture-field">
            <label className="capture-label" htmlFor="capture-scan-text">
              extracted recipe
            </label>
            <textarea
              id="capture-scan-text"
              className="capture-textarea"
              placeholder="Scanned recipe text will appear here."
              value={scanText}
              onChange={(e) => { setScanText(e.target.value); setError(''); }}
              rows={14}
              disabled={scanning}
            />
          </div>

          {error && <p className="capture-error">{error}</p>}

          <div className="capture-actions">
            <button
              type="button"
              className="capture-save-btn"
              onClick={handleScanSubmit}
              disabled={scanning || !scanText.trim()}
            >
              save recipe
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function scanStatusLabel(progress: RecipeScanProgress): string {
  if (progress.phase === 'reading') return 'Reading file.';
  if (progress.phase === 'ocr-loading') return 'Starting on-device OCR.';
  if (progress.phase === 'ocr-progress') {
    const pct = typeof progress.progress === 'number' ? ` ${Math.round(progress.progress)}%` : '';
    return `Reading image${pct}.`;
  }
  return 'Ready to review.';
}
