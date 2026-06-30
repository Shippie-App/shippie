export interface LanguagePhrase {
  en: string;
  local: string;
  pronunciation?: string;
}

export interface CityGuide {
  tagline: string;
  vibe: string;
  essentials: {
    currency: string;
    best_rate: string;
    temp_range: string;
    best_months: string;
    language: string;
    water: string;
    water_note?: string;
    power: string;
    tipping: string;
  };
  visa: {
    requirement: string;
    duration: string;
    notes: string;
  };
  transport: Array<{ mode: string; desc: string }>;
  safety: {
    overall: string;
    score: number; // 1-5
    tips: string[];
  };
  hidden_gems: Array<{ name: string; type: string; why: string }>;
  food: {
    must_try: Array<{ name: string; note: string }>;
    budget: string;
    note: string;
  };
  local_tips: string[];
  /** Basic phrases in the city's primary language. Empty array on old/cached guides. */
  language_basics: LanguagePhrase[];
}

/**
 * Build a city guide prompt. Instructs the model to output ONLY JSON,
 * no invented facts, honest visa info for the given passport.
 *
 * When preferences are supplied, the first 5 local_tips are general and the
 * last 5 are tailored to those interests (without labelling them as such).
 */
export function buildGuidePrompt(
  city: string,
  country: string,
  passportCode: string,
  preferences: string[] = [],
): string {
  const tipsInstruction =
    preferences.length > 0
      ? `"local_tips": [
    10 tips total — the FIRST 5 are general practical tips anyone visiting needs;
    the LAST 5 are tailored to a traveller who loves ${preferences.join(', ')} —
    lean those last 5 toward ${preferences.join('/')} (e.g. food→markets/where-locals-eat,
    history→lesser-known historical corners, art→independent galleries/street art districts,
    coffee→third-wave cafés/roasters, music→live-music venues/record shops,
    nightlife→local bars/late-night spots, nature→parks/green escapes,
    markets→street markets/flea markets, architecture→lesser-known buildings/districts,
    outdoors→walks/cycling routes). All 10 must be specific, named, off-the-beaten-track.
    Do NOT label or prefix any tip as "general" or "tailored" — just write the tips.`
      : `"local_tips": [
    10 specific, off-the-beaten-track practical tips — what locals and travel-forum regulars
    actually recommend. Name specific spots, streets, timings, dishes. No tourist-brochure clichés.`;

  return `You are a well-travelled local friend writing honest, specific advice for ${city}, ${country}. A traveller with a ${passportCode} passport is visiting.

Write like someone who actually lives there and is texting a friend who's about to visit:
- Use specific neighbourhood names, real venue names, exact streets where useful
- Give the real best-value move (money, transport, food) with the actual name of the place or service
- Be honest about scams, safety risks, and tipping expectations — don't soften them
- For food: name the dish, name the spot, say why it beats the alternatives
- Forbidden words and phrases: "must-see", "vibrant", "hidden gem", "bustling", "iconic", "world-class", "lively", any tourist-brochure cliché
- No "you'll love" or "don't miss" or "make sure to" — just honest statements
- No AI disclaimers, no "as of my knowledge cutoff", no hedging phrases

CRITICAL: Output ONLY valid JSON, nothing else. No prose, no markdown fences.

The JSON must match this exact schema:
{
  "tagline": "short evocative tagline for the city",
  "vibe": "one of: urban|coastal|mountain|desert|historic|island",
  "essentials": {
    "currency": "currency name and symbol",
    "best_rate": "where to get the best exchange rate",
    "temp_range": "typical temperature range",
    "best_months": "best months to visit",
    "language": "primary language",
    "water": "tap water safety",
    "power": "plug type and voltage",
    "tipping": "tipping culture"
  },
  "visa": {
    "requirement": "visa requirement for a ${passportCode} passport holder — be accurate",
    "duration": "allowed stay duration",
    "notes": "practical notes on entry"
  },
  "transport": [
    { "mode": "transport mode name", "desc": "practical description" }
  ],
  "safety": {
    "overall": "safety summary phrase",
    "score": 4,
    "tips": ["specific safety tip 1", "specific safety tip 2", "specific safety tip 3"]
  },
  "hidden_gems": [
    { "name": "place name", "type": "Neighbourhood|Market|Viewpoint|Garden|Escape|District|Nightlife|Quiet", "why": "why it's worth it" }
  ],
  "food": {
    "must_try": [
      { "name": "dish name", "note": "where/how to eat it" }
    ],
    "budget": "rough budget guide",
    "note": "general food culture note"
  },
  ${tipsInstruction}
  ],
  "language_basics": [
    { "en": "hello", "local": "the word in the primary language", "pronunciation": "simple phonetic hint (e.g. kohn-nee-chee-wah)" },
    { "en": "thank you", "local": "...", "pronunciation": "..." },
    { "en": "yes", "local": "...", "pronunciation": "..." },
    { "en": "no", "local": "...", "pronunciation": "..." },
    { "en": "please", "local": "...", "pronunciation": "..." },
    { "en": "how much?", "local": "...", "pronunciation": "..." },
    { "en": "excuse me", "local": "...", "pronunciation": "..." },
    { "en": "goodbye", "local": "...", "pronunciation": "..." }
  ]
}

Rules:
- Invent NOTHING — only accurate, verifiable facts
- safety.score must be a number 1-5 (5 = safest)
- hidden_gems must have at least 2 items
- food.must_try must have at least 2 items
- local_tips must have EXACTLY 10 items
- transport must have at least 2 items
- language_basics must have EXACTLY 8 items covering: hello, thank you, yes, no, please, how much, excuse me, goodbye
- For language_basics: if the language uses a non-Latin script, provide both the native script in "local" AND the phonetic pronunciation in "pronunciation"; if Latin script, "local" is the word and "pronunciation" is a simple phonetic hint
- JSON only, no other text`;
}

