/**
 * Embase.com (Elsevier) dialect configuration.
 *
 * Users run the search on Embase.com themselves and upload a RIS export.
 * Sources are listed in src/core/embase-com-rules.js.
 *
 * Key characteristics:
 *   - 'single quoted phrases' [UW]
 *   - Emtree headings: 'stent'/exp (exploded), 'stent'/de (not exploded), /mj (major focus) [UW]
 *   - Field codes after a term, phrase or group: :ti :ab :kw :ti,ab,kw :de [UW]
 *   - NEAR/n (any order), NEXT/n (in order) [ELS]
 *   - * one or more, ? exactly one, $ zero or one; 3 characters before *; no leading wildcard [ELS]
 *   - AND/OR/NOT with no precedence: read left to right after parentheses [ELS]
 *   - #N history references [UW]
 *   - [english]/lim style limits [EHJ]
 */

import { checkEmbaseCom } from '../core/embase-com-rules.js';

/** @type {import('../types/index.d.ts').DialectConfig} */
export const embaseCom = {
  id: 'embase-com',
  name: 'Embase.com',
  platform: 'embase.com',
  tokenizerMode: 'embase-com',
  check: checkEmbaseCom,

  // --- Booleans ---
  requiresUppercaseBooleans: false, // UNVERIFIED: Embase.com treats lowercase and/or/not as operators
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'left-to-right', // [ELS] no operator takes precedence

  // --- Truncation ---
  supportsRightTruncation: true,
  minTruncationLength: 3,            // [ELS] at least three characters before *
  supportsLeftTruncation: false,     // [ELS] no wildcard at the start of a term
  supportsInternalWildcard: true,    // [ELS] sul*ur
  supportsSingleCharWildcard: true,  // [ELS] sulf?nyl; $ = zero or one
  supportsTruncationInPhrases: true, // [ELS][UW] 'metabol* disorder*'

  // --- Proximity ---
  supportsPubmedProximity: false,
  supportsNearOperator: true,  // [ELS]
  supportsNextOperator: true,  // [ELS]

  // --- Field tags ---
  fieldTagStyle: ['colon'],
  allowedBracketTags: [],
  allowedColonTags: [
    'ti', 'ab', 'kw', 'de', // [UW]
    'au',  // UNVERIFIED: author
    'lnk', // UNVERIFIED: link (subheading)
    'tn',  // UNVERIFIED: drug trade name
    'dn',  // UNVERIFIED: device trade name
    'it',  // UNVERIFIED: index term
    'af',  // UNVERIFIED: author affiliation
    'so',  // UNVERIFIED: source title
    'py',  // UNVERIFIED: publication year
  ],
  allowedEmtreeSuffixes: ['exp', 'de', 'mj'], // [UW]
  allowedAreaTags: [],
  allowedPrefixTags: [],

  // --- Phrases ---
  requiresStraightQuotes: false,

  // --- History ---
  supportsHistoryReferences: true, // [UW] "#2 AND #6"

  // --- Subject headings ---
  supportsMesh: false, // Emtree, not MeSH; [mesh] is flagged as a bracket tag anyway

  // --- Limits ---
  maxQueryLength: 0,

  rules: {},
};

export default embaseCom;
