/**
 * Publishes the BASIC examples of basic/ for the editor: each .bas file is
 * checked (name, REM header, length) and copied to public/basic/, listed in
 * public/basic/index.json.
 *
 * Usage: npm run basic [-- --out public/basic]
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { exampleListing, type ExampleListing } from '../src/ui/basic-examples';

export const EXAMPLES = 'basic';
const INDEX = 'index.json';

/** The .bas files of basic/, in alphabetical order. */
export function exampleFiles(root = EXAMPLES): string[] {
  return readdirSync(root)
    .filter((name) => name.endsWith('.bas'))
    .sort();
}

/** Every example of basic/ with its listing; throws, naming the file, when one breaks the rules. */
export function loadExamples(root = EXAMPLES): { listing: ExampleListing; text: string }[] {
  return exampleFiles(root).map((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    return { listing: exampleListing(file, text), text };
  });
}

function main(): void {
  const { values } = parseArgs({ options: { out: { type: 'string', default: 'public/basic' } } });
  // Files are rewritten in place, so that a running dev server keeps serving the folder.
  mkdirSync(values.out, { recursive: true });
  const stale = new Set(readdirSync(values.out));
  const examples = loadExamples();
  for (const { listing, text } of examples) {
    writeFileSync(join(values.out, listing.file), text);
    stale.delete(listing.file);
  }
  writeFileSync(
    join(values.out, INDEX),
    `${JSON.stringify(
      examples.map(({ listing }) => listing),
      null,
      2,
    )}\n`,
  );
  stale.delete(INDEX);
  for (const name of stale) rmSync(join(values.out, name), { force: true });
  console.log(`${values.out}: ${examples.length} BASIC examples`);
}

if (process.argv[1]?.endsWith('build-basic.ts')) main();
