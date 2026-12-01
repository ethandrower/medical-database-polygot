#!/usr/bin/env node
/**
 * Re-verifies every tag in the PubMed and PMC allow-lists against NCBI
 * E-utilities (about 170 requests, roughly 70 seconds).
 *
 *   npm run verify:ncbi-tags
 *
 * A tag fails when NCBI rewrites `term[tag]` as an All Fields search, which
 * is what it does with a tag it does not recognise. Exit code 1 on any
 * failure: the allow-list in src/dialects/data/ncbi-tags.js needs updating.
 */

import { ncbi, ncbiFellBackToAllFields } from './clients.js';
import { PUBMED_TAGS, PMC_TAGS, PUBMED_NOEXP_TAGS, PMC_NOEXP_TAGS } from '../src/dialects/data/ncbi-tags.js';

// [all] is All Fields by definition, so the fallback check cannot judge it.
const SKIP = new Set(['all', 'all fields']);
const DATE_TAGS = new Set(['dp', 'pdat', 'epdat', 'ppdat', 'pubdate', 'edat', 'crdt', 'dcom', 'mhda', 'lr', 'pmcrdat', 'publication date']);

function sampleTerm(tag) {
  if (tag === 'pmid' || tag === 'uid') return `12345[${tag}]`;
  if (DATE_TAGS.has(tag)) return `2020[${tag}]`;
  if (tag === 'la' || tag === 'language') return `english[${tag}]`;
  if (['filter', 'sb', 'subset'].includes(tag)) return `"open access"[${tag}]`;
  return `stent[${tag}]`;
}

const jobs = [
  ...PUBMED_TAGS.map((t) => ['pubmed', t]),
  ...PMC_TAGS.map((t) => ['pmc', t]),
  ...PUBMED_NOEXP_TAGS.map((t) => ['pubmed', `${t}:noexp`]),
  ...PMC_NOEXP_TAGS.map((t) => ['pmc', `${t}:noexp`]),
].filter(([, t]) => !SKIP.has(t));

const failures = [];
for (const [db, tag] of jobs) {
  const base = tag.split(':')[0];
  const r = await ncbi(db, sampleTerm(base).replace(`[${base}]`, `[${tag}]`));
  if (r.status !== 200 || ncbiFellBackToAllFields(r)) failures.push(`${db} [${tag}] -> ${r.translation.slice(0, 80) || r.raw}`);
}

console.log(`${jobs.length} tags checked, ${failures.length} not recognised`);
for (const f of failures) console.log(`  ${f}`);
process.exit(failures.length ? 1 : 0);
