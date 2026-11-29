/**
 * Shared config for the two Ovid dialects (medline-ovid, embase-ovid).
 *
 * Ovid is one platform with one grammar; MEDLINE and Embase differ only in
 * their field codes and thesaurus (MeSH vs Emtree, same `exp Heading/` syntax).
 * Source keys are listed in src/core/ovid-rules.js.
 */

import { checkOvid } from '../core/ovid-rules.js';

/**
 * Field codes valid on both Ovid MEDLINE and Embase on Ovid.
 * Each has a source, or is marked UNVERIFIED.
 */
export const OVID_COMMON_FIELDS = [
  'ti', // title [MB]
  'ab', // abstract [MB]
  'tw', // text word: title + abstract [ABDN]
  'mp', // multi-purpose, the default keyword search [MB][RU]
  'kf', // keyword heading word / author keywords; MEDLINE [MB], Embase since 15-09-2021 [RU][MB]
  'hw', // subject heading word [MB]
  'au', // author [MB]
  'so', // source [MB]
  'sh', // subject heading [CD013508: "clinical trials as topic.sh.", "humans.sh."]
  'pt', // publication type [CD013508: "randomized controlled trial.pt."]
  'lg', // language [EHJ: "(english).lg"]
  'fs', // floating subheading [EHJ: "mo.fs"]
  'af', // UNVERIFIED: all fields
  'jn', // UNVERIFIED: journal name (search-result snippet only, page not fetched)
  'ot', // UNVERIFIED: original title
  'rn', // UNVERIFIED: registry number / CAS number
  'yr', // UNVERIFIED: year of publication as a field suffix (seen as a limit: yr="2009-2022")
  'ui', // UNVERIFIED: unique identifier
];

/** Base config every Ovid dialect shares. */
export const ovidBase = {
  tokenizerMode: 'ovid',
  check: checkOvid,

  // --- Booleans ---
  requiresUppercaseBooleans: false, // and/or/not are case-insensitive [CD013508 uses lowercase throughout]
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'undocumented', // UNVERIFIED: Ovid's precedence without parentheses

  // --- Truncation ---
  supportsRightTruncation: true,    // * and $ [ABDN][SDU]; $N limited [CD013508: "random$.tw."]
  minTruncationLength: 0,           // UNVERIFIED (Ovid Tools snippet): one character before truncation is enough
  supportsLeftTruncation: false,    // [RU] "* ... can only be used at the end of a word"
  supportsInternalWildcard: true,   // # exactly one, ? zero or one [SYD][RU]
  supportsSingleCharWildcard: true,
  supportsTruncationInPhrases: true, // [CD013508: "acute coronary syndrom*.tw."]

  // --- Proximity ---
  supportsPubmedProximity: false,
  supportsNearOperator: false, // adjN instead
  supportsNextOperator: false,

  // --- Field tags (generic styles do not apply; Ovid uses dot suffixes) ---
  fieldTagStyle: ['none'],
  allowedBracketTags: [],
  allowedColonTags: [],
  allowedAreaTags: [],
  allowedPrefixTags: [],

  // --- Phrases ---
  requiresStraightQuotes: false,

  // --- History ---
  supportsHistoryReferences: false, // #N is not Ovid; Ovid uses bare line numbers

  // --- Subject headings ---
  supportsMesh: true,

  // --- Limits ---
  maxQueryLength: 0,

  rules: {},
};
