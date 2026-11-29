/**
 * Europe PMC dialect configuration.
 *
 * Reference: https://europepmc.org/help
 * Syntax Reference: https://europepmc.org/searchsyntax
 * Source of truth: Confluence "Search Term Syntax And Errors" doc.
 *
 * Key characteristics:
 *   - Implicit AND (space = AND)
 *   - Prefix-style field tags: FIELD:value (e.g. TITLE:"gene therapy")
 *   - Date range syntax: FIRST_PDATE:[2020 TO 2024]
 *   - Article section searching (full-text only)
 *   - Right truncation supported, no minimum stem length (BODY:st* works)
 *   - Lucene operator semantics: unparenthesised AND/OR is neither
 *     left-to-right nor AND-before-OR
 *   - Proximity via "t1 t2"~N (not PubMed's [field:~N])
 *   - No search history references
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
import { EPMC_FIELDS } from './data/epmc-fields.js';

export const europePmc = {
  id: 'europe-pmc',
  name: 'Europe PMC',

  // --- Booleans ---
  requiresUppercaseBooleans: true,
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  // Live: stent OR thrombosis AND restenosis = 21,145; (stent OR thrombosis)
  // AND restenosis = 40,225; stent OR (thrombosis AND restenosis) = 237,471.
  operatorPrecedence: 'lucene',

  // --- Truncation ---
  supportsRightTruncation: true,
  minTruncationLength: 0,           // Live: BODY:st* = 12M hits
  supportsLeftTruncation: false,     // Live: BODY:*stent crashed the service (HTTP 503)
  supportsInternalWildcard: false,
  supportsSingleCharWildcard: false, // Live: BODY:wom?n = 137 hits vs 2M for women
  supportsTruncationInPhrases: false, // Live: BODY:"drug elut* stent*" = 0 hits

  // --- Proximity ---
  supportsPubmedProximity: false,
  supportsTildeProximity: true, // Live: "stent thrombosis"~5 = 26,698 hits
  supportsNearOperator: false,
  supportsNextOperator: false,

  // --- Field Tags ---
  fieldTagStyle: ['prefix'],
  allowedBracketTags: [],
  allowedColonTags: [],
  allowedAreaTags: [],
  // Generated from the live /fields endpoint (data/epmc-fields.js), including
  // the full-text section fields BODY, INTRO, METHODS, RESULTS, DISCUSS,
  // CONCL, CASE, FIG, TABLE, REF, SUPPL, ... Names are case-insensitive.
  // An unknown field silently returns 0 results (live: BOGUSFIELD:stent).
  allowedPrefixTags: EPMC_FIELDS,
  unknownTagBehaviour: 'zero-results',
  supportsLuceneRanges: true, // FIRST_PDATE:[2020-01-01 TO 2024-12-31]

  // --- Phrases ---
  requiresStraightQuotes: false,

  // --- History ---
  supportsHistoryReferences: false,

  // --- MeSH ---
  supportsMesh: true, // Europe PMC supports MeSH via its own field syntax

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
    HISTORY_REF_NOT_SUPPORTED: {
      id: 'HISTORY_REF_NOT_SUPPORTED',
      message: 'Search history references are not supported in Europe PMC',
      severity: 'error',
    },
    SINGLE_CHAR_WILDCARD_NOT_SUPPORTED: {
      id: 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED',
      message: 'Europe PMC does not support the ? wildcard — it will not match spelling variants (wom?n does not find women)',
      severity: 'error',
      suggestion: 'OR together the variants, e.g. (woman OR women)',
    },
    LEFT_TRUNCATION_NOT_SUPPORTED: {
      id: 'LEFT_TRUNCATION_NOT_SUPPORTED',
      message: 'Europe PMC does not support left truncation (*term) — such queries can fail with a server error or return meaningless results',
      severity: 'error',
    },
    TRUNCATION_IN_PHRASE: {
      id: 'TRUNCATION_IN_PHRASE',
      message: 'Europe PMC cannot combine truncation (*) with a quoted phrase — the search returns no results',
      severity: 'error',
      suggestion: 'Remove the wildcard from inside the quoted phrase, or remove the quotes',
    },
    PROXIMITY_WITH_WILDCARD: {
      id: 'PROXIMITY_WITH_WILDCARD',
      message: 'Europe PMC proximity searching does not work with wildcards (*) — the search returns almost nothing',
      severity: 'error',
      suggestion: 'Remove the * from the proximity phrase',
    },
    MIXED_BOOLEANS_NO_PARENS: {
      id: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR without parentheses gives unpredictable results in Europe PMC',
      severity: 'warning',
      suggestion: 'Add parentheses to make the grouping explicit',
    },
  },
};

export default europePmc;
