import type { Recipe } from '../types.ts';

export function ratioNumber(ratio: string): number {
  const n = parseFloat(ratio.split(':')[1] ?? '');
  return Number.isFinite(n) ? n : 0;
}

export function yieldFromRatio(dose: number, ratio: string): number {
  return Math.round(dose * ratioNumber(ratio));
}

export function ratioStringFromYield(dose: number, yieldG: number): string {
  if (dose <= 0) return '1:0';
  const n = Math.round((yieldG / dose) * 10) / 10;
  return `1:${Number.isInteger(n) ? n : n.toFixed(1)}`;
}

export function setActiveRecipe(recipes: Recipe[], id: string): Recipe[] {
  const target = recipes.find((r) => r.id === id);
  if (!target) return recipes;
  return recipes.map((r) =>
    r.bagId === target.bagId ? { ...r, isActive: r.id === id } : r,
  );
}
