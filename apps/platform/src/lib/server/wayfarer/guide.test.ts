import { describe, it, expect } from 'vitest';
import { buildGuidePrompt, parseGuide } from './guide.ts';

// A valid guide blob matching the schema (simplified Tokyo data)
const VALID_GUIDE = {
  tagline: 'Order inside the chaos.',
  vibe: 'urban',
  essentials: {
    currency: 'Japanese Yen (¥)',
    best_rate: '7-Eleven ATMs',
    temp_range: '9–26°C',
    best_months: 'Mar–May, Oct–Nov',
    language: 'Japanese',
    water: 'Tap is fine',
    power: 'Type A/B · 100V',
    tipping: 'Never.',
  },
  visa: {
    requirement: 'Visa-free',
    duration: '90 days',
    notes: 'Landing card on arrival.',
  },
  transport: [
    { mode: 'Trains', desc: 'Get a Suica card.' },
    { mode: 'On foot', desc: 'Half the good stuff is in alleys.' },
  ],
  safety: {
    overall: 'Extremely safe',
    score: 5,
    tips: ['Lost wallets get handed in.', 'Watch for the last train.'],
  },
  hidden_gems: [
    { name: 'Golden Gai', type: 'Nightlife', why: 'Tiny bars in a closet.' },
    { name: 'Yanaka', type: 'Neighbourhood', why: 'Old Tokyo.' },
  ],
  food: {
    must_try: [
      { name: 'Standing sushi', note: 'Counter, no reservation.' },
      { name: 'Tonkatsu', note: 'Queue of salarymen = good sign.' },
    ],
    budget: '¥1,000 lunch / ¥4,000 dinner',
    note: 'Tipping is not a thing here.',
  },
  local_tips: [
    'Stand on the left of the escalator.',
    'Carry cash.',
    'Bins barely exist.',
    'One IC card covers trains.',
    'Konbini food is underrated.',
    'Golden Gai for late drinks.',
    'Shimokitazawa for vinyl.',
    'Yanaka for old Tokyo.',
    'Last train is midnight.',
    'Harajuku Takeshita is for teens — Omotesando is for adults.',
  ],
  language_basics: [
    { en: 'hello', local: 'こんにちは', pronunciation: 'kohn-nee-chee-wah' },
    { en: 'thank you', local: 'ありがとう', pronunciation: 'ah-ree-gah-toh' },
    { en: 'yes', local: 'はい', pronunciation: 'hai' },
    { en: 'no', local: 'いいえ', pronunciation: 'ee-eh' },
    { en: 'please', local: 'お願いします', pronunciation: 'oh-neh-gai-shi-mass' },
    { en: 'how much?', local: 'いくらですか?', pronunciation: 'ee-koo-rah des-kah' },
    { en: 'excuse me', local: 'すみません', pronunciation: 'soo-mee-mah-sen' },
    { en: 'goodbye', local: 'さようなら', pronunciation: 'sah-yoh-nah-rah' },
  ],
};

describe('buildGuidePrompt', () => {
  it('contains the city name', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('Tokyo');
  });

  it('contains the country', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('Japan');
  });

  it('contains the passport code', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('GB');
  });

  it('instructs JSON only output', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt.toLowerCase()).toContain('json');
  });

  it('instructs writing like a local friend', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('local friend');
  });

  it('explicitly lists forbidden tourist-brochure phrases including must-see', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('must-see');
    expect(prompt).toContain('Forbidden');
  });

  it('instructs specific venue names', () => {
    const prompt = buildGuidePrompt('Paris', 'France', 'GB');
    expect(prompt).toContain('specific');
  });

  it('requests EXACTLY 10 local_tips (no preferences)', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('EXACTLY 10');
  });

  it('requests 10 tips total when no preferences given', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB', []);
    // Should instruct 10 off-the-beaten-track tips
    expect(prompt).toContain('10 specific, off-the-beaten-track');
  });

  it('instructs 5-general / 5-tailored split when preferences provided', () => {
    const prompt = buildGuidePrompt('Lisbon', 'Portugal', 'GB', ['food', 'coffee']);
    expect(prompt).toContain('FIRST 5 are general');
    expect(prompt).toContain('LAST 5 are tailored');
    expect(prompt).toContain('food');
    expect(prompt).toContain('coffee');
  });

  it('does NOT include tailored instructions when no preferences given', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB', []);
    expect(prompt).not.toContain('FIRST 5 are general');
  });

  it('lists all provided preferences in the tailored instruction', () => {
    const prefs = ['history', 'nightlife', 'markets'];
    const prompt = buildGuidePrompt('Bangkok', 'Thailand', 'US', prefs);
    for (const p of prefs) {
      expect(prompt).toContain(p);
    }
  });
});

