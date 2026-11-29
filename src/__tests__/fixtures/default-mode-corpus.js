/**
 * Corpus for the default-tokenizer regression test.
 *
 * The golden file next to this one (default-mode-golden.json) holds what the
 * code on test/live-api-harness — before Ovid/Embase.com support — returned
 * for every query here: tokenize(query) and validate(query, [db]) for each of
 * the six default-grammar dialects. Regenerate only from that base commit:
 *
 *   git archive <base> src package.json | tar -x -C /tmp/base
 *   node scripts/default-mode-golden.js /tmp/base/src > src/__tests__/fixtures/default-mode-golden.json
 *
 * It deliberately includes Ovid and Embase.com strings: they must keep
 * producing exactly the old result under the default dialects.
 */

import { CD013508_MEDLINE_OVID_LINES, EHJ_MEDLINE_OVID, EHJ_EMBASE_COM } from './published-strategies.js';

// The first 40 lines carry every construct in the strategy; all 81 would
// triple the golden file for no extra coverage.
const CD013508_MEDLINE_OVID = CD013508_MEDLINE_OVID_LINES.slice(0, 40).join('\n');

export const DEFAULT_DIALECTS = ['pubmed', 'pmc', 'cochrane', 'clinicaltrials', 'google-scholar', 'europe-pmc'];

export const CORPUS = [
  // PubMed / PMC
  'cancer[ti] AND "gene therapy"[mesh]',
  '"stent thrombosis"[tiab:~3]',
  'stents[mh] OR stent*[tiab]',
  'cancer and therapy',
  'cancer OR NOT therapy',
  'ca* AND canc*',
  '"heart attack*"[tiab]',
  'cancer[ti] OR therapy AND drug',
  '(cancer OR tumor) AND therapy',
  // Cochrane
  '(stent* NEAR/3 thromb*):ti,ab,kw',
  'stent NEXT thrombosis',
  '*glycemia OR leuk*mia OR wom?n',
  '#1 AND #2',
  '“gene therapy”',
  'MeSH descriptor: [Stents] explode all trees',
  // ClinicalTrials.gov
  'AREA[TitleSearch]stent AND AREA[StartDate]RANGE[01/01/2022, MAX]',
  'AREA[BogusField]stent',
  // Google Scholar / Europe PMC
  'intitle:stent author:"Smith" -review',
  'TITLE:"gene therapy" AND ABSTRACT:cancer',
  'KW:stent OR PUB_YEAR:2020',
  // Structural
  'cancer AND',
  'AND cancer',
  '(cancer OR',
  '()',
  'cancer AND OR therapy',
  '"unclosed phrase',
  // Ovid strings under default dialects
  'exp Stents/ or (stent* adj3 thromb*).ti,ab.',
  '1 or 2',
  'or/1-5',
  'limit 5 to english language',
  'stent.ti,ab. /freq=3',
  'random$.tw.',
  'wom#n and p?ediatric',
  'exp *Drug-Eluting Stents/ae,co',
  'stent.tx.',
  CD013508_MEDLINE_OVID,
  EHJ_MEDLINE_OVID,
  // Embase.com strings under default dialects
  "'stent thrombosis'/exp OR (stent* NEAR/3 thromb*):ti,ab,kw",
  "'stent'/de AND 'drug eluting stent'/mj",
  'stent* NEXT/2 thromb*',
  'group$ OR sul*ur',
  "[english]/lim AND [embase]/lim",
  EHJ_EMBASE_COM,
  // Odd input
  '',
  '   ',
  '‘quoted’',
  'a:b c.d e/f',
];
