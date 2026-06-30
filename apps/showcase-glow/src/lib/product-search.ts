import { PRODUCT_CATEGORY_LABELS, type Product } from '../db/schema.ts';
import { productActives, productIngredients } from '../db/queries.ts';
import { parseProduct } from './recommendations.ts';

export interface ProductSearchHit {
  product: Product;
  score: number;
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((token) => token.length > 1);
}

function productSearchText(product: Product): string {
  const category = product.category ? PRODUCT_CATEGORY_LABELS[product.category] : '';
  return [
    product.name,
    product.brand ?? '',
    product.category ?? '',
    category,
    productActives(product).join(' '),
    productIngredients(product).join(' '),
  ].join(' ');
}

function scoreTokens(queryTokens: string[], haystackTokens: string[]): number {
  let score = 0;
  for (const q of queryTokens) {
    for (const token of haystackTokens) {
      if (token === q) {
        score += 3;
        break;
      }
      if (q.length >= 3 && (token.startsWith(q) || token.includes(q) || q.includes(token))) {
        score += 1;
        break;
      }
    }
  }
  return score;
}

export function searchProducts(query: string, products: readonly Product[], limit = 5): ProductSearchHit[] {
  const queryTokens = tokens(query);
  if (products.length === 0) return [];
  if (queryTokens.length === 0) {
    return products.slice(0, limit).map((product) => ({ product, score: 0 }));
  }
  return products
    .map((product) => ({
      product,
      score: scoreTokens(queryTokens, tokens(productSearchText(product))),
    }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name))
    .slice(0, limit);
}

export function productIngredientText(product: Product): string {
  return productIngredients(product).join(', ');
}

export function analyseRoutineEntry(name: string, ingredientsText: string) {
  const source = ingredientsText.trim() || name;
  return parseProduct(source);
}

export function routineActiveKeys(name: string, ingredientsText: string, product?: Product | null): string[] {
  const stored = product ? productActives(product) : [];
  if (stored.length > 0) return stored;
  return analyseRoutineEntry(name, ingredientsText).actives.map((active) => active.key);
}
