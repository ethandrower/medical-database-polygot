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
 *   - Right truncation supported
 *   - Left-to-right operator processing
 *   - No proximity searching
 *   - No search history references
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
export const europePmc = {
  id: 'europe-pmc',
  name: 'Europe PMC',

  // --- Booleans ---
  requiresUppercaseBooleans: true,
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'left-to-right',

  // --- Truncation ---
  supportsRightTruncation: true,
  minTruncationLength: 0,
  supportsLeftTruncation: false,
  supportsInternalWildcard: false,
  supportsSingleCharWildcard: false,
  supportsTruncationInPhrases: false,

  // --- Proximity ---
  supportsPubmedProximity: false,
  supportsNearOperator: false,
  supportsNextOperator: false,

  // --- Field Tags ---
  fieldTagStyle: ['prefix'],
  allowedBracketTags: [],
  allowedColonTags: [],
  allowedAreaTags: [],
  allowedPrefixTags: [
    'TITLE', 'ABSTRACT', 'AUTH', 'AUTH_FIRST', 'AUTHORID',
    'JOURNAL', 'ISSN', 'DOI', 'EXT_ID', 'PMCID', 'SRC',
    'PUB_YEAR', 'FIRST_PDATE', 'PUB_TYPE', 'GRANT_ID',
    'GRANT_AGENCY', 'KW', 'LANG',
  ],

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
    MIXED_BOOLEANS_NO_PARENS: {
      id: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR without parentheses — Europe PMC processes strictly left to right',
      severity: 'warning',
      suggestion: 'Add parentheses to make the grouping explicit',
    },
  },
};

export default europePmc;
