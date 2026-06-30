import { describe, expect, it } from 'bun:test';
import { buildBatchFromTemplate, templatesForCategory } from './templates.ts';

const NOW = 1_700_000_000_000;

describe('fermentation templates', () => {
  it('offers a biga pizza template with a preferment formula', () => {
    const template = templatesForCategory('pizza').find((t) => t.id === 'biga-pizza');
    expect(template).toBeDefined();
    const batch = buildBatchFromTemplate(template!, { name: 'Friday pizza' }, NOW);
    expect(batch.formula.preferment).toBe('biga');
    expect(batch.stages[0]!.name).toContain('Biga');
  });

  it('keeps poolish as the default preferment on the baguette template', () => {
    const template = templatesForCategory('bread').find((t) => t.id === 'baguette-poolish');
    expect(template).toBeDefined();
    const batch = buildBatchFromTemplate(template!, {}, NOW);
    expect(batch.formula.preferment).toBe('poolish');
  });

  it('lets user-entered formula values override template defaults', () => {
    const template = templatesForCategory('pizza').find((t) => t.id === 'biga-pizza');
    expect(template).toBeDefined();
    const batch = buildBatchFromTemplate(template!, { formula: { preferment: 'poolish' } }, NOW);
    expect(batch.formula.preferment).toBe('poolish');
  });
});
