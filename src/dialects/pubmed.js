/**
 * PubMed dialect configuration.
 *
 * Reference: https://pubmed.ncbi.nlm.nih.gov/help/
 * Source of truth: Confluence "Search Term Syntax And Errors" doc.
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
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
  minTruncationLength: 0, // No documented minimum for PubMed itself
  supportsLeftTruncation: false,
  supportsInternalWildcard: false,
  supportsSingleCharWildcard: false,
  supportsTruncationInPhrases: false,

  // --- Proximity ---
  supportsPubmedProximity: true,
  supportsNearOperator: false,
  supportsNextOperator: false,

  // --- Field Tags ---
  fieldTagStyle: ['bracket'],
  allowedBracketTags: [
    'ti', 'tiab', 'ot', 'tw', 'au', '1au', 'lastau', 'fau', 'cn',
    'mesh', 'majr', 'sh', 'nm', 'pt', 'ta', 'dp', 'edat', 'la',
    'sb', 'all', 'lid', 'pmid', 'ad', 'gr', 'ir', 'ip', 'vi',
    'pg', 'pl', 'filter',
  ],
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
    TRUNCATION_IN_PHRASE: {
      id: 'TRUNCATION_IN_PHRASE',
      message: 'Cannot combine truncation (*) with phrase searching (quotes)',
      severity: 'error',
      suggestion: 'Remove the wildcard from inside the quoted phrase, or remove the quotes',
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
