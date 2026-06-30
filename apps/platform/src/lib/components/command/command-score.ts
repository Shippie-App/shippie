/**
 * Forgiving fuzzy command scorer for the ⌘K command palette.
 *
 * Port of the well-known `command-score` algorithm used by cmdk
 * (paco coursey) — https://github.com/pacocoursey/cmdk — which is itself
 * derived from the original `command-score` package by Superhuman:
 * https://github.com/superhuman/command-score
 *
 * The algorithm is a continuous fuzzy matcher that walks `text` looking for
 * the characters of `query` in order. It is case-insensitive, tolerant of a
 * single adjacent transposition (e.g. "oepn" → "Open"), and awards bonuses
 * for matches that begin a word, a camelCase boundary, are consecutive, or
 * form an acronym. The result is a relevance score in the range 0..1, where
 * 0 means "no match" and 1 means a perfect contiguous match from the start.
 *
 * This module is dependency-free and logic-only.
 */

// Scoring weights — these mirror the upstream command-score constants.
const SCORE_CONTINUE_MATCH = 1;
const SCORE_SPACE_WORD_JUMP = 0.9;
const SCORE_NON_SPACE_WORD_JUMP = 0.8;
const SCORE_CHARACTER_JUMP = 0.17;
const SCORE_TRANSPOSITION = 0.1;
const PENALTY_SKIPPED = 0.999;
const PENALTY_CASE_MISMATCH = 0.9999;
const PENALTY_NOT_COMPLETE = 0.99;

const IS_GAP_REGEXP = /[\\/_+.#"@[({&]/;
const COUNT_GAPS_REGEXP = /[\\/_+.#"@[({&]/g;
const IS_SPACE_REGEXP = /[\s-]/;
const COUNT_SPACE_REGEXP = /[\s-]/g;

function commandScoreInner(
  text: string,
  abbreviation: string,
  lowerText: string,
  lowerAbbreviation: string,
  textIndex: number,
  abbreviationIndex: number,
  memoizedResults: Record<string, number>
): number {
  if (abbreviationIndex === abbreviation.length) {
    if (textIndex === text.length) {
      return SCORE_CONTINUE_MATCH;
    }
    return PENALTY_NOT_COMPLETE;
  }

  const memoizeKey = `${textIndex},${abbreviationIndex}`;
  if (memoizedResults[memoizeKey] !== undefined) {
    return memoizedResults[memoizeKey];
  }

  const abbreviationChar = lowerAbbreviation.charAt(abbreviationIndex);
  let index = lowerText.indexOf(abbreviationChar, textIndex);
  let highScore = 0;

  let score: number;
  let transposedScore: number;
  let wordBreaks: RegExpMatchArray | null;
  let spaceBreaks: RegExpMatchArray | null;

  while (index >= 0) {
    score = commandScoreInner(
      text,
      abbreviation,
      lowerText,
      lowerAbbreviation,
      index + 1,
      abbreviationIndex + 1,
      memoizedResults
    );

    if (score > highScore) {
      if (index === textIndex) {
        score *= SCORE_CONTINUE_MATCH;
      } else if (IS_GAP_REGEXP.test(text.charAt(index - 1))) {
        score *= SCORE_NON_SPACE_WORD_JUMP;
        wordBreaks = text
          .slice(textIndex, index - 1)
          .match(COUNT_GAPS_REGEXP);
        if (wordBreaks && textIndex > 0) {
          score *= Math.pow(PENALTY_SKIPPED, wordBreaks.length);
        }
      } else if (IS_SPACE_REGEXP.test(text.charAt(index - 1))) {
        score *= SCORE_SPACE_WORD_JUMP;
        spaceBreaks = text
          .slice(textIndex, index - 1)
          .match(COUNT_SPACE_REGEXP);
        if (spaceBreaks && textIndex > 0) {
          score *= Math.pow(PENALTY_SKIPPED, spaceBreaks.length);
        }
      } else {
        score *= SCORE_CHARACTER_JUMP;
        if (textIndex > 0) {
          score *= Math.pow(PENALTY_SKIPPED, index - textIndex);
        }
      }

      if (text.charAt(index) !== abbreviation.charAt(abbreviationIndex)) {
        score *= PENALTY_CASE_MISMATCH;
      }
    }

    if (
      (score < SCORE_TRANSPOSITION &&
        lowerText.charAt(index - 1) ===
          lowerAbbreviation.charAt(abbreviationIndex + 1)) ||
      (lowerAbbreviation.charAt(abbreviationIndex + 1) ===
        lowerAbbreviation.charAt(abbreviationIndex) && // allow duplicate letters
        lowerText.charAt(index - 1) !==
          lowerAbbreviation.charAt(abbreviationIndex))
    ) {
      transposedScore = commandScoreInner(
        text,
        abbreviation,
        lowerText,
        lowerAbbreviation,
        index + 1,
        abbreviationIndex + 2,
        memoizedResults
      );

      transposedScore *= SCORE_TRANSPOSITION;

      if (transposedScore > score) {
        score = transposedScore;
      }
    }

    if (score > highScore) {
      highScore = score;
    }

    index = lowerText.indexOf(abbreviationChar, index + 1);
  }

  memoizedResults[memoizeKey] = highScore;
  return highScore;
}

function formatInput(string: string): string {
  // Strip the gap/space characters that the matcher treats specially so they
  // never appear inside the lowercased haystack used for `indexOf`.
  return string.toLowerCase().replace(COUNT_SPACE_REGEXP, ' ');
}

/**
 * Score how well `query` matches `text`, optionally folding in `keywords`
 * (aliases/synonyms) by taking the best score across the text and every
 * keyword. Returns a relevance score in 0..1 (0 = no match).
 *
 * An empty query returns a small positive base score so that — with an empty
 * query — every candidate ranks above a true non-match.
 */
export function commandScore(
  text: string,
  query: string,
  keywords?: string[]
): number {
  // Empty query: everything is a (weak) match so the full list can render.
  if (query.length === 0) {
    return PENALTY_NOT_COMPLETE;
  }

  // Fold keywords into the haystack the way cmdk does: score the text and
  // each keyword, keep the best.
  let textToScore = text;
  if (keywords) {
    textToScore = `${text} ${keywords.join(' ')}`;
  }

  return commandScoreInner(
    textToScore,
    query,
    formatInput(textToScore),
    formatInput(query),
    0,
    0,
    {}
  );
}

export interface RankCommandsOptions {
  /** Extra keyword/alias strings, keyed by item, scored alongside the text. */
  getKeywords?: <T>(item: T) => string[] | undefined;
}

/**
 * Rank `items` against `query`.
 *
 * - When `query` is non-empty: items are sorted by descending score and any
 *   zero-score (non-matching) item is dropped.
 * - When `query` is empty: the original input order is preserved (stable) and
 *   nothing is dropped.
 */
export function rankCommands<T>(
  items: readonly T[],
  getText: (item: T) => string,
  query: string,
  opts?: { getKeywords?: (item: T) => string[] | undefined }
): T[] {
  if (query.length === 0) {
    return items.slice();
  }

  const scored = items.map((item, index) => ({
    item,
    index,
    score: commandScore(getText(item), query, opts?.getKeywords?.(item)),
  }));

  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      // Stable tie-break on original order.
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}
