/**
 * Wayfarer expand helper — builds the prompt and extracts text for the
 * expand-on-demand detail endpoint.
 *
 * The prompt is deliberately conservative: it asks for accurate practical
 * detail and explicitly forbids inventing specific facts (prices, hours,
 * addresses) the model can't verify.
 */

export type ExpandKind = 'gem' | 'food' | 'tip';

export interface ExpandRequest {
  city: string;
  country: string;
  kind: ExpandKind;
  title: string;
  context: string;
}

const KIND_LABELS: Record<ExpandKind, string> = {
  gem: 'off-the-beaten-track place',
  food: 'food or dish',
  tip: 'local travel tip',
};

/**
 * Build a concise expansion prompt for a single guide item.
 * Designed to minimise hallucination: explicitly forbids invented specifics.
 */
export function buildExpandPrompt(req: ExpandRequest): string {
  const kindLabel = KIND_LABELS[req.kind];
  return `You are a knowledgeable local in ${req.city}, ${req.country}, giving a friend more practical detail about one ${kindLabel}.

Item: "${req.title}"
Known context: "${req.context}"

Write 2–4 sentences of accurate, practical detail a visitor would actually find useful.
Focus on: how to get there, when to go, what to order or do, what to watch out for.

IMPORTANT accuracy rules:
- If you are not certain of a specific fact (exact price, opening hours, a street address), speak in general terms rather than inventing specifics.
- Do not invent names of people, establishments, or streets you are not certain about.
- No hedging phrases like "as of my knowledge cutoff" — just write directly.
- No tourist-brochure language.
- Output the plain text expansion only. No JSON, no markdown, no title.`;
}

/**
 * Extract plain text from the model response (strips any accidental fencing).
 */
export function extractExpandText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  // Strip ```-fenced blocks if the model wraps its output
  const stripped = raw
    .replace(/```[a-z]*\s*/gi, '')
    .replace(/```/g, '')
    .replace(/[“”]/g, '"')
    .replace(/['']/g, "'")
    .trim();
  return stripped;
}