/**
 * Repair a TRUNCATED JSON fragment (the model frequently stops mid-object): close
 * any dangling string, drop a trailing comma or a key that never got its value,
 * then append the closers for every still-open `{`/`[`. This recovers the fields
 * that DID complete before the cut-off (the rest are field-defaulted downstream).
 */
function closeTruncatedJson(fragment: string): string {
  let inStr = false;
  let esc = false;
  const stack: string[] = [];
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let s = fragment;
  if (inStr) s += '"'; // close a string cut off mid-value
  s = s.replace(/[\s,]*$/, ''); // trailing whitespace / comma
  s = s.replace(/"[^"]*"\s*:\s*$/, ''); // a key with no value yet
  s = s.replace(/[\s,]*$/, '');
  while (stack.length) s += stack.pop(); // close open arrays/objects, innermost first
  return s;
}

/**
 * Strip markdown code fences + prose, then return the first JSON object — handling
 * BOTH a balanced `{ }` block and a truncated one (repaired via closeTruncatedJson).
 * Tolerates trailing commas and smart quotes.
 */
function extractJson(text: string): Record<string, unknown> | null {
  if (typeof text !== 'string' || !text.trim()) return null;

  // Strip ```json … ``` / ``` … ``` fences (incl. an unterminated opening fence)
  let cleaned = text
    .replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1')
    .replace(/```(?:json)?\s*/g, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();

  const start = cleaned.indexOf('{');
  if (start === -1) return null;

  // Find the first balanced { } block, ignoring braces inside strings.
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = -1;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }

  // Balanced → slice it; truncated (no close) → repair the fragment.
  const candidates =
    end !== -1
      ? [cleaned.slice(start, end + 1), closeTruncatedJson(cleaned.slice(start))]
      : [closeTruncatedJson(cleaned.slice(start))];

  for (const c of candidates) {
    const stripped = c.replace(/,(\s*[}\]])/g, '$1'); // trailing commas before } ]
    try {
      const obj = JSON.parse(stripped);
      if (obj && typeof obj === 'object') return obj as Record<string, unknown>;
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v : fallback;
}

function toArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function clampScore(v: unknown): number {
  const n = Number(v);
  if (isNaN(n) || n < 1 || n > 5) return 3;
  return n;
}

/**
 * Parse and leniently repair a raw AI response string → CityGuide.
 * Returns null only if the output cannot be parsed as an object at all,
 * or is essentially empty/junk (no tagline, no essentials, no gems, no tips).
 * Never throws — callers receive null → 502.
 */
export function parseGuide(raw: string, cityName?: string): CityGuide | null {
  const obj = extractJson(raw);
  if (!obj || typeof obj !== 'object') return null;

  // Tagline fallback
  const taglineFallback = cityName
    ? `A traveller's guide to ${cityName}.`
    : "A traveller's guide.";

  const tagline = str(obj.tagline, taglineFallback);
  const vibe = str(obj.vibe, 'cultural');

  // Essentials — fill any missing/non-string keys with '—'
  const rawEss = (obj.essentials && typeof obj.essentials === 'object')
    ? (obj.essentials as Record<string, unknown>)
    : {};
  const essentials: CityGuide['essentials'] = {
    currency:    str(rawEss.currency,    '—'),
    best_rate:   str(rawEss.best_rate,   '—'),
    temp_range:  str(rawEss.temp_range,  '—'),
    best_months: str(rawEss.best_months, '—'),
    language:    str(rawEss.language,    '—'),
    water:       str(rawEss.water,       '—'),
    power:       str(rawEss.power,       '—'),
    tipping:     str(rawEss.tipping,     '—'),
  };
  if (typeof rawEss.water_note === 'string' && rawEss.water_note.trim()) {
    essentials.water_note = rawEss.water_note;
  }

  // Visa
  const rawVisa = (obj.visa && typeof obj.visa === 'object')
    ? (obj.visa as Record<string, unknown>)
    : {};
  const visa: CityGuide['visa'] = {
    requirement: str(rawVisa.requirement, 'Check official sources'),
    duration:    str(rawVisa.duration,    '—'),
    notes:       typeof rawVisa.notes === 'string' ? rawVisa.notes : '',
  };

  // Transport — coerce to array; leave [] if empty
  const transport = toArray<{ mode: string; desc: string }>(obj.transport);

  // Safety
  const rawSafety = (obj.safety && typeof obj.safety === 'object')
    ? (obj.safety as Record<string, unknown>)
    : {};
  const safety: CityGuide['safety'] = {
    overall: str(rawSafety.overall, 'Use normal caution'),
    score:   clampScore(rawSafety.score),
    tips:    toArray<string>(rawSafety.tips),
  };

  // Hidden gems — drop malformed entries lacking a name
  const rawGems = toArray<unknown>(obj.hidden_gems);
  const hidden_gems: CityGuide['hidden_gems'] = rawGems
    .filter(
      (g): g is Record<string, unknown> =>
        !!g &&
        typeof g === 'object' &&
        typeof (g as Record<string, unknown>).name === 'string' &&
        !!((g as Record<string, unknown>).name as string).trim(),
    )
    .map((g) => ({
      name: g.name as string,
      type: str(g.type, 'Neighbourhood'),
      why:  str(g.why, ''),
    }));

  // Food
  const rawFood = (obj.food && typeof obj.food === 'object')
    ? (obj.food as Record<string, unknown>)
    : {};
  const food: CityGuide['food'] = {
    must_try: toArray<{ name: string; note: string }>(rawFood.must_try),
    budget:   str(rawFood.budget, ''),
    note:     str(rawFood.note,   ''),
  };

  // Local tips
  const local_tips = toArray<string>(obj.local_tips);

  // Language basics — default to [] when absent (old/cached guides compatibility)
  const rawLangBasics = toArray<unknown>(obj.language_basics);
  const language_basics: CityGuide['language_basics'] = rawLangBasics
    .filter(
      (p): p is Record<string, unknown> =>
        !!p &&
        typeof p === 'object' &&
        typeof (p as Record<string, unknown>).en === 'string' &&
        typeof (p as Record<string, unknown>).local === 'string',
    )
    .map((p) => {
      const phrase: LanguagePhrase = {
        en: (p.en as string).trim(),
        local: (p.local as string).trim(),
      };
      if (typeof p.pronunciation === 'string' && p.pronunciation.trim()) {
        phrase.pronunciation = p.pronunciation.trim();
      }
      return phrase;
    });

  // Junk detection: return null only if the response is completely empty/useless
  const hasTagline = tagline !== taglineFallback;
  const hasEssentials = Object.values(essentials).some((v) => v !== '—');
  const hasGems = hidden_gems.length > 0;
  const hasTips = local_tips.length > 0;

  if (!hasTagline && !hasEssentials && !hasGems && !hasTips) {
    return null;
  }

  return { tagline, vibe, essentials, visa, transport, safety, hidden_gems, food, local_tips, language_basics };
}
