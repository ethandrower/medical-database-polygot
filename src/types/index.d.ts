/**
 * Type definitions for search-syntax-validator
 *
 * These types define the contracts between the tokenizer, parser, validator,
 * and dialect configuration modules.
 */

// ---------------------------------------------------------------------------
// Token Types
// ---------------------------------------------------------------------------

/** All possible token types produced by the tokenizer. */
export type TokenType =
  | 'TERM'
  | 'PHRASE'
  | 'OPERATOR_AND'
  | 'OPERATOR_OR'
  | 'OPERATOR_NOT'
  | 'OPERATOR_NEAR'
  | 'OPERATOR_NEXT'
  | 'PAREN_OPEN'
  | 'PAREN_CLOSE'
  | 'BRACKET_FIELD_TAG'    // PubMed-style [tag]
  | 'COCHRANE_MESH'        // Cochrane MeSH [mh Term], [mh ^"Multi Word"/AE]
  | 'DOT_FIELD_TAG'        // Ovid field suffix .ti. .ti,ab,kf. (ovid and embase-com modes)
  | 'COLON_FIELD_TAG'      // Cochrane :ti, :ab, :kw
  | 'AREA_FIELD_TAG'       // ClinicalTrials.gov AREA[Field]
  | 'PREFIX_FIELD_TAG'     // Europe PMC FIELD: or Google Scholar intitle:
  | 'WILDCARD_RIGHT'       // term*
  | 'WILDCARD_LEFT'        // *term
  | 'WILDCARD_INTERNAL'    // te*rm
  | 'WILDCARD_SINGLE'      // wom?n
  | 'PROXIMITY'            // PubMed "terms"[field:~N], Europe PMC "terms"~N
  | 'HISTORY_REF'          // #1, #2, etc.
  | 'MINUS_PREFIX'         // Google Scholar -term
  | 'RANGE'                // ClinicalTrials.gov RANGE[...] or Europe PMC [a TO b]
  // --- Ovid mode ---
  | 'OPERATOR_ADJ'         // adj, adjN (also recognised in embase-com mode, to flag it)
  | 'SUBJECT_HEADING'      // exp *Drug-Eluting Stents/ae,co  (meta: heading, exploded, focus, subheadings)
  | 'SET_REF'              // bare line number: 1 or 2
  | 'COMBINE'              // or/1-5, and/3,4  (meta: operator, ranges)
  | 'LINE_LABEL'           // the line's own printed number: "3 exp Stents/"
  | 'OVID_COMMAND'         // limit, remove duplicates from
  | 'OVID_LIMIT_SPEC'      // "to english language" after limit N
  | 'OVID_ANNOTATION'      // [mp=title, abstract, ...] copied from Ovid's history
  | 'FREQUENCY'            // /freq=3
  // --- Embase.com mode ---
  | 'EMTREE_SUFFIX'        // /exp /de /mj after a term or 'phrase' (empty suffix = Ovid trailing /)
  | 'LIMIT_TAG'            // [english]/lim
  | 'UNKNOWN';

/** Tokenizer grammar. Chosen per dialect via DialectConfig.tokenizerMode. */
export type TokenizerMode = 'default' | 'ovid' | 'embase-com';

/** A single token produced by the tokenizer. */
export interface Token {
  type: TokenType;
  value: string;
  /** Start position (character index) in the original query string. */
  start: number;
  /** End position (exclusive) in the original query string. */
  end: number;
  /** Ovid mode only: the set (non-empty line, 1-based) this token belongs to. */
  line?: number;
  /** Mode-specific detail, e.g. parsed fields of a suffix or the ranges of or/1-5. */
  meta?: Record<string, unknown>;
  /** Parsed details, present on PROXIMITY tokens only. */
  proximity?: ProximityInfo;
}

/** Details of a proximity token. */
export interface ProximityInfo {
  /** 'field' = PubMed/PMC "t1 t2"[field:~N]; 'tilde' = Europe PMC "t1 t2"~N. */
  style: 'field' | 'tilde';
  /** The quoted phrase, quotes included. */
  phrase: string;
  /** Field names as written (field style only). */
  fields: string[];
  /** The N in ~N. */
  distance: number;
}

// ---------------------------------------------------------------------------
// AST Node Types
// ---------------------------------------------------------------------------

export type ASTNodeType =
  | 'BinaryExpression'
  | 'UnaryExpression'
  | 'Group'
  | 'SearchTerm'
  | 'Phrase'
  | 'FieldedTerm'
  | 'ProximitySearch'
  | 'HistoryRef'
  | 'Empty';

