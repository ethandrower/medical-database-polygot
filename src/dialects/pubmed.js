/**
 * PubMed dialect configuration.
 *
 * Reference: https://pubmed.ncbi.nlm.nih.gov/help/
 * Source of truth: Confluence "Search Term Syntax And Errors" doc.
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
import { PUBMED_TAGS, PUBMED_NOEXP_TAGS, PUBMED_TAG_HINTS } from './data/ncbi-tags.js';

export const pubmed = {
  id: 'pubmed',
  name: 'PubMed',

  // --- Booleans ---
  requiresUppercaseBooleans: true,
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'left-to-right',

  // --- Truncation ---
  supportsRightTruncation: true,
  // "Terms must begin with at least 4 characters before the first wildcard".
  // Live: ste*[tiab] is translated as "ste"[Title/Abstract] (* dropped).
  minTruncationLength: 4,
  supportsLeftTruncation: false,
  supportsInternalWildcard: false,
  supportsSingleCharWildcard: false,
  // "Phrases can include more than one wildcard: "colo* cancer*"".
  // Live: "drug elut* stent*"[tiab] = 15,342 hits.
  supportsTruncationInPhrases: true,

  // --- Proximity ---
  supportsPubmedProximity: true,
  // "t1 t2"[field:~N] works only in these fields. Live: [ab:~3] silently
  // became an All Fields search; [Title/Abstract:~3] and [Title:~3] work.
  proximityFields: ['ti', 'tiab', 'ad', 'title', 'title/abstract', 'affiliation'],
  supportsTildeProximity: false, // "t1 t2"~5 is read as "t1 t2" AND 5[UID]
  supportsNearOperator: false,
  supportsNextOperator: false,

  // --- Field Tags ---
  fieldTagStyle: ['bracket'],
  // Verified live against E-utilities (see data/ncbi-tags.js). PubMed ignores
  // unknown tags and searches All Fields, so anything else is an error.
  allowedBracketTags: PUBMED_TAGS,
  noexpTags: PUBMED_NOEXP_TAGS,
  tagHints: PUBMED_TAG_HINTS,
  unknownTagBehaviour: 'all-fields',
  allowedColonTags: [],
  allowedAreaTags: [],
  allowedPrefixTags: [],

  // --- Phrases ---
  requiresStraightQuotes: false,

  // --- History ---
  supportsHistoryReferences: true,

  // --- MeSH ---
  supportsMesh: true,

  // --- Limits ---
  maxQueryLength: 0,

  // --- Rules ---
  rules: {
    LOWERCASE_BOOLEAN: {
      id: 'LOWERCASE_BOOLEAN',
      message: 'Boolean operator must be UPPERCASE',
      severity: 'warning',
      suggestion: 'Use AND, OR, NOT in uppercase',
    },
    MIN_TRUNCATION_LENGTH: {
      id: 'MIN_TRUNCATION_LENGTH',
      message: 'PubMed needs at least 4 characters before the first * — with fewer, PubMed silently ignores the wildcard and searches the stem as a plain word',
      severity: 'error',
      suggestion: 'Lengthen the stem to 4 or more characters, or OR together the full words',
    },
    MIXED_BOOLEANS_NO_PARENS: {
      id: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR operators without parentheses — PubMed processes strictly left to right',
      severity: 'warning',
      suggestion: 'Add parentheses to make the grouping explicit',
    },
  },
};

export default pubmed;
