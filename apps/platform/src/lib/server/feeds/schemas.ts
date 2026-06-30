/**
 * Feed payload schemas — the ring-fence. Only declared, validated `dataSchema` shapes can be
 * stored. A validator returns a list of human-readable errors (empty = valid). Add new schemas
 * here as apps onboard; a `*.raw.v1` escape hatch accepts any object/array for prototyping.
 */

import { codexContentHash } from './codex-hash';

export type SchemaValidator = (payload: unknown) => string[];

const isObj = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isIsoLike = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isFiniteScore = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function validateStringMap(value: unknown, label: string, errors: string[]): void {
  if (!isObj(value)) {
    errors.push(`\`${label}\` must be an object`);
    return;
  }
  for (const [key, v] of Object.entries(value)) {
    if (!isNonEmptyString(v)) errors.push(`\`${label}.${key}\` must be a non-empty string`);
  }
}

function golazoScores(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (payload.updatedAt != null && !isIsoLike(payload.updatedAt)) errors.push('`updatedAt` must be an ISO timestamp');
  if (!Array.isArray(payload.live)) errors.push('`live` must be an array');
  else {
    payload.live.forEach((m, i) => {
      if (!isObj(m)) { errors.push(`live[${i}] must be an object`); return; }
      if (!isNonEmptyString(m.matchId)) errors.push(`live[${i}].matchId required`);
      if (!isNonEmptyString(m.home)) errors.push(`live[${i}].home required`);
      if (!isNonEmptyString(m.away)) errors.push(`live[${i}].away required`);
      if (!isFiniteScore(m.homeGoals)) errors.push(`live[${i}].homeGoals must be a non-negative number`);
      if (!isFiniteScore(m.awayGoals)) errors.push(`live[${i}].awayGoals must be a non-negative number`);
      if (m.minute != null && typeof m.minute !== 'string') errors.push(`live[${i}].minute must be a string when present`);
      if (!['upcoming', 'live', 'ft'].includes(String(m.status))) errors.push(`live[${i}].status invalid`);
    });
  }
  if (payload.news != null) {
    if (!Array.isArray(payload.news)) errors.push('`news` must be an array when present');
    else payload.news.forEach((n, i) => {
      if (!isObj(n)) { errors.push(`news[${i}] must be an object`); return; }
      if (!isNonEmptyString(n.text)) errors.push(`news[${i}].text required`);
      if (n.at != null && typeof n.at !== 'string') errors.push(`news[${i}].at must be a string when present`);
    });
  }
  if (payload.results != null) {
    if (!isObj(payload.results)) errors.push('`results` must be an object when present');
    else {
      const results = payload.results;
      if (results.groups != null) {
        if (!isObj(results.groups)) errors.push('`results.groups` must be an object');
        else for (const [group, standings] of Object.entries(results.groups)) {
          if (!Array.isArray(standings) || standings.some((teamId) => !isNonEmptyString(teamId))) {
            errors.push(`\`results.groups.${group}\` must be an array of team ids`);
          }
        }
      }
      if (results.knockout != null) validateStringMap(results.knockout, 'results.knockout', errors);
      if (results.topScorer != null && !isNonEmptyString(results.topScorer)) {
        errors.push('`results.topScorer` must be a non-empty string when present');
      }
    }
  }
  return errors;
}

function golazoResults(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (payload.groups != null && !isObj(payload.groups)) errors.push('`groups` must be an object');
  if (payload.knockout != null && !isObj(payload.knockout)) errors.push('`knockout` must be an object');
  return errors;
}

// ── The Cannon (Arsenal fan app) — five season feeds ──

const CANNON_MATCH_ID = /^[a-z0-9-]{1,64}$/;
const CANNON_PHASES = ['idle', 'pre', 'live', 'ht', 'ft'];
const CANNON_VENUES = ['H', 'A', 'N'];
const CANNON_FIXTURE_STATUS = ['scheduled', 'live', 'ft', 'postponed'];
const CANNON_AVAILABILITY = ['fit', 'doubt', 'injured', 'suspended'];