export interface ASTNode {
  type: ASTNodeType;
  /** The operator for binary/unary expressions (AND, OR, NOT). */
  operator?: string;
  /** Left child for binary expressions. */
  left?: ASTNode;
  /** Right child for binary expressions. */
  right?: ASTNode;
  /** Operand for unary expressions (e.g. NOT term). */
  operand?: ASTNode;
  /** The expression inside a group (parenthesized sub-expression). */
  expression?: ASTNode;
  /** Raw value for leaf nodes (terms, phrases, field tags). */
  value?: string;
  /** Field tag applied to this term, if any. */
  fieldTag?: Token;
  /** The term/phrase that owns this field tag. */
  term?: ASTNode;
  /** Proximity distance, if this is a proximity search. */
  distance?: number;
  /** Source tokens that produced this node — used for position info. */
  tokens: Token[];
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Severity level for validation issues. */
export type Severity = 'error' | 'warning' | 'info';

/** A single validation violation. */
export interface Violation {
  /** Rule identifier, e.g. 'TRUNCATION_NOT_SUPPORTED'. */
  rule: string;
  /** Human-readable message shown to the user. */
  message: string;
  severity: Severity;
  /** Which databases this violation applies to. Empty array = all (structural). */
  databases: string[];
  /** Start position in the query string. */
  start: number;
  /** End position in the query string. */
  end: number;
  /** Optional suggestion for fixing the issue. */
  suggestion?: string;
}

/** Phase 1 = structural, Phase 2 = database-specific. */
export type ValidationPhase = 1 | 2;

/** Full result returned by the validate() function. */
export interface ValidationResult {
  /** The original query string. */
  query: string;
  /** The databases that were checked. */
  databases: string[];
  /** All violations found. */
  violations: Violation[];
  /** Whether Phase 1 (structural) passed without errors. */
  structurallyComplete: boolean;
  /**
   * The token stream (useful for UI highlighting). When dialects with
   * different grammars are validated together, this is the default-grammar
   * stream if one was produced, otherwise the first mode's.
   */
  tokens: Token[];
  /**
   * Present only when at least one selected dialect has its own grammar
   * (Ovid, Embase.com): one token stream per tokenizer mode used.
   */
  tokensByMode?: Partial<Record<TokenizerMode, Token[]>>;
  /**
   * Present only when an auto-detect alias was requested: alias id -> the
   * concrete dialect the query was validated as, e.g.
   * `{ embase: 'embase-ovid' }`. Violations always name the concrete id.
   */
  detectedPlatforms?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Dialect Configuration
// ---------------------------------------------------------------------------

/** A single validation rule defined in a dialect config. */
export interface DialectRule {
  /** Unique rule identifier. */
  id: string;
  /** Human-readable error/warning message. Uses {token} placeholder for the offending text. */
  message: string;
  severity: Severity;
  /** Optional suggestion text shown to the user. */
  suggestion?: string;
}

/**
 * Configuration object for a single database dialect.
 * This is the "Strategy" — each database provides one of these.
 */
export interface DialectConfig {
  /**
   * Database identifier: 'pubmed' | 'pmc' | 'cochrane' | 'clinicaltrials' | 'google-scholar' |
   * 'europe-pmc' | 'medline-ovid' | 'embase-ovid' | 'embase-com' | 'embase' (auto-detect alias)
   */
  id: string;
  /** Human-readable name for display. */
  name: string;

  // --- Boolean Operator Support ---
  /** Whether boolean operators must be UPPERCASE. */
  requiresUppercaseBooleans: boolean;
  /** Whether NOT keyword is supported (false for Google Scholar). */
  supportsNotKeyword: boolean;
  /** Whether the minus prefix (-term) is supported for exclusion. */
  supportsMinusPrefix: boolean;
  /**
   * Operator precedence model.
   * 'left-to-right' = PubMed/PMC/Europe PMC style
   * 'standard' = NOT > AND > OR (Cochrane, CT.gov)
   * 'undocumented' = Google Scholar
   * 'lucene' = Europe PMC (unparenthesised AND/OR is unpredictable)
   */
  operatorPrecedence: 'left-to-right' | 'standard' | 'undocumented' | 'lucene';

  // --- Truncation & Wildcards ---
  /** Whether right truncation (term*) is supported. */
  supportsRightTruncation: boolean;
  /** Whether * is accepted but undocumented/unreliable (warning, not error). */
  rightTruncationUndocumented?: boolean;
  /** Maximum number of * in one word (0/undefined = no limit). */
  maxWildcardsPerWord?: number;
  /** Minimum characters before * for right truncation. 0 = no minimum. */
  minTruncationLength: number;
  /** Whether left truncation (*term) is supported. */
  supportsLeftTruncation: boolean;
  /** Whether internal wildcards (te*rm) are supported. */
  supportsInternalWildcard: boolean;
  /** Whether single-char wildcard (wom?n) is supported. */
  supportsSingleCharWildcard: boolean;
  /** Whether truncation can be combined with phrase searching (quotes). */
  supportsTruncationInPhrases: boolean;

  // --- Proximity Searching ---
  /** Whether PubMed-style proximity is supported: "t1 t2"[field:~N]. */
  supportsPubmedProximity: boolean;
  /**
   * Fields that accept "t1 t2"[field:~N], lowercase (short and long forms).
   * Undefined = no field restriction is checked.
   */
  proximityFields?: string[];
  /** Whether Europe PMC-style proximity is supported: "t1 t2"~N. */
  supportsTildeProximity?: boolean;
  /** Whether Cochrane NEAR/NEAR/N operators are supported. */
  supportsNearOperator: boolean;
  /** Whether Cochrane NEXT operator is supported. */
  supportsNextOperator: boolean;

