import { describe, expect, it } from 'vitest';
import { filesFromJsonPayload } from './service';

describe('filesFromJsonPayload — collect parsing', () => {
  it('preserves replyCta through the JSON payload parser', () => {
    const parsed = filesFromJsonPayload({
      html_content: '<p>hi</p>',
      collect: { mode: 'feedback', publicKeyB64: 'AAAA', prompt: 'Will you be joining us?', replyCta: 'RSVP →' },
    });
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.collect?.replyCta).toBe('RSVP →');
  });
});
