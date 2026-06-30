import { describe, it, expect } from 'vitest';
import { describeDropFile } from './describe-drop-file';

describe('describeDropFile', () => {
  it('maps a pdf to Documents with a render hint', () => {
    const d = describeDropFile('invoice.pdf');
    expect(d.group).toBe('Documents');
    expect(d.renderHint).toMatch(/in-page|opens/i);
    expect(d.blocked).toBe(false);
  });
  it('maps an image and audio', () => {
    expect(describeDropFile('photo.jpg').group).toBe('Images');
    expect(describeDropFile('clip.mp3').group).toBe('Audio & video');
  });
  it('flags a blocked executable', () => {
    expect(describeDropFile('setup.exe').blocked).toBe(true);
  });
  it('falls back gracefully for an unknown extension', () => {
    const d = describeDropFile('mystery.zzz');
    expect(d.group).toBe('File');
    expect(d.blocked).toBe(false);
  });
});
