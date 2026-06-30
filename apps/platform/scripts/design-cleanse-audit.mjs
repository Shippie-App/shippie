import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const repoRoot = new URL('../../..', import.meta.url).pathname;
const roots = [
  join(root, 'src'),
  join(repoRoot, 'packages/design-tokens/src'),
];
const failMode = process.argv.includes('--fail');

const checks = [
  {
    label: 'blur over 6px',
    pattern: /blur\((?:[7-9]|[1-9]\d+)px\)/,
  },
  {
    label: 'square radius',
    pattern: /border-radius:\s*0\s*;/,
  },
  {
    label: 'hard-coded Fraunces',
    pattern: /Fraunces|font-family:\s*'Fraunces'/,
  },
  {
    label: 'retired public phrase',
    pattern: /Open source local apps|Fork on GitHub|Remix this app|Report this app|Open tool|Clear this tool|Saved tools|No saved tools|Browse all tools|builder tools|Operator tools|local tool zip|This tool may need|This tool isn|This Shippie tool|Could not save this tool|Re-sealing this tool|Save this tool|Local Tool eligibility|Eligible local tool|Shippie tools store|Marketplace tools|local tools only|npx @shippie\/cli remix/,
  },
];

const extensions = new Set(['.svelte', '.ts', '.js', '.css', '.html', '.md', '.json']);

function allowedFile(path) {
  return [...extensions].some((ext) => path.endsWith(ext));
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.svelte-kit') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(path);
    } else if (allowedFile(path)) {
      yield path;
    }
  }
}

const findings = [];
for (const dir of roots) {
  for await (const file of walk(dir)) {
    const text = await readFile(file, 'utf8');
    const lines = text.split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      for (const check of checks) {
        if (check.pattern.test(line)) {
          findings.push({
            check: check.label,
            file: relative(repoRoot, file),
            line: index + 1,
            text: line.trim(),
          });
        }
      }
    }
  }
}

if (findings.length === 0) {
  console.log('design-cleanse-audit: clean');
  process.exit(0);
}

for (const finding of findings) {
  console.error(`${finding.file}:${finding.line} [${finding.check}] ${finding.text}`);
}

if (failMode) process.exit(1);
