import { assetUrl } from '../lib/asset-url.ts';

/** Path (relative to public/) of the chiwit lotus brand mark. */
export const LOTUS_ASSET = 'brand/chiwit-lotus.png';

export interface LotusMarkProps {
  /** Square px, default 56. */
  size?: number;
  /** Gentle bloom-in; auto-disabled under prefers-reduced-motion (CSS). */
  bloom?: boolean;
  /** Accessible alt text; omit → decorative (aria-hidden, empty alt). */
  label?: string;
  /** Extra classes to merge (e.g. reuse `.chiwit-stem__lotus`). */
  className?: string;
}

/**
 * Pure helper so the resolved URL + render mode are unit-testable without a DOM.
 */
export function lotusImgProps({ size = 56, bloom = false, label, className }: LotusMarkProps) {
  const classes = ['chiwit-lotus'];
  if (bloom) classes.push('chiwit-lotus--bloom');
  if (className) classes.push(className);
  const a11y = label ? { alt: label } : { alt: '', 'aria-hidden': true as const };
  return { src: assetUrl(LOTUS_ASSET), className: classes.join(' '), width: size, height: size, ...a11y };
}

/**
 * Reusable chiwit lotus brand mark. Resolves its asset under the runtime base
 * (so it never 404s inside `/__shippie-run/chiwit/`). With `label` it's an
 * accessible image; without, it's decorative. `bloom` adds a gentle entrance
 * that respects reduced motion. Uses only chiwit's own tokens/classes.
 */
export function LotusMark(props: LotusMarkProps) {
  return <img {...lotusImgProps(props)} />;
}
