/**
 * A friendly, anonymous display name derived deterministically from an account
 * id (e.g. "Wandering Fox"). Lays the groundwork for social — your handle is
 * tied to your identity, never to any personal detail. Pure + deterministic.
 */
const ADJECTIVES = [
  'Wandering', 'Quiet', 'Golden', 'Hidden', 'Distant', 'Roaming', 'Northern', 'Coastal',
  'Midnight', 'Curious', 'Salt', 'Amber', 'Restless', 'Drifting', 'Lantern', 'Velvet',
];
const ANIMALS = [
  'Fox', 'Heron', 'Otter', 'Marten', 'Sparrow', 'Lynx', 'Crane', 'Hare',
  'Falcon', 'Beetle', 'Whale', 'Ibis', 'Stoat', 'Raven', 'Seal', 'Moth',
];

export function deriveHandle(accountId: string): string {
  let h = 2166136261;
  for (let i = 0; i < accountId.length; i++) {
    h ^= accountId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const adjective = ADJECTIVES[h % ADJECTIVES.length]!;
  const animal = ANIMALS[Math.floor(h / ADJECTIVES.length) % ANIMALS.length]!;
  return `${adjective} ${animal}`;
}
