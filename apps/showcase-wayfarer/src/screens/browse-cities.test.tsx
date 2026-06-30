import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});
import React from 'react';
import { renderToString } from 'react-dom/server';
import { BrowseCitiesScreen } from './BrowseCities.tsx';

describe('BrowseCitiesScreen', () => {
  it('renders without throwing', () => {
    expect(() => renderToString(
      React.createElement(BrowseCitiesScreen, { passport: null, onBack: () => {}, onCitySelected: () => {} })
    )).not.toThrow();
  });
  it('renders back button', () => {
    const html = renderToString(
      React.createElement(BrowseCitiesScreen, { passport: null, onBack: () => {}, onCitySelected: () => {} })
    );
    expect(html).toContain('Explore');
  });
  it('renders region filter chips', () => {
    const html = renderToString(
      React.createElement(BrowseCitiesScreen, { passport: null, onBack: () => {}, onCitySelected: () => {} })
    );
    expect(html).toContain('All');
    expect(html).toContain('Europe');
    expect(html).toContain('Asia');
  });
  it('renders city tiles', () => {
    const html = renderToString(
      React.createElement(BrowseCitiesScreen, { passport: null, onBack: () => {}, onCitySelected: () => {} })
    );
    expect(html).toContain('London');
    expect(html).toContain('Sydney');
  });
  it('renders city count', () => {
    const html = renderToString(
      React.createElement(BrowseCitiesScreen, { passport: null, onBack: () => {}, onCitySelected: () => {} })
    );
    // React SSR serialises JSX expressions as `{n}<!-- --> cities` or just `{n} cities`
    // Match either form
    expect(html).toMatch(/\d+(?:<!.*?>)? cities/);
  });
  it('does not show overlay by default', () => {
    const html = renderToString(
      React.createElement(BrowseCitiesScreen, { passport: null, onBack: () => {}, onCitySelected: () => {} })
    );
    expect(html).not.toContain('Your guide will open automatically.');
  });
});
