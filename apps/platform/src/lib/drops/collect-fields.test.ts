import { describe, expect, it } from 'vitest';
import { validateFields, type CollectField } from './collect-fields';

describe('validateFields — the create-time structured-reply schema cleaner', () => {
  it('drops empty rows (no label) and keeps the labelled ones', () => {
    const out = validateFields([
      { label: 'Name', type: 'text' },
      { label: '   ', type: 'longtext' },
      { label: '', type: 'choice' },
      { label: 'Message', type: 'longtext' },
    ]);
    expect(out.map((f) => f.label)).toEqual(['Name', 'Message']);
  });

  it('caps at 5 fields', () => {
    const raw = Array.from({ length: 9 }, (_, i) => ({ label: `Q${i}`, type: 'text' as const }));
    const out = validateFields(raw);
    expect(out).toHaveLength(5);
    expect(out.map((f) => f.label)).toEqual(['Q0', 'Q1', 'Q2', 'Q3', 'Q4']);
  });

  it('derives a slug id from the label', () => {
    const out = validateFields([{ label: 'Are you Coming?', type: 'choice' }]);
    expect(out[0].id).toBe('are-you-coming');
  });

  it('keeps ids unique with an indexed fallback when labels collide', () => {
    const out = validateFields([
      { label: 'Name', type: 'text' },
      { label: 'Name', type: 'text' },
    ]);
    expect(out[0].id).toBe('name');
    expect(out[1].id).not.toBe('name');
    expect(new Set(out.map((f) => f.id)).size).toBe(2);
  });

  it('falls back to an indexed id when the label has no slug chars', () => {
    const out = validateFields([{ label: '!!!', type: 'text' }, { label: '???', type: 'text' }]);
    // '!!!' has no slug chars but a non-empty label, so it is kept with a fallback id.
    expect(out).toHaveLength(2);
    expect(out[0].id).toBeTruthy();
    expect(out[1].id).toBeTruthy();
    expect(out[0].id).not.toBe(out[1].id);
  });

  it("defaults type to 'longtext' when missing or invalid", () => {
    const out = validateFields([
      { label: 'A' },
      { label: 'B', type: 'banana' as unknown as CollectField['type'] },
      { label: 'C', type: 'text' },
    ]);
    expect(out[0].type).toBe('longtext');
    expect(out[1].type).toBe('longtext');
    expect(out[2].type).toBe('text');
  });

  it('preserves options + required through the cleaner', () => {
    const out = validateFields([
      { label: 'Coming?', type: 'choice', options: ['Yes', 'No'], required: true },
    ]);
    expect(out[0]).toMatchObject({ type: 'choice', options: ['Yes', 'No'], required: true });
  });

  it('returns [] for non-array / empty input', () => {
    expect(validateFields(undefined)).toEqual([]);
    expect(validateFields(null)).toEqual([]);
    expect(validateFields([])).toEqual([]);
    expect(validateFields('nope' as unknown)).toEqual([]);
  });
});
