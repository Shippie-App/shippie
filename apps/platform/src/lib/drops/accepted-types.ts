/**
 * Single source of truth for what a Drop can host. The /drops UI (file picker
 * `accept`, the "what works" guidance), the docs page, and the server validator
 * all read from here so the three can never drift.
 *
 * Shippie Drops is a lightweight *publisher*, not file storage: almost any small
 * web-renderable or document file works and gets a beautiful auto-viewer at its
 * link. Executables/installers are refused (see BLOCKED_DROP_EXTENSIONS).
 */

export interface AcceptedFileGroup {
  /** Friendly, non-technical group name shown to people. */
  label: string;
  /** One-line plain-language description of what happens. */
  note: string;
  /** File extensions in this group (lowercase, with the dot). */
  extensions: string[];
}

/** Human-grouped, plain-language list of what Drops hosts — drives UI + docs. */
export const ACCEPTED_FILE_GROUPS: AcceptedFileGroup[] = [
  {
    label: 'Web pages',
    note: 'HTML previews safely; ZIP sites run live when they include index.html.',
    extensions: ['.html', '.htm', '.css', '.js', '.jsx', '.mjs', '.svg', '.zip'],
  },
  {
    label: 'Images',
    note: 'Shown full-screen in a clean viewer.',
    extensions: ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.bmp', '.ico'],
  },
  {
    label: 'Documents',
    note: 'PDFs, text and markdown render in-page.',
    extensions: ['.pdf', '.txt', '.md'],
  },
  {
    label: 'Audio & video',
    note: 'Play right at the link with a built-in player.',
    extensions: ['.mp3', '.wav', '.ogg', '.mp4', '.webm'],
  },
  {
    label: 'Data',
    note: 'CSV opens as a table; JSON/XML pretty-printed.',
    extensions: ['.csv', '.json', '.xml'],
  },
  {
    label: 'Fonts',
    note: 'Preview as a type specimen.',
    extensions: ['.woff', '.woff2', '.ttf', '.otf'],
  },
];

/** Flat, de-duped list of every accepted extension (for the picker `accept` attr). */
export const ACCEPTED_EXTENSIONS: string[] = [
  ...new Set(ACCEPTED_FILE_GROUPS.flatMap((g) => g.extensions)),
  // Servable but un-grouped (rare): wasm bundles, web manifests.
  '.wasm',
  '.webmanifest',
  '.manifest',
  '.zip', // a bundle of the above (a small static site)
];

/** Executables/installers we won't host — Drops is a publisher, not storage. */
export const BLOCKED_DROP_EXTENSIONS = new Set<string>([
  '.exe', '.dll', '.so', '.dylib', '.bat', '.cmd', '.com', '.scr', '.msi',
  '.app', '.deb', '.rpm', '.dmg', '.pkg', '.apk', '.jar', '.bin', '.elf',
]);

/** The `accept` attribute value for the Drop file picker (every format seals). */
export const SHAREABLE_ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(',');

/** One friendly sentence for helper text / docs. */
export const ACCEPTED_SUMMARY =
  'Ship almost anything lightweight — a web page, image, PDF, audio, video, document, data file or font. We give it a beautiful link with a built-in viewer. (No apps or installers — we publish, we don’t store.)';

/** Is this filename a type Drops refuses to host? */
export function isBlockedDropFile(fileName: string): boolean {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return false;
  return BLOCKED_DROP_EXTENSIONS.has(fileName.slice(dot).toLowerCase());
}
