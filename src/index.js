/**
 * search-syntax-validator — Main entry point.
 *
 * Cross-database medical search query syntax validator for PubMed, PMC,
 * Cochrane Library, ClinicalTrials.gov, Google Scholar, Europe PMC, Ovid MEDLINE,
 * Embase on Ovid and Embase.com (`embase` auto-detects which of the two Embase
 * platforms a query is written for).
 *
 * Architecture (from ECD-1314):
 *   Layer 1 — Tokenizer: Single-pass regex scanner → token stream
 *   Layer 2 — Parser: Structural validation (Phase 1) + AST builder
 *   Layer 3 — Validator: Database-specific rules (Phase 2) via config-driven dialect registry
 *
 * Usage:
 *   import { validate } from 'search-syntax-validator';
 *
 *   const result = validate('cancer[ti] AND "gene therapy"[mesh]', ['pubmed', 'cochrane']);
 *   // result.violations → array of issues for each database
 *   // result.structurallyComplete → boolean
 *   // result.tokens → token stream for UI highlighting
 *
 * @module search-syntax-validator
 */

/** @typedef {import('./types/index.d.ts').ValidationResult} ValidationResult */
/** @typedef {import('./types/index.d.ts').Violation} Violation */
/** @typedef {import('./types/index.d.ts').DialectConfig} DialectConfig */

import { tokenize } from './core/tokenizer.js';
import { parse } from './core/parser.js';
import { validatePhase2 } from './core/validator.js';
import { parseOvid } from './core/ovid-rules.js';
import { dialects, getDialect, getAvailableDialects } from './dialects/index.js';

/**
 * Validate a search query against one or more database dialects.
 *
 * Two-phase validation:
 *   Phase 1 (structural): Always runs. Catches unmatched quotes/parens,
 *     trailing operators, adjacent operators, empty groups.
 *   Phase 2 (database-specific): Only runs if Phase 1 passes without errors.
 *     Checks each token against each selected database's rules.
 *
 * @param {string} query - The search query string to validate.
 * @param {string[]} databaseIds - Array of dialect IDs to validate against
 *   (e.g. ['pubmed', 'cochrane', 'google-scholar']).
 * @returns {ValidationResult}
 */
export function validate(query, databaseIds) {
  // Resolve dialect configs from IDs. Aliases (`embase`) resolve to a concrete
  // dialect chosen from the query itself.
  const selectedDialects = [];
  const unknownDbs = [];
  /** @type {Record<string, string>} */
  const detectedPlatforms = {};
  for (const id of databaseIds) {
    let dialect = getDialect(id);
    if (dialect && typeof dialect.resolve === 'function') {
      const concreteId = dialect.resolve(query);
      detectedPlatforms[id] = concreteId;
      dialect = getDialect(concreteId);
    }
    if (dialect) {
      if (!selectedDialects.includes(dialect)) selectedDialects.push(dialect);
    } else {
      unknownDbs.push(id);
    }
  }
  const hasDetections = Object.keys(detectedPlatforms).length > 0;

  // Warn about unknown database IDs
  if (unknownDbs.length > 0) {
    console.warn(
      `[search-syntax-validator] Unknown database ID(s): ${unknownDbs.join(', ')}. ` +
      `Available: ${getAvailableDialects().join(', ')}`
    );
  }

  // Dialects with their own grammar (Ovid, Embase.com) take a separate path;
  // the default-grammar-only path below is unchanged.
  const modes = [...new Set(selectedDialects.map((d) => d.tokenizerMode || 'default'))];
  if (modes.some((m) => m !== 'default')) {
    const result = validateByMode(query, databaseIds, selectedDialects, modes);
    if (hasDetections) result.detectedPlatforms = detectedPlatforms;
    return result;
  }

  // Layer 1: Tokenize
  const tokens = tokenize(query);

  // Layer 2: Parse (Phase 1 — structural validation)
  const { errors: structuralErrors, structurallyComplete } = parse(tokens, query);

  /** @type {Violation[]} */
  let allViolations = [...structuralErrors];

  // Layer 3: Phase 2 — database-specific validation (only if structurally complete)
  if (structurallyComplete && selectedDialects.length > 0) {
    const dbViolations = validatePhase2(tokens, query, selectedDialects);
    allViolations = allViolations.concat(dbViolations);
  }

  return {
    query,
    databases: databaseIds,
    violations: allViolations,
    structurallyComplete,
    tokens,
  };
}

/**
 * Validate when at least one selected dialect has its own grammar.
 *
 * The query is tokenized once per tokenizer mode, and each mode gets its own
 * structural pass and Phase 2. Every violation names the concrete dialect ids
 * it applies to — structural ones included, because "unbalanced" means
 * different things in different grammars.
 *
 * @param {string} query
 * @param {string[]} databaseIds
 * @param {DialectConfig[]} selectedDialects
 * @param {string[]} modes
 * @returns {ValidationResult}
 */
function validateByMode(query, databaseIds, selectedDialects, modes) {
  /** @type {Record<string, import('./types/index.d.ts').Token[]>} */
  const tokensByMode = {};
  const structural = new Map();
  const dbSpecific = new Map();
  let structurallyComplete = true;

  const merge = (map, v, ids) => {
    const key = `${v.rule}::${v.start}::${v.end}`;
    const existing = map.get(key);
    if (existing) {
      for (const id of ids) if (!existing.databases.includes(id)) existing.databases.push(id);
    } else {
      map.set(key, { ...v, databases: [...ids] });
    }
  };

  for (const mode of modes) {
    const group = selectedDialects.filter((d) => (d.tokenizerMode || 'default') === mode);
    const ids = group.map((d) => d.id);
    const tokens = tokenize(query, { mode });
    tokensByMode[mode] = tokens;

    const { errors, structurallyComplete: complete } = mode === 'ovid'
      ? parseOvid(tokens, query)
      : parse(tokens, query);
    for (const e of errors) merge(structural, e, ids);
    if (!complete) {
      structurallyComplete = false;
      continue;
    }
    for (const v of validatePhase2(tokens, query, group)) merge(dbSpecific, v, v.databases);
  }

  return {
    query,
    databases: databaseIds,
    violations: [...structural.values(), ...dbSpecific.values()],
    structurallyComplete,
    tokens: tokensByMode.default ?? tokensByMode[modes[0]],
    tokensByMode,
  };
}

// Re-export components for advanced usage
export { tokenize } from './core/tokenizer.js';
export { parse } from './core/parser.js';
export { validatePhase2 } from './core/validator.js';
export { dialects, getDialect, getAvailableDialects } from './dialects/index.js';
export { FULL_TEXT_FIELDS, NO_FULL_TEXT, getFullTextFields } from './fulltext.js';
export { detectEmbasePlatform } from './dialects/embase.js';
export { parseOvid, checkOvid } from './core/ovid-rules.js';
export { tokenizeOvid, splitOvidLines } from './core/ovid-tokenizer.js';
