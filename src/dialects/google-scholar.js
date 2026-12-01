/**
 * Google Scholar dialect configuration.
 *
 * Reference: https://library.acg.edu/how-to-guides/google-scholar/advanced-searching
 * Source of truth: Confluence "Search Term Syntax And Errors" doc.
 *
 * Google Scholar is the most limited database:
 *   - No NOT keyword (use -term instead)
 *   - No character-level truncation (* = whole words in phrases only)
 *   - No proximity/adjacency searching
 *   - Very limited field searching (only intitle:, author:, source:)
 *   - No MeSH or controlled vocabulary
 *   - No search history references
 *   - No publication type filters
 *   - 256 character limit on search strings
 *   - No abstract-only searching
 *   - AND is implicit (space between terms)
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
export const googleScholar = {
  id: 'google-scholar',
  name: 'Google Scholar',

  // --- Booleans ---
  requiresUppercaseBooleans: true,
  supportsNotKeyword: false,       // Must use -term instead
  supportsMinusPrefix: true,       // -term to exclude
  operatorPrecedence: 'undocumented',

  // --- Truncation ---
  supportsRightTruncation: false,     // * = whole word placeholder, not char truncation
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
  // allintitle: and author: are on Google Scholar's help page. intitle:,
  // intext:, allintext: and source: are Google search operators Scholar
  // accepts (UNVERIFIED against an official Scholar page). Scholar searches
  // full text by default; intext:/allintext: make that explicit.
  allowedPrefixTags: ['intitle', 'allintitle', 'intext', 'allintext', 'author', 'source'],

  // --- Phrases ---
  requiresStraightQuotes: false,

  // --- History ---
  supportsHistoryReferences: false,

  // --- MeSH ---
  supportsMesh: false,

  // --- Limits ---
  maxQueryLength: 256,

  // --- Rules ---
  rules: {
    NOT_KEYWORD_NOT_SUPPORTED: {
      id: 'NOT_KEYWORD_NOT_SUPPORTED',
      message: 'Google Scholar does not support the NOT keyword — use -term syntax instead',
      severity: 'error',
      suggestion: 'Replace NOT term with -term (minus directly before the word)',
    },
    TRUNCATION_NOT_SUPPORTED: {
      id: 'TRUNCATION_NOT_SUPPORTED',
      message: 'Google Scholar does not support character-level truncation — * represents whole words only',
      severity: 'error',
      suggestion: 'List out word variants manually with OR',
    },
    QUERY_TOO_LONG: {
      id: 'QUERY_TOO_LONG',
      message: 'Exceeds Google Scholar 256-character limit',
      severity: 'error',
      suggestion: 'Shorten the query to 256 characters or fewer',
    },
    HISTORY_REF_NOT_SUPPORTED: {
      id: 'HISTORY_REF_NOT_SUPPORTED',
      message: 'Search history references are not supported in Google Scholar',
      severity: 'error',
    },
    MESH_NOT_SUPPORTED: {
      id: 'MESH_NOT_SUPPORTED',
      message: 'MeSH terms are not supported — Google Scholar does not use controlled vocabulary',
      severity: 'error',
    },
    LOWERCASE_BOOLEAN: {
      id: 'LOWERCASE_BOOLEAN',
      message: 'Boolean operator must be UPPERCASE',
      severity: 'warning',
      suggestion: 'Use AND, OR in uppercase. For exclusion, use -term',
    },
    MIXED_BOOLEANS_NO_PARENS: {
      id: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR without parentheses — Google Scholar operator precedence is undocumented',
      severity: 'warning',
      suggestion: 'Add parentheses to make the grouping explicit',
    },
  },
};

export default googleScholar;
