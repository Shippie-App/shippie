/**
 * describeDropFile — turn a filename into a friendly, plain-language description
 * of what a Drop will do with it: which accepted group it belongs to, a short
 * render hint ("opens in-page", "plays at the link"), and whether it's a type
 * Drops refuses to host. Derived from `accepted-types.ts` so the picker, the
 * detected-file chip, and the docs can never drift. Pure.
 */
import { ACCEPTED_FILE_GROUPS, isBlockedDropFile } from './accepted-types';

export interface DropFileDescription {
  group: string;
  renderHint: string;
  blocked: boolean;
}

const RENDER_HINTS: Record<string, string> = {
  'Web pages': 'opens in Shippie',
  Images: 'opens full-screen',
  Documents: 'opens in-page',
  'Audio & video': 'plays at the link',
  Data: 'opens as a preview',
  Fonts: 'downloads',
};

export function describeDropFile(fileName: string): DropFileDescription {
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
  if (isBlockedDropFile(fileName)) {
    return {
      group: 'Not supported',
      renderHint: 'we publish, we don’t store apps or installers',
      blocked: true,
    };
  }
  const group = ACCEPTED_FILE_GROUPS.find((g) => g.extensions.includes(ext));
  if (ext === '.zip') {
    return { group: 'Web pages', renderHint: 'runs as a Live Drop', blocked: false };
  }
  if (!group) return { group: 'File', renderHint: 'downloads', blocked: false };
  return {
    group: group.label,
    renderHint: RENDER_HINTS[group.label] ?? 'opens at the link',
    blocked: false,
  };
}