describe('parseGuide', () => {
  it('accepts a valid guide blob', () => {
    const guide = parseGuide(JSON.stringify(VALID_GUIDE));
    expect(guide).not.toBeNull();
    expect(guide!.tagline).toBe('Order inside the chaos.');
    expect(guide!.visa.requirement).toBe('Visa-free');
    expect(guide!.safety.score).toBe(5);
  });

  it('accepts JSON wrapped in prose (extracts JSON)', () => {
    const raw = `Here is the guide:\n${JSON.stringify(VALID_GUIDE)}\nEnd.`;
    const guide = parseGuide(raw);
    expect(guide).not.toBeNull();
    expect(guide!.tagline).toBeTruthy();
  });

  it('repairs missing visa — fills defaults instead of failing', () => {
    const { visa: _v, ...noVisa } = VALID_GUIDE;
    const guide = parseGuide(JSON.stringify(noVisa));
    expect(guide).not.toBeNull();
    expect(guide!.visa.requirement).toBe('Check official sources');
    expect(guide!.visa.duration).toBe('—');
    expect(guide!.visa.notes).toBe('');
  });

  it('clamps safety.score = 9 to default 3 (out of 1-5 range)', () => {
    const badGuide = { ...VALID_GUIDE, safety: { ...VALID_GUIDE.safety, score: 9 } };
    const guide = parseGuide(JSON.stringify(badGuide));
    expect(guide).not.toBeNull();
    expect(guide!.safety.score).toBe(3);
  });

  it('clamps safety.score = 0 to default 3 (out of 1-5 range)', () => {
    const badGuide = { ...VALID_GUIDE, safety: { ...VALID_GUIDE.safety, score: 0 } };
    const guide = parseGuide(JSON.stringify(badGuide));
    expect(guide).not.toBeNull();
    expect(guide!.safety.score).toBe(3);
  });

  it('repairs missing tagline — derives from cityName parameter', () => {
    const { tagline: _t, ...noTagline } = VALID_GUIDE;
    const guide = parseGuide(JSON.stringify(noTagline), 'Tokyo');
    expect(guide).not.toBeNull();
    expect(guide!.tagline).toBe("A traveller's guide to Tokyo.");
  });

  it('repairs missing tagline — uses generic fallback when no cityName', () => {
    const { tagline: _t, ...noTagline } = VALID_GUIDE;
    const guide = parseGuide(JSON.stringify(noTagline));
    expect(guide).not.toBeNull();
    expect(guide!.tagline).toBe("A traveller's guide.");
  });

  it('returns null for empty string', () => {
    expect(parseGuide('')).toBeNull();
  });

  // ── Repair tests (a–f) ──────────────────────────────────────────────────

  it('(a) repairs ```json-fenced output → valid guide', () => {
    const fenced = '```json\n' + JSON.stringify(VALID_GUIDE) + '\n```';
    const guide = parseGuide(fenced);
    expect(guide).not.toBeNull();
    expect(guide!.tagline).toBe('Order inside the chaos.');
  });

  it('(b) repairs prose-wrapped JSON → valid guide', () => {
    const raw = 'Sure! Here is the city guide:\n\n' + JSON.stringify(VALID_GUIDE) + '\n\nHope that helps!';
    const guide = parseGuide(raw);
    expect(guide).not.toBeNull();
    expect(guide!.tagline).toBe('Order inside the chaos.');
  });

  it('(c) repairs guide missing visa.notes + one essentials key + local_tips → still valid (not null)', () => {
    const partial = {
      ...VALID_GUIDE,
      visa: { requirement: 'Visa-free', duration: '90 days' }, // notes missing
      essentials: { ...VALID_GUIDE.essentials, best_rate: undefined }, // best_rate missing
      local_tips: undefined, // missing entirely
    };
    const guide = parseGuide(JSON.stringify(partial));
    expect(guide).not.toBeNull();
    expect(guide!.visa.notes).toBe('');
    expect(guide!.essentials.best_rate).toBe('—');
    expect(guide!.local_tips).toEqual([]);
  });

  it('(d) coerces safety.score string "4" to number 4', () => {
    const badGuide = { ...VALID_GUIDE, safety: { ...VALID_GUIDE.safety, score: '4' } };
    const guide = parseGuide(JSON.stringify(badGuide));
    expect(guide).not.toBeNull();
    expect(guide!.safety.score).toBe(4);
    expect(typeof guide!.safety.score).toBe('number');
  });

  it('(e) tolerates trailing commas in JSON', () => {
    const jsonStr = `{
      "tagline": "Order inside the chaos.",
      "vibe": "urban",
      "essentials": {
        "currency": "JPY",
        "best_rate": "ATM",
        "temp_range": "9-26",
        "best_months": "Mar-May",
        "language": "Japanese",
        "water": "Fine",
        "power": "100V",
        "tipping": "Never",
      },
      "visa": { "requirement": "Visa-free", "duration": "90", "notes": "", },
      "transport": [{ "mode": "Train", "desc": "Suica", }],
      "safety": { "overall": "Safe", "score": 5, "tips": ["Watch the train",], },
      "hidden_gems": [{ "name": "Yanaka", "type": "Neighbourhood", "why": "Old Tokyo", }],
      "food": { "must_try": [{ "name": "Sushi", "note": "Counter", }], "budget": "1000", "note": "No tips", },
      "local_tips": ["Carry cash",],
    }`;
    const guide = parseGuide(jsonStr);
    expect(guide).not.toBeNull();
    expect(guide!.tagline).toBe('Order inside the chaos.');
  });

  it('(f) genuinely empty/non-JSON input → null', () => {
    expect(parseGuide('This is not JSON at all')).toBeNull();
    expect(parseGuide('')).toBeNull();
    expect(parseGuide('   ')).toBeNull();
  });

  it('(g) recovers a TRUNCATED guide (model stopped mid-object)', () => {
    const truncated = `{
  "tagline": "City of Contrasts",
  "vibe": "urban",
  "essentials": {
    "currency": "Korean Won (KRW)",
    "best_rate": "KEB Hana Bank",
    "temp_range": "-2 to 32C",
    "best_months": "September to Nov`;
    const g = parseGuide(truncated, 'Seoul');
    expect(g).not.toBeNull();
    expect(g!.tagline).toBe('City of Contrasts');
    expect(g!.essentials.currency).toBe('Korean Won (KRW)');
    expect(g!.essentials.temp_range).toBe('-2 to 32C');
    expect(Array.isArray(g!.hidden_gems)).toBe(true);
    expect(Array.isArray(g!.local_tips)).toBe(true);
  });

  it('(h) recovers a truncated guide cut mid-array-of-objects', () => {
    const truncated = `{
  "tagline": "Test", "vibe": "urban",
  "essentials": { "currency": "X", "best_rate": "X", "temp_range": "X", "best_months": "X", "language": "X", "water": "X", "water_note": "X", "power": "X", "tipping": "X" },
  "visa": { "requirement": "Visa-free", "duration": "90 days", "notes": "" },
  "transport": [ { "mode": "Metro", "desc": "Fast" } ],
  "safety": { "overall": "Safe", "score": 5, "tips": ["Watch your bag"] },
  "hidden_gems": [ { "name": "Old Town", "type": "neighbourhood", "why": "Quiet streets and`;
    const g = parseGuide(truncated, 'Test');
    expect(g).not.toBeNull();
    expect(g!.visa.requirement).toBe('Visa-free');
    expect(g!.safety.score).toBe(5);
    expect(g!.hidden_gems[0]?.name).toBe('Old Town');
  });

  // ── language_basics tests ────────────────────────────────────────────────

  it('parseGuide includes language_basics when provided', () => {
    const guide = parseGuide(JSON.stringify(VALID_GUIDE));
    expect(guide).not.toBeNull();
    expect(Array.isArray(guide!.language_basics)).toBe(true);
    expect(guide!.language_basics).toHaveLength(8);
    expect(guide!.language_basics[0].en).toBe('hello');
    expect(guide!.language_basics[0].local).toBe('こんにちは');
    expect(guide!.language_basics[0].pronunciation).toBe('kohn-nee-chee-wah');
  });

  it('parseGuide defaults language_basics to [] when absent (old/cached guide)', () => {
    const { language_basics: _lb, ...noLb } = VALID_GUIDE;
    const guide = parseGuide(JSON.stringify(noLb));
    expect(guide).not.toBeNull();
    expect(Array.isArray(guide!.language_basics)).toBe(true);
    expect(guide!.language_basics).toHaveLength(0);
  });

  it('parseGuide defaults language_basics to [] when field is null', () => {
    const withNull = { ...VALID_GUIDE, language_basics: null };
    const guide = parseGuide(JSON.stringify(withNull));
    expect(guide).not.toBeNull();
    expect(guide!.language_basics).toEqual([]);
  });

  it('parseGuide skips malformed language_basics entries missing en or local', () => {
    const withBad = {
      ...VALID_GUIDE,
      language_basics: [
        { en: 'hello', local: 'こんにちは', pronunciation: 'kohn-nee-chee-wah' },
        { en: 'thank you' }, // missing local → dropped
        { local: 'はい' },   // missing en → dropped
        { en: 'yes', local: 'はい' }, // valid, no pronunciation
      ],
    };
    const guide = parseGuide(JSON.stringify(withBad));
    expect(guide).not.toBeNull();
    expect(guide!.language_basics).toHaveLength(2);
    expect(guide!.language_basics[1].en).toBe('yes');
    expect(guide!.language_basics[1].pronunciation).toBeUndefined();
  });
});

describe('buildGuidePrompt language_basics', () => {
  it('requests exactly 8 language_basics phrases', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('language_basics');
    expect(prompt).toContain('"hello"');
    expect(prompt).toContain('"thank you"');
    expect(prompt).toContain('"yes"');
    expect(prompt).toContain('"no"');
    expect(prompt).toContain('"please"');
    expect(prompt).toContain('"how much?"');
    expect(prompt).toContain('"excuse me"');
    expect(prompt).toContain('"goodbye"');
  });

  it('instructs EXACTLY 8 items for language_basics', () => {
    const prompt = buildGuidePrompt('Paris', 'France', 'GB');
    expect(prompt).toContain('EXACTLY 8 items');
  });

  it('instructs accuracy rules for non-Latin scripts', () => {
    const prompt = buildGuidePrompt('Tokyo', 'Japan', 'GB');
    expect(prompt).toContain('non-Latin script');
  });
});
