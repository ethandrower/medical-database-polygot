/**
 * Cochrane Library dialect configuration.
 *
 * Reference: https://www.cochranelibrary.com/search-tab-help
 * Syntax PDF: https://www.cochranelibrary.com/documents/20182/439199364/Cochrane+Library+search+Syntax.pdf
 * Source of truth: Confluence "Search Term Syntax And Errors" doc.
 *
 * Cochrane has the most flexible wildcard support and unique proximity operators.
 * Key differences from PubMed:
 *   - Operator precedence: NOT > AND > OR (not left-to-right)
 *   - Left truncation, internal wildcards, single-char wildcards all supported
 *   - NEAR/NEAR/N and NEXT proximity operators (not PubMed style)
 *   - Colon-style field codes: :ti, :ab, :kw, :ti,ab, :ti,ab,kw
 *   - MeSH in square brackets: [mh Stents], [mh ^"Drug-Eluting Stents"], [mh Stents/AE]
 *     (PubMed's "Stents"[mh] is not recognised)
 *   - Must use straight quotes (curly/smart quotes break queries)
 *   - Cannot use wildcards inside quoted phrases (use NEXT instead)
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
export const cochrane = {
  id: 'cochrane',
  name: 'Cochrane Library',

  // --- Booleans ---
  requiresUppercaseBooleans: true,
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'standard', // NOT > AND > OR

  // --- Truncation ---
  supportsRightTruncation: true,
  minTruncationLength: 3, // Cochrane requires at least 3 chars before *
  supportsLeftTruncation: true,       // *glycemia — unique to Cochrane
  supportsInternalWildcard: true,     // leuk*mia — unique to Cochrane
  supportsSingleCharWildcard: true,   // wom?n — unique to Cochrane
  // Cochrane syntax guide: two or more * in one word are not allowed
  // (leuk*mia*); ? may be combined with one *.
  maxWildcardsPerWord: 1,
  supportsTruncationInPhrases: false, // Must use NEXT instead

  // --- Proximity ---
  supportsPubmedProximity: false,
  supportsNearOperator: true,  // NEAR, NEAR/N
  supportsNextOperator: true,  // NEXT (ordered, wildcard-compatible)

  // --- Field Tags ---
  fieldTagStyle: ['colon'],
  allowedBracketTags: [],
  // Field labels, combinable with commas in any order (:ti,ab,kw).
  // :ti, :ab, :kw and comma combinations are confirmed by Cochrane's Search
  // Manager help. UNVERIFIED: :au, :so, :pt, :doi, :an, :crg; Cochrane's field
  // guide PDF blocks automated fetches. Unknown labels are a warning, not an
  // error, until the full list is confirmed.
  allowedColonTags: ['ti', 'ab', 'kw', 'au', 'so', 'pt', 'doi', 'an', 'crg'],
  unknownTagBehaviour: 'unverified',
  allowedAreaTags: [],
  allowedPrefixTags: [],

  // --- Phrases ---
  requiresStraightQuotes: true, // Curly/smart quotes will break the query

  // --- History ---
  supportsHistoryReferences: true, // In Search Manager

  // --- MeSH ---
  supportsMesh: true, // Cochrane maps to MeSH via its own system
  // Search Manager MeSH syntax: [mh Stents], [mh ^"Drug-Eluting Stents"], [mh Stents/AE]
  // https://www.cochranelibrary.com/search-manager-help
  supportsCochraneMeshSyntax: true,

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
    SMART_QUOTES_NOT_SUPPORTED: {
      id: 'SMART_QUOTES_NOT_SUPPORTED',
      message: 'Curly/smart quotes are not supported — use straight quotes (") instead',
      severity: 'error',
      suggestion: 'Replace \u201C and \u201D with "',
    },
    MIN_TRUNCATION_LENGTH: {
      id: 'MIN_TRUNCATION_LENGTH',
      message: 'Cochrane requires at least 3 characters before the * wildcard',
      severity: 'error',
    },
    MULTIPLE_WILDCARDS_IN_WORD: {
      id: 'MULTIPLE_WILDCARDS_IN_WORD',
      message: 'Cochrane allows only one * per word (e.g. leuk*mia* is not allowed); ? may be combined with one *',
      severity: 'error',
      suggestion: 'Keep one * per word, or OR together the variants',
    },
    TRUNCATION_IN_PHRASE: {
      id: 'TRUNCATION_IN_PHRASE',
      message: 'Cannot use wildcards inside quoted phrases — use the NEXT operator instead',
      severity: 'error',
      suggestion: 'Replace "term*" with term* NEXT or use NEXT to combine wildcarded terms',
    },
    MIXED_BOOLEANS_NO_PARENS: {
      id: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR without parentheses — Cochrane processes NOT first, then AND, then OR',
      severity: 'warning',
      suggestion: 'Add parentheses to make the grouping explicit',
    },
  },
};

export default cochrane;
