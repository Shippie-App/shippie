/**
 * Trust-strip model for the app passport (`/apps/[slug]`).
 *
 * Pure, render-free: turns the loader's trust data into the compact strip of
 * at-a-glance signals + the supplementary credential chips. It NEVER invents a
 * signal — every item is backed by data the server actually returned, so the
 * passport can promote trust as a feature without overclaiming.
 *
 * `state` maps to StatusDot states; `kind` maps to Chip kinds.
 */

export type TrustStripState = 'live' | 'expiring' | 'neutral';
export type CredentialKind = 'sealed' | 'neutral' | 'expiring';

export interface TrustStripItem {
  label: string;
  state: TrustStripState;
}

export interface CredentialChip {
  label: string;
  kind: CredentialKind;
}

export interface TrustStripInput {
  trustCard: {
    privacyGrade: string;
    dataLocation: string;
    externalDomains: { domain: string }[];
  } | null;
  maker: { name: string; verified: boolean };
  signed: boolean;
  offlineReady: boolean;
  isRemix: boolean;
  remixLabel: string;
  visibility: 'public' | 'unlisted' | 'private';
}

export interface TrustStrip {
  /** The three core at-a-glance signals: data locality, connections, maker. */
  strip: TrustStripItem[];
  /** Supplementary credentials (signed / offline / remix / private). */
  credentials: CredentialChip[];
}

export function buildTrustStrip(input: TrustStripInput): TrustStrip {
  const { trustCard, maker } = input;

  // 1 — data locality
  let data: TrustStripItem;
  if (!trustCard) {
    data = { label: 'Not scanned yet', state: 'neutral' };
  } else if (trustCard.privacyGrade === 'Local') {
    data = { label: 'On device', state: 'live' };
  } else {
    data = { label: trustCard.dataLocation || 'Review data use', state: 'expiring' };
  }

  // 2 — external connections
  let connections: TrustStripItem;
  if (!trustCard) {
    connections = { label: 'Not scanned yet', state: 'neutral' };
  } else {
    const n = trustCard.externalDomains.length;
    connections =
      n === 0
        ? { label: 'No external connections', state: 'live' }
        : {
            label: `${n} external ${n === 1 ? 'connection' : 'connections'}`,
            state: 'expiring',
          };
  }

  // 3 — maker
  const makerItem: TrustStripItem = maker.verified
    ? { label: 'Verified maker', state: 'live' }
    : { label: maker.name, state: 'neutral' };

  const credentials: CredentialChip[] = [];
  if (input.signed) credentials.push({ label: 'Signed', kind: 'sealed' });
  if (input.offlineReady) credentials.push({ label: 'Works offline', kind: 'neutral' });
  if (input.isRemix) {
    credentials.push({ label: input.remixLabel || 'Remix', kind: 'neutral' });
  }
  if (input.visibility === 'private') {
    credentials.push({ label: 'Private', kind: 'expiring' });
  }

  return { strip: [data, connections, makerItem], credentials };
}
