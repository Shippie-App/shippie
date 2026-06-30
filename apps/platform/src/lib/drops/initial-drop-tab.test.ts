import { describe, it, expect } from 'vitest';
import { initialDropTab } from './initial-drop-tab';

describe('initialDropTab', () => {
  it('opens the App tab for ?new=app', () => {
    expect(initialDropTab('?new=app')).toBe('app');
    expect(initialDropTab('new=app')).toBe('app');
  });
  it('defaults to drop otherwise', () => {
    expect(initialDropTab('')).toBe('drop');
    expect(initialDropTab('?foo=bar')).toBe('drop');
    expect(initialDropTab('?new=zip')).toBe('drop');
  });
});
