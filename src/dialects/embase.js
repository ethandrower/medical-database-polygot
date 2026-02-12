/**
 * Embase (Ovid) dialect configuration.
 *
 * NOTE: Embase is not covered in the current Confluence "Search Term Syntax
 * And Errors" doc. This config is based on standard Ovid/Embase syntax and
 * should be verified against your team's actual Embase usage before production.
 *
 * Reference: Ovid Embase search guide
 *
 * Key characteristics:
 *   - Dot-style field tags: .ti. .ab. .ti,ab. .kw. .tw.
 *   - Uses Ovid search syntax (shared with MEDLINE on Ovid)
 *   - Right truncation with $ or * (platform-dependent)
 *   - Single char wildcard: ? (matches one char)
 *   - # wildcard: matches zero or one char
 *   - Adjacency: ADJn operator
 *   - Frequency: .ti. /freq=N
 *   - Supports search history (#N or set references)
 *
 * TODO: Populate fully from internal Embase documentation when available.
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
export const embase = {
  id: 'embase',
  name: 'Embase (Ovid)',

  // --- Booleans ---
  requiresUppercaseBooleans: false, // Ovid is case-insensitive for operators
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'standard', // OR > AND > NOT in Ovid (or user-defined)

  // --- Truncation ---
  supportsRightTruncation: true,
  minTruncationLength: 0,
  supportsLeftTruncation: false,
  supportsInternalWildcard: true,   // ? and # wildcards within terms
  supportsSingleCharWildcard: true, // ? = exactly one character
  supportsTruncationInPhrases: false,

  // --- Proximity ---
  supportsPubmedProximity: false,
  supportsNearOperator: false,  // Uses ADJn instead
  supportsNextOperator: false,

  // --- Field Tags ---
  // Embase/Ovid uses dot-style: .ti. .ab. .ti,ab.
  // These are distinct from Cochrane colon-style or PubMed bracket-style
  fieldTagStyle: ['none'], // 'none' because the dot-style needs its own tokenizer support (future)
  allowedBracketTags: [],
  allowedColonTags: [],
  allowedAreaTags: [],
  allowedPrefixTags: [],

  // --- Phrases ---
  requiresStraightQuotes: false,

  // --- History ---
  supportsHistoryReferences: true,

  // --- MeSH ---
  supportsMesh: true, // Embase uses Emtree (similar concept)

  // --- Limits ---
  maxQueryLength: 0,

  // --- Rules ---
  rules: {
    // Placeholder — expand when Embase section is added to Confluence doc
  },
};

export default embase;