function cannonFixtures(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (typeof payload.season !== 'string' || !payload.season) errors.push('`season` required');
  if (!Array.isArray(payload.fixtures)) {
    errors.push('`fixtures` must be an array');
    return errors;
  }
  payload.fixtures.forEach((f, i) => {
    if (!isObj(f)) { errors.push(`fixtures[${i}] must be an object`); return; }
    if (typeof f.id !== 'string' || !CANNON_MATCH_ID.test(f.id)) errors.push(`fixtures[${i}].id must be slug-shaped`);
    if (typeof f.kickoffUtc !== 'string' || Number.isNaN(Date.parse(f.kickoffUtc))) errors.push(`fixtures[${i}].kickoffUtc must be an ISO timestamp`);
    if (typeof f.opponent !== 'string' || !f.opponent) errors.push(`fixtures[${i}].opponent required`);
    if (!CANNON_VENUES.includes(String(f.venue))) errors.push(`fixtures[${i}].venue must be H|A|N`);
    if (!CANNON_FIXTURE_STATUS.includes(String(f.status))) errors.push(`fixtures[${i}].status invalid`);
    if (f.score != null && !isObj(f.score)) errors.push(`fixtures[${i}].score must be an object when present`);
  });
  if (payload.h2h != null && !isObj(payload.h2h)) errors.push('`h2h` must be an object when present');
  return errors;
}

function cannonMatch(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (!CANNON_PHASES.includes(String(payload.phase))) errors.push('`phase` must be idle|pre|live|ht|ft');
  if (typeof payload.matchId !== 'string' || !CANNON_MATCH_ID.test(payload.matchId)) errors.push('`matchId` must be slug-shaped');
  if (typeof payload.kickoffUtc !== 'string' || Number.isNaN(Date.parse(payload.kickoffUtc))) errors.push('`kickoffUtc` must be an ISO timestamp');
  if (typeof payload.opponent !== 'string' || !payload.opponent) errors.push('`opponent` required');
  if (payload.score != null) {
    if (!isObj(payload.score) || typeof payload.score.home !== 'number' || typeof payload.score.away !== 'number') {
      errors.push('`score` must be {home:number, away:number} when present');
    }
  }
  if (payload.events != null) {
    if (!Array.isArray(payload.events)) errors.push('`events` must be an array when present');
    else payload.events.forEach((e, i) => {
      if (!isObj(e) || typeof e.min !== 'number' || typeof e.type !== 'string') errors.push(`events[${i}] needs {min:number, type:string}`);
    });
  }
  if (payload.lastResult != null && !isObj(payload.lastResult)) errors.push('`lastResult` must be an object when present');
  return errors;
}

function cannonSquad(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (!Array.isArray(payload.players)) return ['`players` must be an array'];
  payload.players.forEach((p, i) => {
    if (!isObj(p)) { errors.push(`players[${i}] must be an object`); return; }
    if (typeof p.id !== 'string' || !p.id) errors.push(`players[${i}].id required`);
    if (typeof p.name !== 'string' || !p.name) errors.push(`players[${i}].name required`);
    if (typeof p.num !== 'number') errors.push(`players[${i}].num must be a number`);
    if (typeof p.pos !== 'string') errors.push(`players[${i}].pos required`);
    if (typeof p.group !== 'string') errors.push(`players[${i}].group required`);
    if (!CANNON_AVAILABILITY.includes(String(p.availability))) errors.push(`players[${i}].availability must be fit|doubt|injured|suspended`);
    if (!isObj(p.stats)) errors.push(`players[${i}].stats must be an object`);
  });
  return errors;
}

