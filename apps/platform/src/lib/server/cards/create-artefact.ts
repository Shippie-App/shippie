/**
 * createArtefact — the agent-ready card minting core (W2).
 *
 * Takes a published template + a bag of `fields`, fills the template's
 * `{{TOKEN}}` placeholders (HTML-escaped), optionally mints a write-only
 * Collection for templates that gather replies (RSVP / guestbook), deploys the
 * filled HTML as a Drop, links the Drop to the collection, and returns the
 * live invite URL + host dashboard + reader links.
 *
 * This is the single entry point a UI form AND a future MCP tool both call
 * (the route is the thin shell over it). It is pure-ish: D1 / R2 / KV and the
 * template lookup are all injected, so it unit-tests against mocks with a stub
 * getTemplate.
 *
 * Owns no schema edits to drops/collections/templates — it imports their
 * services and only touches `drops.collection_id` via a raw D1 UPDATE
 * (migration 0088 added the column).
 */
import type { D1Database, R2Bucket, KVNamespace } from '@cloudflare/workers-types';
import { createCollection } from '$server/collections/service';
import { createDrop } from '$server/drops/service';
import { getTemplate as defaultGetTemplate } from '$server/cards/templates-service';

/**
 * The minimal template shape createArtefact needs. Kept as a local interface
 * (a structural subset of W1's `TemplateRecord`) so this module type-checks and
 * builds even if the templates-service signature drifts; the real getTemplate
 * is injected (defaults to the imported one).
 */
export interface ArtefactTemplate {
  slug: string;
  kind: string;
  html: string;
  fields: Array<{ name: string; label?: string; type?: string; required?: boolean }>;
  state?: string;
}

export type GetTemplateFn = (args: { db: D1Database; slug: string }) => Promise<ArtefactTemplate | null>;

export interface CreateArtefactInput {
  db: D1Database;
  r2: R2Bucket;
  kv?: KVNamespace;
  ownerUserId: string;
  templateSlug: string;
  fields: Record<string, unknown>;
  /** Reader public-key material (per-reader). We fingerprint, never store raw. */
  readers?: ReaderInput[];
  ttlHours?: number;
  publicOrigin: string;
  /** Injected for tests; defaults to the real templates-service.getTemplate. */
  getTemplate?: GetTemplateFn;
}

export interface ReaderInput {
  /** Stable label for the reader slot (e.g. "host", "partner"). */
  name?: string | null;
  /** Reader public key (PEM/base64); fingerprinted into the card, never stored raw. */
  publicKey?: string | null;
}

export interface ReaderLink {
  name: string | null;
  fingerprint: string;
}

export type CreateArtefactResult =
  | {
      ok: true;
      status: 201;
      inviteUrl: string;
      hostDashboardUrl: string;
      readerLinks: ReaderLink[];
      collectionId: string | null;
      dropId: string;
      keyFingerprint: string | null;
    }
  | { ok: false; status: number; error: string; reason?: string };

const textEncoder = new TextEncoder();

/** Kinds that gather submissions back from recipients (need a collection). */
const COLLECTING_KINDS = new Set(['rsvp', 'collection', 'guestbook', 'invite-rsvp', 'reply']);
const COLLECTION_TOKEN = 'COLLECTION_ID';

