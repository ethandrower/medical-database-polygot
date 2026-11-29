/**
 * ClinicalTrials.gov dialect configuration.
 *
 * Reference: https://clinicaltrials.gov/find-studies/constructing-complex-search-queries
 * Search Areas: https://clinicaltrials.gov/data-about-studies/search-areas
 * Source of truth: Confluence "Search Term Syntax And Errors" doc.
 *
 * Key limitations:
 *   - * is accepted but undocumented and unreliable (stent* = stent;
 *     sten* = 106 studies), ? matches nothing
 *   - No proximity searching
 *   - No search history references
 *   - Unique AREA[FieldName] field tag syntax
 *   - RANGE[date, date] for date filtering
 *   - Operator precedence: NOT > AND > OR
 *   - Synonym expansion active by default (disabled by quotes)
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
export const clinicaltrials = {
  id: 'clinicaltrials',
  name: 'ClinicalTrials.gov',

  // --- Booleans ---
  requiresUppercaseBooleans: true,
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'standard', // NOT > AND > OR

  // --- Truncation ---
  // Live: stent* = 6,889 (same as stent), sten* = 106. * is accepted but
  // undocumented, so it is a warning (TRUNCATION_UNDOCUMENTED), not an error.
  supportsRightTruncation: true,
  rightTruncationUndocumented: true,
  minTruncationLength: 0,
  supportsLeftTruncation: false,
  supportsInternalWildcard: false,
  supportsSingleCharWildcard: false, // Live: wom?n = 0 hits
  supportsTruncationInPhrases: false,

  // --- Proximity ---
  supportsPubmedProximity: false,
  supportsNearOperator: false,
  supportsNextOperator: false,

  // --- Field Tags ---
  fieldTagStyle: ['area'],
  allowedBracketTags: [],
  allowedColonTags: [],
  allowedAreaTags: [
    // Composite search areas
    'BasicSearch', 'ConditionSearch', 'InterventionSearch', 'OutcomeSearch',
    'TitleSearch', 'LocationSearch',
    // Field-level areas
    'OverallStatus', 'StudyType', 'Phase', 'DesignAllocation',
    'StartDate', 'CompletionDate', 'LastUpdatePostDate', 'ResultsFirstPostDate',
    'LeadSponsorName', 'CollaboratorSearch',
    'AgeRange', 'Sex', 'HealthyVolunteers', 'NCTId',
  ],
  allowedPrefixTags: [],

  // --- Phrases ---
  requiresStraightQuotes: false,

  // --- History ---
  supportsHistoryReferences: false,

  // --- MeSH ---
  supportsMesh: false, // CT.gov does not support MeSH field tags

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
    TRUNCATION_UNDOCUMENTED: {
      id: 'TRUNCATION_UNDOCUMENTED',
      message: 'ClinicalTrials.gov truncation (*) is undocumented and may not expand as expected — results can match the stem only or nothing',
      severity: 'warning',
      suggestion: 'Use complete terms joined with OR',
    },
    SINGLE_CHAR_WILDCARD_NOT_SUPPORTED: {
      id: 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED',
      message: 'ClinicalTrials.gov does not support the ? wildcard — the search returns no results',
      severity: 'error',
      suggestion: 'OR together the variants, e.g. (woman OR women)',
    },
    HISTORY_REF_NOT_SUPPORTED: {
      id: 'HISTORY_REF_NOT_SUPPORTED',
      message: 'Search history references are not supported',
      severity: 'error',
    },
    MIXED_BOOLEANS_NO_PARENS: {
      id: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR without parentheses — ClinicalTrials.gov processes NOT first, then AND, then OR',
      severity: 'warning',
      suggestion: 'Add parentheses to make the grouping explicit',
    },
  },
};

export default clinicaltrials;