function cannonNews(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (!Array.isArray(payload.items)) return ['`items` must be an array'];
  payload.items.forEach((n, i) => {
    if (!isObj(n)) { errors.push(`items[${i}] must be an object`); return; }
    if (typeof n.id !== 'string' || !n.id) errors.push(`items[${i}].id required`);
    if (typeof n.title !== 'string' || !n.title) errors.push(`items[${i}].title required`);
    if (typeof n.summary !== 'string' || !n.summary) errors.push(`items[${i}].summary required (own words, never wholesale copy)`);
    // url is OPTIONAL: a verified-summary card carries no outbound link (the
    // summary IS the content). Legacy editorial items that DO carry a url are
    // still accepted — but only http(s) links, never a script: URI.
    if (n.url != null && (typeof n.url !== 'string' || !/^https?:\/\//.test(String(n.url)))) {
      errors.push(`items[${i}].url must be an http(s) link when present`);
    }
    if (typeof n.source !== 'string' || !n.source) errors.push(`items[${i}].source required`);
    if (typeof n.publishedAt !== 'string' || Number.isNaN(Date.parse(n.publishedAt))) errors.push(`items[${i}].publishedAt must be an ISO timestamp`);
    // Provenance for the multi-source verification gate (Phase 4). Optional, but
    // a card claiming `verified:true` MUST name >= 2 corroborating sources —
    // that is the gate's whole contract (no fabrication without corroboration).
    if (n.verified != null && typeof n.verified !== 'boolean') errors.push(`items[${i}].verified must be a boolean when present`);
    if (n.sources != null && (typeof n.sources !== 'number' || !Number.isFinite(n.sources) || n.sources < 0)) {
      errors.push(`items[${i}].sources must be a non-negative number when present`);
    }
    if (n.verified === true && !(typeof n.sources === 'number' && n.sources >= 2)) {
      errors.push(`items[${i}] claims verified but lacks sources >= 2 (a verified card must name >= 2 corroborating sources)`);
    }
  });
  return errors;
}

function cannonGlossary(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (!Array.isArray(payload.terms)) return ['`terms` must be an array'];
  payload.terms.forEach((t, i) => {
    if (!isObj(t)) { errors.push(`terms[${i}] must be an object`); return; }
    if (typeof t.term !== 'string' || !t.term) errors.push(`terms[${i}].term required`);
    if (typeof t.short !== 'string' || !t.short) errors.push(`terms[${i}].short required (a plain one-liner)`);
    if (typeof t.body !== 'string' || !t.body) errors.push(`terms[${i}].body required (an honest 1–2 sentence answer)`);
    // Seeded/published glossary terms are verified facts — nothing publishes unvetted.
    if (t.verified !== true) errors.push(`terms[${i}].verified must be true (only verified terms publish)`);
  });
  return errors;
}

function cannonClub(payload: unknown): string[] {
  if (!isObj(payload)) return ['payload must be an object'];
  const errors: string[] = [];
  if (!Array.isArray(payload.trophies)) errors.push('`trophies` must be an array');
  if (payload.thisDay != null && !isObj(payload.thisDay)) errors.push('`thisDay` must be an object keyed MM-DD');
  if (payload.lastSeason != null && !isObj(payload.lastSeason)) errors.push('`lastSeason` must be an object when present');
  return errors;
}

const CODEX_KINDS = ['trophy', 'season', 'legend'];
const CONTINUITY = ['historical', 'sanctioned-fiction'];

function cannonCodex(payload: unknown): string[] {
  if (!isObj(payload) || !Array.isArray(payload.entries)) return ['`entries` must be an array'];
  const errors: string[] = [];
  payload.entries.forEach((e, i) => {
    if (!isObj(e)) {
      errors.push(`entries[${i}] must be an object`);
      return;
    }
    if (typeof e.id !== 'string' || !e.id) errors.push(`entries[${i}].id required`);
    if (!CODEX_KINDS.includes(String(e.kind))) errors.push(`entries[${i}].kind invalid`);
    if (!CONTINUITY.includes(String(e.continuity))) errors.push(`entries[${i}].continuity invalid`);
    if (typeof e.title !== 'string' || !e.title) errors.push(`entries[${i}].title required`);
    if (typeof e.lede !== 'string' || !e.lede) errors.push(`entries[${i}].lede required`);
    if (!Array.isArray(e.links)) errors.push(`entries[${i}].links must be an array`);
    if (!Array.isArray(e.claims)) errors.push(`entries[${i}].claims must be an array`);
    const v = e.verification;
    if (!isObj(v)) {
      errors.push(`entries[${i}].verification required (derive it; never author it)`);
      return;
    }
    if (v.status !== 'verified') errors.push(`entries[${i}] not verified (status=${String(v.status)})`);
    // The teeth: a 'verified' verdict must recompute against its own content.
    if (v.status === 'verified' && v.contentHash !== codexContentHash(e)) {
      errors.push(`entries[${i}] verification hash mismatch — hand-stamped or tampered`);
    }
  });
  return errors;
}

const CANNON_RESULTS = ['W', 'D', 'L'];
const CANNON_ARC_PHASES = ['pre', 'ht', 'ft'];
const CANNON_MOODS = ['buzzing', 'relieved', 'anxious', 'frustrated'];

function cannonLore(payload: unknown): string[] {
  if (!isObj(payload) || !Array.isArray(payload.entries)) return ['`entries` must be an array'];
  const errors: string[] = [];
  payload.entries.forEach((e, i) => {
    if (!isObj(e)) {
      errors.push(`entries[${i}] must be an object`);
      return;
    }
    if (typeof e.matchId !== 'string' || !CANNON_MATCH_ID.test(e.matchId)) {
      errors.push(`entries[${i}].matchId must be slug-shaped`);
    }
    if (e.kind !== 'match-lore') errors.push(`entries[${i}].kind must be 'match-lore'`);
    // result.score numeric, result.r in W|D|L
    const result = e.result;
    if (!isObj(result)) {
      errors.push(`entries[${i}].result required`);
    } else {
      const score = result.score;
      if (!isObj(score) || typeof score.home !== 'number' || typeof score.away !== 'number') {
        errors.push(`entries[${i}].result.score must be {home:number, away:number}`);
      }
      if (!CANNON_RESULTS.includes(String(result.r))) errors.push(`entries[${i}].result.r must be W|D|L`);
      if (result.events != null && !Array.isArray(result.events)) errors.push(`entries[${i}].result.events must be an array`);
    }
    // prediction counts/total numeric
    const prediction = e.prediction;
    if (!isObj(prediction)) {
      errors.push(`entries[${i}].prediction required`);
    } else {
      const counts = prediction.counts;
      if (!isObj(counts) || typeof counts.W !== 'number' || typeof counts.D !== 'number' || typeof counts.L !== 'number') {
        errors.push(`entries[${i}].prediction.counts must be {W,D,L} numbers`);
      }
      if (typeof prediction.total !== 'number') errors.push(`entries[${i}].prediction.total must be a number`);
    }
    // moodArc samples bounded
    const moodArc = e.moodArc;
    if (!isObj(moodArc) || !Array.isArray(moodArc.samples)) {
      errors.push(`entries[${i}].moodArc.samples must be an array`);
    } else {
      moodArc.samples.forEach((s, j) => {
        if (!isObj(s)) { errors.push(`entries[${i}].moodArc.samples[${j}] must be an object`); return; }
        if (!CANNON_ARC_PHASES.includes(String(s.t))) errors.push(`entries[${i}].moodArc.samples[${j}].t must be pre|ht|ft`);
        if (s.avg != null && (typeof s.avg !== 'number' || s.avg < 1 || s.avg > 10)) {
          errors.push(`entries[${i}].moodArc.samples[${j}].avg must be in [1,10] or null`);
        }
        if (typeof s.n !== 'number' || s.n < 0) errors.push(`entries[${i}].moodArc.samples[${j}].n must be >= 0`);
        if (!isObj(s.moods)) errors.push(`entries[${i}].moodArc.samples[${j}].moods must be an object`);
        else for (const m of CANNON_MOODS) {
          if (typeof (s.moods as Record<string, unknown>)[m] !== 'number') errors.push(`entries[${i}].moodArc.samples[${j}].moods.${m} must be a number`);
        }
      });
    }
    // verification present + status verified + recomputing hash (codex teeth).
    const v = e.verification;
    if (!isObj(v)) {
      errors.push(`entries[${i}].verification required (derive it; never author it)`);
      return;
    }
    if (v.status !== 'verified') errors.push(`entries[${i}] not verified (status=${String(v.status)})`);
    if (v.status === 'verified' && v.contentHash !== codexContentHash(e)) {
      errors.push(`entries[${i}] verification hash mismatch — hand-stamped or tampered`);
    }
  });
  return errors;
}

export const FEED_SCHEMAS: Record<string, SchemaValidator> = {
  'golazo.scores.v1': golazoScores,
  'golazo.results.v1': golazoResults,
  'cannon.fixtures.v1': cannonFixtures,
  'cannon.match.v1': cannonMatch,
  'cannon.squad.v1': cannonSquad,
  'cannon.news.v1': cannonNews,
  'cannon.club.v1': cannonClub,
  'cannon.glossary.v1': cannonGlossary,
  'cannon.codex.v1': cannonCodex,
  'cannon.lore.v1': cannonLore,
};

/** Validate a payload against its declared dataSchema. Returns errors ([] = valid). */
export function validateFeedPayload(dataSchema: string, payload: unknown): string[] {
  if (dataSchema.endsWith('.raw.v1')) {
    return isObj(payload) || Array.isArray(payload) ? [] : ['payload must be an object or array'];
  }
  const validator = FEED_SCHEMAS[dataSchema];
  if (!validator) return [`unknown dataSchema: ${dataSchema}`];
  return validator(payload);
}

export function isKnownSchema(dataSchema: string): boolean {
  return dataSchema.endsWith('.raw.v1') || dataSchema in FEED_SCHEMAS;
}
