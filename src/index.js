/**
 * search-syntax-validator — Main entry point.
 *
 * Cross-database medical search query syntax validator for PubMed, PMC,
 * Cochrane Library, ClinicalTrials.gov, Google Scholar, Europe PMC, and Embase.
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
  // Resolve dialect configs from IDs
  const selectedDialects = [];
  const unknownDbs = [];
  for (const id of databaseIds) {
    const dialect = getDialect(id);
    if (dialect) {
      selectedDialects.push(dialect);
    } else {
      unknownDbs.push(id);
    }
  }

  // Warn about unknown database IDs
  if (unknownDbs.length > 0) {
    console.warn(
      `[search-syntax-validator] Unknown database ID(s): ${unknownDbs.join(', ')}. ` +
      `Available: ${getAvailableDialects().join(', ')}`
    );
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

// Re-export components for advanced usage
export { tokenize } from './core/tokenizer.js';
export { parse } from './core/parser.js';
export { validatePhase2 } from './core/validator.js';
export { dialects, getDialect, getAvailableDialects } from './dialects/index.js';
export { FULL_TEXT_FIELDS, NO_FULL_TEXT, getFullTextFields } from './fulltext.js';
