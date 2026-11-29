/**
 * Live conformance cases.
 *
 * Each case pins one fact about how a real database behaves to what the
 * validator must say about the same query:
 *
 *   {
 *     id:     unique, stable name
 *     db:     dialect id passed to validate()
 *     query:  the search string
 *     expect: what the validator must report:
 *               { clean: true }                 no violations at all
 *               { rule: 'X' }                   a violation with rule X
 *               { rule: 'X', severity: 'warning' }
 *               { notRule: 'X' }                no violation with rule X
 *     probe:  async (api) => ({ ok: boolean, evidence: string })
 *             asserts the real-world fact. Optional: Cochrane, Ovid,
 *             Embase.com and Google Scholar have no public API, so their
 *             cases cite documentation in `source` instead.
 *     source: URL or doc reference for the fact
 *   }
 *
 * `expect` is checked offline by vitest (src/__tests__/live-cases.test.js).
 * `probe` is checked only by `npm run test:live`. A failing probe means the
 * database changed and the rule needs revisiting; a failing expect means the
 * rule is wrong.
 *
 * Add cases per topic in their own file and spread them in below.
 */

import { baseline } from './baseline.js';
import { fieldTags } from './field-tags.js';
import { fullText } from './full-text.js';
import { cochraneMesh } from './cochrane-mesh.js';
import { truncationProximity } from './truncation-proximity.js';
import { ovidEmbase } from './ovid-embase.js';

export const cases = [
  ...baseline,
  ...fieldTags,
  ...fullText,
  ...cochraneMesh,
  ...truncationProximity,
  ...ovidEmbase,
];
