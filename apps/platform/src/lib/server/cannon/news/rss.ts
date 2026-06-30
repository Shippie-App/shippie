/**
 * The Cannon — a tiny, dependency-free RSS/Atom feed parser.
 *
 * Deliberately small and forgiving: it does NOT validate the feed, it best-effort
 * extracts the fields we need (title / link / description / pubDate / content)
 * from both RSS 2.0 `<item>` and Atom `<entry>` shapes. Anything it can't parse
 * yields zero items rather than throwing — a malformed feed must never crash the
 * ingest run (resilience is a hard requirement of the pipeline).
 *
 * It fabricates nothing: every field comes verbatim from the source XML (with
 * entities decoded and tags stripped from the body text). No field is invented.
 */

export interface FeedItem {
  title: string;
  link?: string;
  description: string;
  /** ISO timestamp if parseable, else the raw string, else ''. */
  pubDate: string;
  /** A stable per-item id from the feed (guid/id) if present. */
  guid?: string;
}

/** Decode the handful of XML/HTML entities that actually appear in feeds. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&'); // amp LAST so we don't double-decode
}

/** Strip HTML tags and collapse whitespace — feeds wrap bodies in markup. */
export function stripHtml(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pull the inner text of the FIRST `<tag …>…</tag>` (CDATA-aware), or ''. */
function firstTag(block: string, tag: string): string {
  // Match <tag ...>...</tag> or self-closing-ish; tolerate attributes.
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = re.exec(block);
  if (!m) return '';
  let inner = m[1];
  // Unwrap CDATA if present.
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/i.exec(inner);
  if (cdata) inner = cdata[1];
  return inner;
}

/** Atom links live in attributes: <link href="…" rel="alternate"/>. */
function atomLink(block: string): string | undefined {
  // Prefer rel="alternate" or a bare link; fall back to the first href.
  const links = [...block.matchAll(/<link\b([^>]*)\/?>(?:<\/link>)?/gi)];
  let href: string | undefined;
  for (const l of links) {
    const attrs = l[1];
    const hrefM = /href\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!hrefM) continue;
    const relM = /rel\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!relM || relM[1].toLowerCase() === 'alternate') return hrefM[1];
    href = href ?? hrefM[1];
  }
  return href;
}

/** Normalise a date string to ISO when possible; keep the raw string otherwise. */
function normaliseDate(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? t : new Date(ms).toISOString();
}

/**
 * Parse a raw feed body into items. Handles RSS 2.0 (`<item>`) and Atom
 * (`<entry>`). Returns [] for anything unrecognised — never throws.
 */
export function parseFeed(xml: string): FeedItem[] {
  if (typeof xml !== 'string' || xml.length === 0) return [];
  const items: FeedItem[] = [];
  const isAtom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml);
  const blockTag = isAtom ? 'entry' : 'item';
  const blockRe = new RegExp(`<${blockTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${blockTag}>`, 'gi');

  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(xml)) !== null) {
    const block = match[1];
    const title = stripHtml(firstTag(block, 'title'));

    // Body: prefer content:encoded / content / summary / description, in that order.
    const bodyRaw =
      firstTag(block, 'content:encoded') ||
      firstTag(block, 'content') ||
      firstTag(block, 'summary') ||
      firstTag(block, 'description');
    const description = stripHtml(bodyRaw);

    const link = isAtom
      ? atomLink(block)
      : stripHtml(firstTag(block, 'link')) || undefined;

    const dateRaw =
      firstTag(block, 'pubDate') ||
      firstTag(block, 'published') ||
      firstTag(block, 'updated') ||
      firstTag(block, 'dc:date');
    const pubDate = normaliseDate(stripHtml(dateRaw));

    const guidRaw = firstTag(block, 'guid') || firstTag(block, 'id');
    const guid = stripHtml(guidRaw) || undefined;

    // Drop totally empty items (no title AND no body) — nothing to vet.
    if (!title && !description) continue;
    items.push({ title, link, description, pubDate, guid });
  }
  return items;
}
