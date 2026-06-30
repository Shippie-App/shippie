import { describe, expect, it, beforeAll } from 'bun:test';
import { Window } from 'happy-dom';

beforeAll(() => {
  const win = new Window();
  Object.assign(globalThis, { window: win, document: win.document, navigator: win.navigator });
});

import React from 'react';
import { renderToString } from 'react-dom/server';
import { BackupPanel } from './BackupPanel.tsx';

describe('BackupPanel', () => {
  it('renders the off-state with the shared Shippie Vault CTA', () => {
    const html = renderToString(React.createElement(BackupPanel, {}));
    expect(html).toContain('data-testid="backup-panel"');
    expect(html).toContain('Back up');
    expect(html).toContain('One recovery phrase protects every Shippie app');
    expect(html).toContain('Turn on Shippie Vault');
    expect(html).toContain('data-testid="backup-turn-on"');
    expect(html).toContain('data-testid="backup-restore-open"');
  });
});
