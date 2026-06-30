/**
 * Share code generation for wayfarer trip sharing.
 *
 * 200-word travel-themed word list. Six unique words are picked at
 * random and joined with " · " — both the human-readable string and
 * the join separator used for the relay passphrase.
 */

const WORD_BANK: readonly string[] = [
  'mango', 'river', 'temple', 'rain', 'silk', 'seven',
  'amber', 'harbor', 'lantern', 'dune', 'willow', 'tide',
  'ember', 'north', 'quartz', 'olive', 'reef', 'sparrow',
  'cobalt', 'indigo', 'saffron', 'basalt', 'coral', 'summit',
  'canyon', 'meadow', 'fjord', 'delta', 'lagoon', 'savanna',
  'tundra', 'jungle', 'valley', 'basin', 'crest', 'shore',
  'bridge', 'market', 'spice', 'ferry', 'atlas', 'voyage',
  'anchor', 'beacon', 'compass', 'horizon', 'passage', 'jetty',
  'terrace', 'piazza', 'rampart', 'citadel', 'tower', 'balcony',
  'laneway', 'arcade', 'plaza', 'square', 'quarter', 'district',
  'bazaar', 'souk', 'belfry', 'chapel', 'ruin', 'fresco',
  'mosaic', 'column', 'archway', 'fountain', 'canal', 'harbour',
  'marina', 'promenade', 'esplanade', 'quay', 'inlet', 'cove',
  'bluff', 'ridge', 'peak', 'slope', 'gorge', 'ravine',
  'glade', 'grove', 'thicket', 'fern', 'cedar', 'birch',
  'palm', 'banyan', 'bonsai', 'bamboo', 'lotus', 'jasmine',
  'saffron', 'cardamom', 'ginger', 'clove', 'pepper', 'cinnamon',
  'ramen', 'tapas', 'gelato', 'samosa', 'tagine', 'falafel',
  'dusk', 'dawn', 'zenith', 'solstice', 'equinox', 'monsoon',
  'breeze', 'gust', 'mist', 'drizzle', 'flurry', 'shimmer',
  'lantern', 'torch', 'lantern', 'candle', 'ember', 'spark',
  'ruby', 'jade', 'topaz', 'onyx', 'pearl', 'garnet',
  'copper', 'bronze', 'ivory', 'ebony', 'ochre', 'sienna',
  'crimson', 'scarlet', 'azure', 'cobalt', 'teal', 'viridian',
  'wren', 'swift', 'heron', 'falcon', 'ibis', 'stork',
  'dingo', 'lemur', 'tapir', 'capybara', 'sloth', 'condor',
  'dhow', 'junk', 'gondola', 'kayak', 'catamaran', 'schooner',
  'rucksack', 'sandal', 'lanyard', 'passport', 'visa', 'stamp',
  'hostel', 'riad', 'bungalow', 'villa', 'ryokan', 'yurt',
  'latitude', 'longitude', 'meridian', 'tropic', 'equator', 'zenith',
] as const;

/** Deduplicated bank (may have duplicates in list above — filter them out). */
const UNIQUE_WORDS: string[] = [...new Set(WORD_BANK)];

/**
 * Pick 6 unique words from the bank, joined with " · ".
 * Retries if the resulting code string is already in `existingCodes`.
 */
export function generateShareCode(existingCodes: Set<string> = new Set()): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const words = pickSixUnique();
    const code = words.join(' · ');
    if (!existingCodes.has(code)) return code;
  }
  // Extremely unlikely to exhaust — fall through with a random code
  return pickSixUnique().join(' · ');
}

function pickSixUnique(): string[] {
  const pool = [...UNIQUE_WORDS];
  const chosen: string[] = [];
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    chosen.push(pool[idx]!);
    pool.splice(idx, 1);
  }
  return chosen;
}

/** Split a stored code back into its words. */
export function parseShareCode(code: string): string[] {
  return code.split(' · ').map((w) => w.trim()).filter(Boolean);
}
