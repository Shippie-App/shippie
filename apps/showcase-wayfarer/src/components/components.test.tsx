import { describe, it, expect, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';
import React from 'react';
import { renderToString } from 'react-dom/server';
beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document });
});

// Simple render helpers (no JSDOM needed for these pure-logic tests)
import { BoardingPassCard } from './BoardingPassCard.tsx';
import { SaveChip } from './SaveChip.tsx';
import { TabNav } from './TabNav.tsx';
import { SafetyMeter } from './SafetyMeter.tsx';
import { SectionRule } from './SectionRule.tsx';

// Since we can't do DOM rendering easily with bun:test, we test the component functions return JSX
describe('BoardingPassCard', () => {
  it('is a function (component)', () => {
    expect(typeof BoardingPassCard).toBe('function');
  });

  it('accepts required props without throwing', () => {
    expect(() => BoardingPassCard({
      name: 'Tokyo',
      country: 'Japan',
      tagline: 'Order inside the chaos.',
      cityColour: '#2d3a8c',
      stats: [{ label: 'Temp', value: '9–26°C' }],
    })).not.toThrow();
  });
});

describe('SaveChip', () => {
  it('is a function (component)', () => {
    expect(typeof SaveChip).toBe('function');
  });
});

describe('TabNav', () => {
  it('is a function (component)', () => {
    expect(typeof TabNav).toBe('function');
  });

  it('accepts all valid tab ids without throwing (via renderToString)', () => {
    const tabs: Array<'explore' | 'saved' | 'trips'> = ['explore', 'saved', 'trips'];
    for (const tab of tabs) {
      expect(() =>
        renderToString(React.createElement(TabNav, { active: tab, onChange: () => {} }))
      ).not.toThrow();
    }
  });

  // --- Sticky + safe-area tests ---

  it('renders with position:sticky (not position:absolute)', () => {
    const html = renderToString(React.createElement(TabNav, { active: 'explore', onChange: () => {} }));
    // Should contain sticky
    expect(html).toContain('sticky');
    // Must NOT use absolute for the nav container
    const navMatch = html.match(/data-testid="tab-nav"[^>]*style="([^"]*)"/);
    expect(navMatch).not.toBeNull();
    expect(navMatch![1]).toContain('sticky');
    expect(navMatch![1]).not.toContain('absolute');
  });

  it('renders with bottom:0 (pinned to viewport bottom)', () => {
    const html = renderToString(React.createElement(TabNav, { active: 'explore', onChange: () => {} }));
    const navMatch = html.match(/data-testid="tab-nav"[^>]*style="([^"]*)"/);
    expect(navMatch![1]).toContain('bottom:0');
  });

  it('renders paddingBottom referencing env(safe-area-inset-bottom)', () => {
    const html = renderToString(React.createElement(TabNav, { active: 'explore', onChange: () => {} }));
    expect(html).toContain('safe-area-inset-bottom');
  });

  it('tab buttons have minHeight >= 44px (touch target)', () => {
    const html = renderToString(React.createElement(TabNav, { active: 'explore', onChange: () => {} }));
    // Each button should have minHeight:44px
    expect(html).toContain('min-height:44px');
  });

  it('renders all three tab labels: Explore, Saved, Trips', () => {
    const html = renderToString(React.createElement(TabNav, { active: 'explore', onChange: () => {} }));
    expect(html).toContain('Explore');
    expect(html).toContain('Saved');
    expect(html).toContain('Trips');
  });

  it('active tab is bold (#0e0e0e), inactive is muted (#9a9590)', () => {
    const html = renderToString(React.createElement(TabNav, { active: 'trips', onChange: () => {} }));
    // Should contain amber-black for active
    expect(html).toContain('#0e0e0e');
    // Should contain mid grey for inactive
    expect(html).toContain('#9a9590');
  });
});

describe('SafetyMeter', () => {
  it('is a function (component)', () => {
    expect(typeof SafetyMeter).toBe('function');
  });
});

describe('SectionRule', () => {
  it('is a function (component)', () => {
    expect(typeof SectionRule).toBe('function');
  });

  it('does not use icon characters', () => {
    // SectionRule should use text labels only, not icon characters
    const result = SectionRule({ label: 'Safety' });
    // The label should be a string
    expect(typeof (result as any).props.children[0].props.children).toBe('string');
  });
});
