#!/usr/bin/env node
/**
 * Print the default-tokenizer golden file for the regression test.
 *
 *   node scripts/default-mode-golden.js <path-to-src>
 *
 * <path-to-src> is the src/ directory of the commit to record (the pre-Ovid
 * base); the corpus always comes from this checkout. See
 * src/__tests__/fixtures/default-mode-corpus.js.
 */

import { resolve } from 'path';
import { pathToFileURL } from 'url';
import { CORPUS, DEFAULT_DIALECTS } from '../src/__tests__/fixtures/default-mode-corpus.js';

const srcDir = process.argv[2];
if (!srcDir) {
  console.error('usage: node scripts/default-mode-golden.js <path-to-src>');
  process.exit(2);
}
const lib = await import(pathToFileURL(resolve(srcDir, 'index.js')).href);

const golden = CORPUS.map((query) => ({
  query,
  tokens: lib.tokenize(query),
  results: Object.fromEntries(DEFAULT_DIALECTS.map((db) => {
    const { violations, structurallyComplete } = lib.validate(query, [db]);
    return [db, { violations, structurallyComplete }];
  })),
}));

// One corpus entry per line keeps diffs readable without bloating the file.
process.stdout.write('[\n' + golden.map((g) => JSON.stringify(g)).join(',\n') + '\n]\n');
