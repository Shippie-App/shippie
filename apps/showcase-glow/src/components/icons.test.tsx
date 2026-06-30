import { describe, expect, it } from 'bun:test';
import { StatusBar } from './icons.tsx';

describe('StatusBar', () => {
  it('does not render fake mobile browser chrome', () => {
    expect(StatusBar()).toBeNull();
  });
});
