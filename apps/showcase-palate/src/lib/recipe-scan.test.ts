import { describe, expect, it } from 'bun:test';
import { extractRecipeTextFromFile, extractRecipeTextFromHtml } from './recipe-scan.ts';

describe('extractRecipeTextFromFile', () => {
  it('reads plain text recipe files', async () => {
    const file = new File([
      'Scones\n\nIngredients:\n200 g flour\n\nMethod:\nBake for 12 minutes.',
    ], 'scones.txt', { type: 'text/plain' });

    const result = await extractRecipeTextFromFile(file);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.source).toBe('text-file');
      expect(result.text).toContain('Scones');
      expect(result.text).toContain('200 g flour');
    }
  });

  it('turns schema.org HTML uploads into parseable recipe text', async () => {
    const file = new File([`
      <html><head>
        <script type="application/ld+json">
        {
          "@type": "Recipe",
          "name": "Upload Soup",
          "recipeYield": "4 servings",
          "recipeIngredient": ["2 onions", "500 ml stock"],
          "recipeInstructions": ["Cook onions.", "Add stock and simmer for 15 minutes."]
        }
        </script>
      </head><body></body></html>
    `], 'soup.html', { type: 'text/html' });

    const result = await extractRecipeTextFromFile(file);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.source).toBe('html-file');
      expect(result.text).toContain('Upload Soup');
      expect(result.text).toContain('Serves 4');
      expect(result.text).toContain('500 ml stock');
      expect(result.text).toContain('2. Add stock');
    }
  });

  it('uses injected OCR for image files', async () => {
    const file = new File(['fake-image'], 'recipe.png', { type: 'image/png' });
    const result = await extractRecipeTextFromFile(file, {
      runImageOcr: async () => 'Pancakes\n\nIngredients:\n2 eggs\n\nMethod:\nWhisk for 30 seconds.',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.source).toBe('image-ocr');
      expect(result.text).toContain('Pancakes');
    }
  });

  it('fails clearly for image files when OCR is unavailable', async () => {
    const file = new File(['fake-image'], 'recipe.jpg', { type: 'image/jpeg' });
    const result = await extractRecipeTextFromFile(file);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('image-ocr-unavailable');
      expect(result.message).toContain('OCR');
    }
  });

  it('fails clearly when the image OCR runtime throws', async () => {
    const file = new File(['fake-image'], 'recipe.jpg', { type: 'image/jpeg' });
    const result = await extractRecipeTextFromFile(file, {
      runImageOcr: async () => {
        throw new Error('runtime missing');
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('image-ocr-unavailable');
      expect(result.message).toContain('OCR');
    }
  });

  it('rejects unsupported files', async () => {
    const file = new File(['%PDF'], 'recipe.pdf', { type: 'application/pdf' });
    const result = await extractRecipeTextFromFile(file);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('unsupported-file');
  });
});

describe('extractRecipeTextFromHtml', () => {
  it('falls back to visible HTML text when no JSON-LD exists', () => {
    const text = extractRecipeTextFromHtml('<main><h1>Toast</h1><p>Ingredients:</p><p>1 slice bread</p><p>Method:</p><p>Toast it.</p></main>');
    expect(text).toContain('Toast');
    expect(text).toContain('1 slice bread');
  });
});
