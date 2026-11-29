/**
 * PubMed Central (PMC) dialect configuration.
 *
 * Reference: https://pmc.ncbi.nlm.nih.gov/about/userguide/
 * Source of truth: Confluence "Search Term Syntax And Errors" doc.
 *
 * PMC shares most of PubMed's syntax with key differences:
 *   - Full-text searching (not just title/abstract/MeSH)
 *   - Minimum 4 characters before * wildcard
 *   - Additional fields: Collection, Funder, License, Article Property
 *
 * @type {import('../types/index.d.ts').DialectConfig}
 */
import { PMC_TAGS, PMC_NOEXP_TAGS, PMC_TAG_HINTS } from './data/ncbi-tags.js';

export const pmc = {
  id: 'pmc',
  name: 'PubMed Central',

  // --- Booleans ---
  requiresUppercaseBooleans: true,
  supportsNotKeyword: true,
  supportsMinusPrefix: false,
  operatorPrecedence: 'left-to-right',

  // --- Truncation ---
  supportsRightTruncation: true,
  minTruncationLength: 4, // PMC requires at least 4 chars before *
  supportsLeftTruncation: false,
  supportsInternalWildcard: false,
  supportsSingleCharWildcard: false,
  // Documented as supported ("clinical laboratory test*"), but live
  // "drug elut* stent*"[body] returned 0 hits, so TRUNCATION_IN_PHRASE is
  // downgraded to a warning in `rules` below rather than switched off.
  supportsTruncationInPhrases: false,

  // --- Proximity ---
  supportsPubmedProximity: true,
  // Fields that accept "t1 t2"[field:~N] (PMC user guide). Live:
  // "stent thrombosis"[body:~3] = 17,730 hits; [ab:~3] fell back to All Fields.
  // Long forms [Title:~3] and [Title/Abstract:~3] verified live.
  // 'cois', not the guide's 'coi': live 29 Nov 2026 [cois:~3] -> [Conflict of Interest Statements:~3], [coi:~3] -> All Fields.
  proximityFields: [
    'ack', 'ad', 'all', 'body', 'cois', 'cn', 'das', 'capt', 'gr', 'meth',
    'refr', 'sect', 'ti', 'tiab', 'title', 'title/abstract',
  ],
  supportsTildeProximity: false, // "t1 t2"~5 is read as "t1 t2" AND 5[UID]
  supportsNearOperator: false,
  supportsNextOperator: false,

  // --- Field Tags ---
  fieldTagStyle: ['bracket'],
  // Verified live against E-utilities (see data/ncbi-tags.js). PMC ignores
  // unknown tags and searches All Fields, so anything else is an error.
  // PMC's tags differ from PubMed's: no [pt], [ot] or [ab]; adds the
  // full-text section fields [body], [meth], [capt], [refr], [sect], ...
  allowedBracketTags: PMC_TAGS,
  noexpTags: PMC_NOEXP_TAGS,
  tagHints: PMC_TAG_HINTS,
  unknownTagBehaviour: 'all-fields',
  // Same tag, different scope from PubMed (live: stent[tw] in PMC is
  // translated as "stent"[Body - All Words]).
  tagScopeNotes: {
    tw: 'In PMC, [tw] searches Body - All Words (the full article text), not the title/abstract text words it means in PubMed. Use [body] to say so, or [tiab] for title and abstract',
    'text word': 'In PMC, [text word] searches Body - All Words (the full article text), not the title/abstract text words it means in PubMed. Use [body] to say so, or [tiab] for title and abstract',
  },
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
      message: 'PMC requires at least 4 characters before the * wildcard',
      severity: 'error',
    },
    TRUNCATION_IN_PHRASE: {
      id: 'TRUNCATION_IN_PHRASE',
      message: 'PMC documents truncation inside quoted phrases, but in practice it may return no results',
      severity: 'warning',
      suggestion: 'Check the hit count, or search the phrase without * and OR the word variants',
    },
    MIXED_BOOLEANS_NO_PARENS: {
      id: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR operators without parentheses — PMC processes strictly left to right',
      severity: 'warning',
      suggestion: 'Add parentheses to make the grouping explicit',
    },
  },
};

export default pmc;