export async function createArtefact(input: CreateArtefactInput): Promise<CreateArtefactResult> {
  const getTemplate = input.getTemplate ?? (defaultGetTemplate as unknown as GetTemplateFn);

  const template = await getTemplate({ db: input.db, slug: input.templateSlug });
  if (!template) {
    return { ok: false, status: 404, error: 'template_not_found', reason: `No template "${input.templateSlug}".` };
  }
  if (template.state && template.state !== 'published') {
    return { ok: false, status: 409, error: 'template_not_published', reason: 'Template is not published.' };
  }

  // Reader key fingerprints (the card embeds fingerprints; raw keys never stored).
  const readerLinks: ReaderLink[] = [];
  for (const reader of input.readers ?? []) {
    if (!reader?.publicKey) continue;
    readerLinks.push({
      name: reader.name ?? null,
      fingerprint: await fingerprintKey(reader.publicKey),
    });
  }
  const keyFingerprint = readerLinks[0]?.fingerprint ?? null;

  // Mint a collection if the template gathers replies.
  let collectionId: string | null = null;
  let readToken: string | null = null;
  if (templateCollects(template)) {
    const collection = await createCollection({
      db: input.db,
      ownerUserId: input.ownerUserId,
      kind: template.slug,
      // The card outlives a normal drop; align the inbox window with the TTL.
      expiresAt: input.ttlHours ? new Date(Date.now() + input.ttlHours * 3600 * 1000).toISOString() : null,
    });
    collectionId = collection.id;
    readToken = collection.readToken;
  }

  // Fill the template tokens with the supplied fields + the minted ids.
  // Cap field count to bound per-request work (unbounded fields = memory DoS).
  const tokenValues: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.fields ?? {}).slice(0, 200)) {
    tokenValues[key.toUpperCase()] = stringifyFieldValue(value).slice(0, 10_000);
  }
  if (collectionId) tokenValues[COLLECTION_TOKEN] = collectionId;
  readerLinks.forEach((reader, i) => {
    tokenValues[`READER_FINGERPRINT_${i}`] = reader.fingerprint;
    if (reader.name) tokenValues[`READER_${reader.name.toUpperCase()}_FINGERPRINT`] = reader.fingerprint;
  });
  if (keyFingerprint) tokenValues.KEY_FINGERPRINT = keyFingerprint;

  const filledHtml = fillTemplate(template.html, tokenValues);

  // Deploy the filled HTML as a Drop. The card is long-lived; pass the TTL
  // through (createDrop clamps to its own authed max).
  const drop = await createDrop({
    db: input.db,
    r2: input.r2,
    kv: input.kv,
    files: [{ path: 'index.html', bytes: textEncoder.encode(filledHtml) }],
    ownerUserId: input.ownerUserId,
    source: 'api',
    title: null,
    ttlHours: input.ttlHours,
    publicOrigin: input.publicOrigin,
  });

  if (!drop.ok || !drop.id || !drop.url) {
    return {
      ok: false,
      status: drop.status ?? 500,
      error: drop.error ?? 'drop_failed',
      reason: drop.reason,
    };
  }

  // Link the drop to its collection (raw D1 — we don't edit drops/service.ts).
  if (collectionId) {
    await input.db
      .prepare(`UPDATE drops SET collection_id = ? WHERE id = ?`)
      .bind(collectionId, drop.id)
      .run();
  }

  return {
    ok: true,
    status: 201,
    inviteUrl: drop.url,
    // The host dashboard is the drop URL carrying the collection read token in
    // the fragment (never sent to the server; the host's browser reads replies).
    hostDashboardUrl: hostDashboardUrl(drop.url, collectionId, readToken),
    readerLinks,
    collectionId,
    dropId: drop.id,
    keyFingerprint,
  };
}

/** A template collects replies if its kind says so or its html embeds the token. */
export function templateCollects(template: ArtefactTemplate): boolean {
  if (COLLECTING_KINDS.has(template.kind?.toLowerCase?.() ?? '')) return true;
  return template.html.includes(`{{${COLLECTION_TOKEN}}}`);
}

/** Replace `{{KEY}}` placeholders with HTML-escaped values. Unknown tokens cleared. */
export function fillTemplate(html: string, values: Record<string, string>): string {
  return html.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (_match, rawKey: string) => {
    const key = rawKey.toUpperCase();
    return key in values ? escapeHtml(values[key]) : '';
  });
}

function hostDashboardUrl(dropUrl: string, collectionId: string | null, readToken: string | null): string {
  if (!collectionId || !readToken) return dropUrl;
  const fragment = `collection=${encodeURIComponent(collectionId)}&read=${encodeURIComponent(readToken)}`;
  // Replace any existing fragment; the read token lives only in the fragment.
  const base = dropUrl.split('#')[0];
  return `${base}#${fragment}`;
}

function stringifyFieldValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** SHA-256 fingerprint of a reader's public key (short, hex, never the raw key). */
export async function fingerprintKey(publicKey: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', textEncoder.encode(publicKey.trim()));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}
