/**
 * shippie drop [path]
 *
 * Send a small app to Drops and print the unlisted live link. This is the
 * terminal twin of the MCP drop_app tool: anonymous, temporary, and narrow.
 */
import { dropApp, DropAppError, type DropAppInput, type DropAppResult } from '@shippie/core';

export type DropCommandOptions = {
  html?: string;
  files?: string;
  title?: string;
  api?: string;
  dropImpl?: typeof dropApp;
};

export async function dropCommand(path: string | undefined, opts: DropCommandOptions): Promise<void> {
  const dropImpl = opts.dropImpl ?? dropApp;

  let input: DropAppInput;
  try {
    input = resolveDropInput(path, opts);
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
    return;
  }

  try {
    const result = await dropImpl(input, { apiUrl: opts.api ?? 'https://shippie.app' });
    console.log(formatDropResult(result, opts.api ?? 'https://shippie.app'));
  } catch (err) {
    const message = err instanceof DropAppError ? err.message : (err as Error).message;
    console.error(`Could not drop app: ${message}`);
    process.exitCode = 1;
  }
}

export function resolveDropInput(path: string | undefined, opts: DropCommandOptions): DropAppInput {
  const provided = [
    path ? 'path' : null,
    typeof opts.html === 'string' ? 'html' : null,
    typeof opts.files === 'string' ? 'files' : null,
  ].filter((kind): kind is 'path' | 'html' | 'files' => kind !== null);

  if (provided.length !== 1) {
    throw new Error('Choose exactly one input: a path, --html, or --files.');
  }

  if (provided[0] === 'path') {
    return withTitle({ path: path! }, opts.title);
  }

  if (provided[0] === 'html') {
    return withTitle({ html: opts.html! }, opts.title);
  }

  return withTitle({ files: parseFilesJson(opts.files!) }, opts.title);
}

export function formatDropResult(result: DropAppResult, apiUrl: string): string {
  const lines = [
    `${result.title}`,
    `Unlisted link: ${result.url}`,
    'Live & unlisted - anyone with the link can open it.',
  ];
  if (result.expiresAt) lines.push(`Expires: ${result.expiresAt}`);
  if (result.claimUrl) lines.push(`Claim to keep: ${absoluteUrl(apiUrl, result.claimUrl)}`);
  if (result.warnings?.length) lines.push('', ...result.warnings);
  return lines.join('\n');
}

function parseFilesJson(json: string): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('--files must be valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--files must be a JSON object mapping paths to text content.');
  }

  const files: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== 'string') {
      throw new Error(`--files value for "${key}" must be a string.`);
    }
    files[key] = value;
  }
  return files;
}

function withTitle<T extends { title?: string }>(input: Omit<T, 'title'>, title: string | undefined): T {
  return (title ? { ...input, title } : input) as T;
}

function absoluteUrl(apiUrl: string, value: string): string {
  try {
    return new URL(value, apiUrl).toString();
  } catch {
    return value;
  }
}
