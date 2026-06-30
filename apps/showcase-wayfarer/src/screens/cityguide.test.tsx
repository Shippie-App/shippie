import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});

import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryLocalDb } from '../db/runtime.ts';
import { ensureSchema, listSaves } from '../db/queries.ts';
import { CityGuideScreen, tipMatchesInterest } from './CityGuide.tsx';
import type { CityRow } from '../db/schema.ts';

describe('tipMatchesInterest', () => {
  it('matches a tip to a saved interest by keyword', () => {
    expect(tipMatchesInterest('The best street food is off the main square', ['food'])).toBe(true);
    expect(tipMatchesInterest('Grab an espresso at the corner roaster', ['coffee'])).toBe(true);
  });
  it('does not match unrelated tips or empty preferences', () => {
    expect(tipMatchesInterest('Buy your metro pass at the kiosk', ['food', 'coffee'])).toBe(false);
    expect(tipMatchesInterest('The best street food in town', [])).toBe(false);
  });
});

const MOCK_GUIDE = {
  tagline: 'Order inside the chaos.',
  vibe: 'urban',
  essentials: { currency: 'JPY', best_rate: 'ATM', temp_range: '9–26°C', best_months: 'Mar–May', language: 'Japanese', water: 'Tap is fine', power: 'Type A', tipping: 'Never' },
  visa: { requirement: 'Visa-free', duration: '90 days', notes: 'Landing card.' },
  transport: [{ mode: 'Trains', desc: 'Use Suica.' }, { mode: 'On foot', desc: 'Dense.' }],
  safety: { overall: 'Extremely safe', score: 5, tips: ['Lost wallets returned.', 'Last train near midnight.'] },
  hidden_gems: [
    { name: 'Golden Gai', type: 'Nightlife', why: 'Tiny bars.' },
    { name: 'Yanaka Ginza', type: 'Neighbourhood', why: 'Old Tokyo.' },
  ],
  food: {
    must_try: [{ name: 'Standing sushi', note: 'Counter, no reservation.' }, { name: 'Tonkatsu', note: 'Queue of salarymen.' }],
    budget: '¥1,000 lunch',
    note: 'Tipping is not a thing.'
  },
  local_tips: [
    'Stand left on escalators.',
    'Carry cash.',
    'Bins barely exist.',
    'One IC card covers everything.',
    'Konbini food is underrated.',
    'Golden Gai for late drinks.',
    'Shimokitazawa for vinyl.',
    'Yanaka for old Tokyo.',
    'Last train is midnight.',
    'Harajuku Takeshita is for teens.',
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

const MOCK_CITY: CityRow = {
  id: 'city_tokyo',
  name: 'Tokyo',
  country: 'Japan',
  colour: '#2d3a8c',
  tagline: 'Order inside the chaos.',
  guide_json: JSON.stringify(MOCK_GUIDE),
  updated_at: new Date().toISOString(),
};

describe('CityGuideScreen', () => {
  it('is a React function component', () => {
    expect(typeof CityGuideScreen).toBe('function');
  });

  it('renders without throwing with a valid guide', () => {
    const db = new MemoryLocalDb();
    expect(() => renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    )).not.toThrow();
  });

  it('renders offline message when no guide_json', () => {
    const db = new MemoryLocalDb();
    const cityNoGuide: CityRow = { ...MOCK_CITY, guide_json: null };
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: cityNoGuide, passport: null, onBack: () => {} })
    );
    // Check it returns HTML (offline variant)
    expect(result).toBeTruthy();
    expect(result).toContain('offline');
  });

  it('does not contain the word "AI" in rendered output', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    // "AI" should not appear as a visible label
    expect(result).not.toContain('"AI"');
  });

  it('mounts CurrencyConverter in guide (converter-local-input present)', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('data-testid="converter-local-input"');
    expect(result).toContain('data-testid="city-guide-currency-converter"');
  });

  it('addSave writes a row with the correct category', async () => {
    const db = new MemoryLocalDb();
    await ensureSchema(db);
    const { addSave } = await import('../db/queries.ts');
    const save = await addSave(db, {
      city_id: 'city_tokyo',
      city_name: 'Tokyo',
      city_colour: '#2d3a8c',
      category: 'place',
      name: 'Golden Gai',
      note: 'Tiny bars.',
      source: 'guide',
      in_trip_id: null,
    });
    expect(save.category).toBe('place');
    const saves = await listSaves(db, { category: 'place' });
    expect(saves).toHaveLength(1);
  });

  it('passes passport home_currency to CurrencyConverter when set', () => {
    const db = new MemoryLocalDb();
    const passportEUR = {
      id: 'p1', nationality_code: 'DE', nationality_name: 'German',
      flag: '🇩🇪', home_currency: 'EUR',
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: passportEUR, onBack: () => {} })
    );
    // CurrencyConverter renders homeCurrency as a label
    expect(result).toContain('EUR');
  });

  it('defaults to GBP when passport has no home_currency', () => {
    const db = new MemoryLocalDb();
    const passportNoHome = {
      id: 'p2', nationality_code: 'GB', nationality_name: 'British',
      flag: '🇬🇧', home_currency: null,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: passportNoHome, onBack: () => {} })
    );
    // GBP should appear as the home currency label
    expect(result).toContain('GBP');
  });

  it('renders ordinal "Ten" for the 10th local tip', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('Ten');
  });

  it('renders all 10 local tips', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    // All 10 tips from MOCK_GUIDE should appear
    expect(result).toContain('Stand left on escalators');
    expect(result).toContain('Harajuku Takeshita is for teens');
  });

  it('does NOT render "for you" marker when passport has no preferences', () => {
    const db = new MemoryLocalDb();
    const passportNoPrefs = {
      id: 'p3', nationality_code: 'GB', nationality_name: 'British',
      flag: '🇬🇧', home_currency: 'GBP', preferences: null,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: passportNoPrefs, onBack: () => {} })
    );
    expect(result).not.toContain('for you');
  });

  it('renders "✦ for you" marker on tips 6-10 when passport has preferences', () => {
    const db = new MemoryLocalDb();
    const passportWithPrefs = {
      id: 'p4', nationality_code: 'GB', nationality_name: 'British',
      flag: '🇬🇧', home_currency: 'GBP', preferences: 'food,coffee',
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: passportWithPrefs, onBack: () => {} })
    );
    expect(result).toContain('for you');
    expect(result).toContain('data-testid="for-you-marker"');
  });

  // ── Words to know section ────────────────────────────────────────────────

  it('renders "Words to know" section when language_basics is non-empty', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('data-testid="words-to-know"');
    expect(result).toContain('Words to know');
  });

  it('renders all 8 phrases in the Words to know section', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('こんにちは');
    expect(result).toContain('kohn-nee-chee-wah');
    expect(result).toContain('ありがとう');
    expect(result).toContain('hello');
    expect(result).toContain('thank you');
    expect(result).toContain('goodbye');
  });

  it('does NOT render "Words to know" section when language_basics is empty', () => {
    const db = new MemoryLocalDb();
    const guideNoLang = { ...MOCK_GUIDE, language_basics: [] };
    const cityNoLang = { ...MOCK_CITY, guide_json: JSON.stringify(guideNoLang) };
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: cityNoLang, passport: null, onBack: () => {} })
    );
    expect(result).not.toContain('data-testid="words-to-know"');
  });

  it('does NOT render "Words to know" section when language_basics is absent (old guide)', () => {
    const db = new MemoryLocalDb();
    const { language_basics: _lb, ...guideOld } = MOCK_GUIDE;
    const cityOld = { ...MOCK_CITY, guide_json: JSON.stringify(guideOld) };
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: cityOld, passport: null, onBack: () => {} })
    );
    expect(result).not.toContain('data-testid="words-to-know"');
  });

  // ── Tap-to-expand affordance ─────────────────────────────────────────────

  it('renders expand buttons for gem items', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('data-testid="expand-btn-gem"');
  });

  it('renders expand buttons for food items', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('data-testid="expand-btn-food"');
  });

  it('renders expand buttons for tip items', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('data-testid="expand-btn-tip"');
  });

  it('renders "More detail" label on unexpanded items', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    expect(result).toContain('More detail');
  });

  it('does not contain "AI" as a visible label', () => {
    const db = new MemoryLocalDb();
    const result = renderToString(
      React.createElement(CityGuideScreen, { db, city: MOCK_CITY, passport: null, onBack: () => {} })
    );
    // Should not have "AI" as a label in the UI
    expect(result).not.toContain('>AI<');
    expect(result).not.toContain('"AI"');
  });
});
