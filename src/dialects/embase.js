/**
 * `embase` — auto-detect alias for the two Embase platforms.
 *
 * CiteMed never runs Embase itself: users run the search on Ovid or on
 * Embase.com and upload a RIS export, so the validator checks the string they
 * will paste. `validate(query, ['embase'])` looks at the query and validates it
 * as `embase-ovid` when it carries Ovid markers, otherwise as `embase-com`.
 * The choice is reported in `result.detectedPlatforms.embase`, and every
 * violation names the concrete dialect id.
 *
 * Ovid markers (any one decides Ovid):
 *   - dot field suffixes: stent.ti,ab.  stent.tw
 *   - a trailing-slash subject heading: Stents/  exp Stents/  Stents/ae,co
 *   - adj / adjN
 *   - line-number set references: 1 or 2, or/1-5, limit 5 to ..., remove duplicates from 6
 *   - $N limited truncation: stent$2
 * Bare `$` is a weak marker: Embase.com also has a `$` wildcard (zero or one
 * character, per Elsevier), so `$` alone means Ovid only when the query has no
 * Embase.com marker ('term'/exp, :ti,ab, NEAR/n, NEXT/n, #N, [..]/lim).
 *
 * @module embase
 */

const OVID_MARKERS = [
  /[\w)*$"'’]\.[a-z]{2,3}(?:,[a-z]{2,3})*\.?(?=$|[\s)\/])/im, // .ti,ab.
  /[A-Za-z’"']\/(?![a-z]*\d)(?:(?!(?:de|mj)\b)[a-z]{2}(?:,[a-z]{2})*)?(?=$|[\s)])/im, // Stents/  Stents/ae
  /(?:^|[\s(])adj\d*(?=$|[\s(])/im, // adj3
  /(?:^|\n)\s*(?:\d+[.)]?[ \t]+)?\d+[ \t]+(?:and|or|not)[ \t]+\d+(?=$|\s)/im, // 1 or 2
  /(?:^|[\s(])(?:or|and)\/\d/im, // or/1-5
  /(?:^|\n)\s*(?:\d+[.)]?[ \t]+)?(?:limit[ \t]+\d+[ \t]+to\b|remove[ \t]+duplicates[ \t]+from[ \t]+\d)/im,
  /[A-Za-z]\$\d/, // stent$2
];

const EMBASE_COM_MARKERS = [
  /['’]\/(?:exp|de|mj)\b/i,
  /[\w)'’*?$]:[a-z]{2,3}(?:,[a-z]{2,3})*\b/i,
  /\b(?:NEAR|NEXT)\/\d/i,
  /#\d/,
  /\]\/lim\b/i,
];

/**
 * Decide which Embase platform a query is written for.
 *
 * @param {string} query
 * @returns {'embase-ovid' | 'embase-com'}
 */
export function detectEmbasePlatform(query) {
  if (OVID_MARKERS.some((re) => re.test(query))) return 'embase-ovid';
  if (/[A-Za-z]\$/.test(query) && !EMBASE_COM_MARKERS.some((re) => re.test(query))) return 'embase-ovid';
  return 'embase-com';
}

/**
 * Alias config. `validate()` resolves it to a concrete dialect before
 * validation; it carries no rules of its own. If passed straight to
 * validatePhase2 (without resolving), it checks nothing, as the old
 * placeholder did.
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
export const embase = {
  id: 'embase',
  name: 'Embase (auto-detect Ovid or Embase.com)',
  aliasOf: ['embase-ovid', 'embase-com'],
  resolve: detectEmbasePlatform,
  check: () => [],

  requiresUppercaseBooleans: false,
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'undocumented',
  supportsRightTruncation: true,
  minTruncationLength: 0,
  supportsLeftTruncation: false,
  supportsInternalWildcard: true,
  supportsSingleCharWildcard: true,
  supportsTruncationInPhrases: true,
  supportsPubmedProximity: false,
  supportsNearOperator: true,
  supportsNextOperator: true,
  fieldTagStyle: ['none'],
  allowedBracketTags: [],
  allowedColonTags: [],
  allowedAreaTags: [],
  allowedPrefixTags: [],
  requiresStraightQuotes: false,
  supportsHistoryReferences: true,
  supportsMesh: true,
  maxQueryLength: 0,
  rules: {},
};

export default embase;
