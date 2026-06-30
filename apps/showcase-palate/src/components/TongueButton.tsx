// palate. — TongueButton
// The tongue logo as a remix action button.
// When spinning=true, applies .tongue-btn--spinning (CSS keyframe).
// prefers-reduced-motion: opacity pulse, no rotation (handled entirely in CSS).

import React from 'react';
import { assetUrl } from '../lib/asset-url.ts';

interface TongueButtonProps {
  onClick: () => void;
  spinning: boolean;
  /** Optional size in px for the tongue image (default 32). */
  size?: number;
  /** Button label shown below the tongue image. */
  label?: string;
  disabled?: boolean;
  /** aria-label for the button; defaults to "Remix recipe". */
  ariaLabel?: string;
}

export function TongueButton({
  onClick,
  spinning,
  size = 32,
  label,
  disabled,
  ariaLabel = 'Remix recipe',
}: TongueButtonProps) {
  return (
    <button
      type="button"
      className={`tongue-btn${spinning ? ' tongue-btn--spinning' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-busy={spinning}
    >
      <img
        src={assetUrl('brand/palate-logo.png')}
        alt=""
        className="tongue-btn__img"
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
      {label && <span className="tongue-btn__label">{label}</span>}
    </button>
  );
}