  // --- Field Tag Syntax ---
  /**
   * Which field tag style(s) this database uses.
   * 'bracket' = PubMed [field]
   * 'colon' = Cochrane :field
   * 'area' = ClinicalTrials.gov AREA[Field]
   * 'prefix' = Europe PMC FIELD: or Google Scholar intitle:
   * 'none' = no field tags supported
   */
  fieldTagStyle: ('bracket' | 'colon' | 'area' | 'prefix' | 'none')[];
  /**
   * Allowed bracket-style field tags for this database, enforced by the
   * UNKNOWN_FIELD_TAG rule. Lowercase, single-spaced; long forms such as
   * 'title/abstract' included. Compared case- and whitespace-insensitively.
   */
  allowedBracketTags: string[];
  /** Bracket tags that accept the :noexp modifier (UNKNOWN_TAG_MODIFIER otherwise). */
  noexpTags?: string[];
  /** Replacement hints for commonly mistyped tags, keyed by the unknown tag. */
  tagHints?: Record<string, string>;
  /**
   * What the real database does with an unknown field tag. Drives the
   * UNKNOWN_FIELD_TAG message and severity ('unverified' = warning).
   */
  unknownTagBehaviour?: 'all-fields' | 'rejected' | 'unverified' | 'zero-results';
  /** Warnings for tags that exist but search a different scope than elsewhere (TAG_SCOPE_DIFFERS). */
  tagScopeNotes?: Record<string, string>;
  /** Whether Lucene [from TO to] ranges are valid (Europe PMC). */
  supportsLuceneRanges?: boolean;
  /** Allowed colon-style field codes for this database. Lowercase; combinable with commas. */
  allowedColonTags: string[];
  /** Allowed AREA[] field names for ClinicalTrials.gov. Case-sensitive, as the API is. */
  allowedAreaTags: string[];
  /** Allowed prefix-style tags (FIELD: or operator:) for this database. */
  allowedPrefixTags: string[];

  // --- Phrase Searching ---
  /** Whether curly/smart quotes cause issues (Cochrane). */
  requiresStraightQuotes: boolean;

  // --- Search History ---
  /** Whether #N history references are supported. */
  supportsHistoryReferences: boolean;

  // --- MeSH ---
  /** Whether MeSH field tags ([mesh], [majr]) are supported. */
  supportsMesh: boolean;
  /**
   * Whether Cochrane Search Manager MeSH syntax ([mh Term], [mh ^"Term"/AE])
   * is recognised. Only Cochrane. Omitted = false.
   */
  supportsCochraneMeshSyntax?: boolean;

  // --- Query Limits ---
  /** Maximum query length in characters. 0 = no limit. */
  maxQueryLength: number;

  // --- Miscellaneous ---
  /** Database-specific rules keyed by rule ID. */
  rules: Record<string, DialectRule>;

  // --- Own grammar (Ovid, Embase.com) ---
  /** Tokenizer grammar for this dialect. Omitted = 'default'. */
  tokenizerMode?: TokenizerMode;
  /** Search platform, for display: 'ovid' | 'embase.com'. */
  platform?: string;
  /**
   * Own Phase 2 rule set. When present, validatePhase2 calls it instead of the
   * shared rules (it may call checkSharedRules itself).
   */
  check?: (tokens: Token[], query: string, dialect: DialectConfig) => Violation[];
  /** Ovid only: field suffix codes valid in this database (lower-case, no dots). */
  allowedOvidFields?: string[];
  /** Ovid only: codes that exist in the other Ovid database -> where they belong. */
  ovidFieldsElsewhere?: Record<string, string>;
  /** Embase.com only: valid /xx suffixes after a term ('exp', 'de', 'mj'). */
  allowedEmtreeSuffixes?: string[];

  // --- Aliases ---
  /** Set on an auto-detect alias: the concrete dialect ids it can resolve to. */
  aliasOf?: string[];
  /** Set on an auto-detect alias: picks the concrete dialect id for a query. */
  resolve?: (query: string) => string;
}

/** A full-text or article-section search field (see getFullTextFields). */
export interface FullTextField {
  syntax: string;
  label: string;
  description: string;
  kind: 'body' | 'section' | 'filter';
  verified: boolean;
}

export declare const FULL_TEXT_FIELDS: Record<string, FullTextField[]>;
export declare const NO_FULL_TEXT: Record<string, string>;
export declare function getFullTextFields(dialectId: string): { supported: boolean; fields: FullTextField[]; note?: string };

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

export function validate(query: string, databaseIds: string[]): ValidationResult;
export function tokenize(query: string, options?: { mode?: TokenizerMode }): Token[];
export function detectEmbasePlatform(query: string): 'embase-ovid' | 'embase-com';
