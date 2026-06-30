// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WatchChip } from './WatchChip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

function render(el: React.ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('WatchChip', () => {
  it('renders the chip with text and dot when tv is provided', () => {
    const el = render(<WatchChip tv="TNT Sports" />);
    const chip = el.querySelector('.watch-chip');
    expect(chip).not.toBeNull();
    expect(chip!.textContent).toContain('TNT Sports');
    expect(el.querySelector('.watch-chip-dot')).not.toBeNull();
  });

  it('renders nothing when tv is omitted', () => {
    const el = render(<WatchChip />);
    expect(el.querySelector('.watch-chip')).toBeNull();
    expect(el.firstChild).toBeNull();
  });

  it('renders nothing when tv is null', () => {
    const el = render(<WatchChip tv={null} />);
    expect(el.querySelector('.watch-chip')).toBeNull();
    expect(el.firstChild).toBeNull();
  });

  it('renders nothing when tv is an empty string', () => {
    const el = render(<WatchChip tv="" />);
    expect(el.querySelector('.watch-chip')).toBeNull();
  });
});
