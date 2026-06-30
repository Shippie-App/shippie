import { parseSchemaOrgRecipe } from './url-import.ts';

const TESSERACT_URL = '/__esm/tesseract.js@6.0.1';

export type RecipeScanSource = 'text-file' | 'html-file' | 'image-ocr';
export type RecipeScanFailureReason =
  | 'unsupported-file'
  | 'image-ocr-unavailable'
  | 'image-ocr-empty'
  | 'read-failed';

export type RecipeScanResult =
  | { ok: true; source: RecipeScanSource; text: string }
  | { ok: false; reason: RecipeScanFailureReason; message: string };

export type RecipeScanProgress =
  | { phase: 'reading' }
  | { phase: 'ocr-loading' }
  | { phase: 'ocr-progress'; progress?: number; status?: string }
  | { phase: 'done' };

export type RecipeImageOcrRunner = (
  file: Blob,
  onProgress?: (progress: RecipeScanProgress) => void,
) => Promise<string>;

interface RecipeScanOptions {
  runImageOcr?: RecipeImageOcrRunner;
  onProgress?: (progress: RecipeScanProgress) => void;
}

interface TesseractModule {
  recognize: (
    input: Blob,
    language?: string,
    options?: {
      logger?: (info: unknown) => void;
      tessedit_pageseg_mode?: number;
    },
  ) => Promise<{ data?: { text?: string } }>;
  PSM?: { AUTO?: number };
}

export async function extractRecipeTextFromFile(
  file: File | Blob,
  opts: RecipeScanOptions = {},
): Promise<RecipeScanResult> {
  const name = 'name' in file ? file.name : '';
  const type = file.type.toLowerCase();

  try {
    opts.onProgress?.({ phase: 'reading' });
    if (isHtmlFile(name, type)) {
      const html = await file.text();
      const text = extractRecipeTextFromHtml(html);
      return text
        ? { ok: true, source: 'html-file', text }
        : { ok: false, reason: 'read-failed', message: "Couldn't find readable recipe text in that HTML file." };
    }

    if (isTextFile(name, type)) {
      const text = normaliseExtractedText(await file.text());
      return text
        ? { ok: true, source: 'text-file', text }
        : { ok: false, reason: 'read-failed', message: "That file didn't contain readable recipe text." };
    }

    if (type.startsWith('image/')) {
      if (!opts.runImageOcr) {
        return {
          ok: false,
          reason: 'image-ocr-unavailable',
          message: 'Photo and screenshot scan needs the Shippie on-device OCR runtime. Paste the recipe text for now.',
        };
      }
      let text = '';
      try {
        text = normaliseExtractedText(await opts.runImageOcr(file, opts.onProgress));
      } catch {
        return {
          ok: false,
          reason: 'image-ocr-unavailable',
          message: 'Photo and screenshot scan needs the Shippie on-device OCR runtime. Paste the recipe text for now.',
        };
      }
      return text
        ? { ok: true, source: 'image-ocr', text }
        : { ok: false, reason: 'image-ocr-empty', message: "I couldn't read recipe text from that image. Try a sharper screenshot or paste the text." };
    }
  } catch {
    return { ok: false, reason: 'read-failed', message: "Couldn't read that file. Try paste/type instead." };
  } finally {
    opts.onProgress?.({ phase: 'done' });
  }

  return {
    ok: false,
    reason: 'unsupported-file',
    message: 'Use a text, markdown, HTML, or image file.',
  };
}

export async function runRecipeImageOcr(
  file: Blob,
  onProgress?: (progress: RecipeScanProgress) => void,
): Promise<string> {
  onProgress?.({ phase: 'ocr-loading' });
  let tesseract: TesseractModule;
  try {
    tesseract = (await import(/* @vite-ignore */ TESSERACT_URL)) as TesseractModule;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown error';
    throw new Error(`On-device OCR runtime is not available. (${msg})`);
  }

  const result = await tesseract.recognize(file, 'eng', {
    tessedit_pageseg_mode: tesseract.PSM?.AUTO,
    logger: (info: unknown) => {
      if (!info || typeof info !== 'object') return;
      const data = info as Record<string, unknown>;
      const status = typeof data.status === 'string' ? data.status : undefined;
      const progress = typeof data.progress === 'number' ? data.progress * 100 : undefined;
      onProgress?.({ phase: 'ocr-progress', status, progress });
    },
  });
  return (result.data?.text ?? '').trim();
}

export function extractRecipeTextFromHtml(html: string): string {
  const structured = parseSchemaOrgRecipe(html);
  if (structured) {
    return [
      structured.title,
      '',
      `Serves ${structured.servings}`,
      '',
      'Ingredients:',
      ...structured.ingredients.map((ingredient) => {
        const qty = ingredient.qty != null ? `${formatQty(ingredient.qty)} ` : '';
        const unit = ingredient.unit ? `${ingredient.unit} ` : '';
        const note = ingredient.note ? ` (${ingredient.note})` : '';
        return `${qty}${unit}${ingredient.name}${note}`.trim();
      }),
      '',
      'Method:',
      ...structured.steps.map((step, index) => `${index + 1}. ${step.text}`),
    ].join('\n').trim();
  }

  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n');

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(withoutScripts, 'text/html');
    return normaliseExtractedText(doc.body?.innerText || doc.body?.textContent || '');
  }

  return normaliseExtractedText(
    decodeBasicEntities(withoutScripts.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|li|h\d|div|section)>/gi, '\n').replace(/<[^>]+>/g, ' ')),
  );
}

function isTextFile(name: string, type: string): boolean {
  const lower = name.toLowerCase();
  return (
    type.startsWith('text/') ||
    type === 'application/json' ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.markdown')
  );
}

function isHtmlFile(name: string, type: string): boolean {
  const lower = name.toLowerCase();
  return type === 'text/html' || lower.endsWith('.html') || lower.endsWith('.htm');
}

function normaliseExtractedText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function formatQty(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(Number(qty.toFixed(3)));
}
