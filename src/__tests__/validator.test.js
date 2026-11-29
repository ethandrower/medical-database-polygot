/**
 * Test suite for search-syntax-validator.
 *
 * Covers:
 *   - Tokenizer: All syntax patterns from the Confluence doc
 *   - Parser: Phase 1 structural validation
 *   - Validator: Phase 2 database-specific cross-validation rules
 *   - Main validate() integration
 */

import { describe, it, expect } from 'vitest';
import { validate, tokenize, parse } from '../index.js';

// =========================================================================
// Tokenizer tests
// =========================================================================

describe('Tokenizer', () => {
  it('tokenizes simple terms', () => {
    const tokens = tokenize('cancer therapy');
    expect(tokens).toHaveLength(2);
    expect(tokens[0]).toMatchObject({ type: 'TERM', value: 'cancer' });
    expect(tokens[1]).toMatchObject({ type: 'TERM', value: 'therapy' });
  });

  it('tokenizes boolean operators (uppercase)', () => {
    const tokens = tokenize('cancer AND therapy');
    expect(tokens).toHaveLength(3);
    expect(tokens[1]).toMatchObject({ type: 'OPERATOR_AND', value: 'AND' });
  });

  it('tokenizes boolean operators (lowercase — for later validation)', () => {
    const tokens = tokenize('cancer and therapy');
    expect(tokens).toHaveLength(3);
    expect(tokens[1]).toMatchObject({ type: 'OPERATOR_AND', value: 'and' });
  });

  it('tokenizes OR and NOT operators', () => {
    const tokens = tokenize('cancer OR NOT therapy');
    expect(tokens[1]).toMatchObject({ type: 'OPERATOR_OR', value: 'OR' });
    expect(tokens[2]).toMatchObject({ type: 'OPERATOR_NOT', value: 'NOT' });
  });

  it('tokenizes double-quoted phrases', () => {
    const tokens = tokenize('"gene therapy"');
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({ type: 'PHRASE', value: '"gene therapy"' });
  });

  it('tokenizes PubMed bracket field tags', () => {
    const tokens = tokenize('cancer[ti]');
    expect(tokens).toHaveLength(2);
    expect(tokens[0]).toMatchObject({ type: 'TERM', value: 'cancer' });
    expect(tokens[1]).toMatchObject({ type: 'BRACKET_FIELD_TAG', value: '[ti]' });
  });

  it('tokenizes PubMed compound field tags', () => {
    const tokens = tokenize('"gene therapy"[tiab]');
    expect(tokens).toHaveLength(2);
    expect(tokens[0]).toMatchObject({ type: 'PHRASE', value: '"gene therapy"' });
    expect(tokens[1]).toMatchObject({ type: 'BRACKET_FIELD_TAG', value: '[tiab]' });
  });

  it('tokenizes PubMed proximity syntax', () => {
    const tokens = tokenize('"heart transplant"[tiab:~3]');
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({ type: 'PROXIMITY', value: '"heart transplant"[tiab:~3]' });
  });

  it('tokenizes Cochrane colon field tags after parenthesized group', () => {
    const tokens = tokenize('(breast cancer):ti,ab');
    expect(tokens.some(t => t.type === 'COLON_FIELD_TAG' && t.value === ':ti,ab')).toBe(true);
  });

  it('tokenizes ClinicalTrials.gov AREA tags', () => {
    const tokens = tokenize('AREA[TitleSearch]cancer');
    expect(tokens[0]).toMatchObject({ type: 'AREA_FIELD_TAG', value: 'AREA[TitleSearch]' });
    expect(tokens[1]).toMatchObject({ type: 'TERM', value: 'cancer' });
  });

  it('tokenizes ClinicalTrials.gov RANGE', () => {
    const tokens = tokenize('AREA[StartDate]RANGE[01/01/2022, MAX]');
    expect(tokens[0]).toMatchObject({ type: 'AREA_FIELD_TAG' });
    expect(tokens[1]).toMatchObject({ type: 'RANGE', value: 'RANGE[01/01/2022, MAX]' });
  });

  it('tokenizes Europe PMC prefix field tags', () => {
    const tokens = tokenize('TITLE:"gene therapy"');
    expect(tokens[0]).toMatchObject({ type: 'PREFIX_FIELD_TAG', value: 'TITLE:' });
    expect(tokens[1]).toMatchObject({ type: 'PHRASE', value: '"gene therapy"' });
  });

  it('tokenizes Google Scholar intitle: prefix', () => {
    const tokens = tokenize('intitle:cancer');
    expect(tokens[0]).toMatchObject({ type: 'PREFIX_FIELD_TAG', value: 'intitle:' });
    expect(tokens[1]).toMatchObject({ type: 'TERM', value: 'cancer' });
  });

  it('tokenizes right truncation wildcard', () => {
    const tokens = tokenize('transplant*');
    expect(tokens[0]).toMatchObject({ type: 'WILDCARD_RIGHT', value: 'transplant*' });
  });

  it('tokenizes left truncation wildcard', () => {
    const tokens = tokenize('*glycemia');
    expect(tokens[0]).toMatchObject({ type: 'WILDCARD_LEFT', value: '*glycemia' });
  });

  it('tokenizes internal wildcard', () => {
    const tokens = tokenize('leuk*mia');
    expect(tokens[0]).toMatchObject({ type: 'WILDCARD_INTERNAL', value: 'leuk*mia' });
  });

  it('tokenizes single character wildcard', () => {
    const tokens = tokenize('wom?n');
    expect(tokens[0]).toMatchObject({ type: 'WILDCARD_SINGLE', value: 'wom?n' });
  });

  it('tokenizes NEAR operator', () => {
    const tokens = tokenize('cancer NEAR lung');
    expect(tokens[1]).toMatchObject({ type: 'OPERATOR_NEAR', value: 'NEAR' });
  });

  it('tokenizes NEAR/N operator', () => {
    const tokens = tokenize('cancer NEAR/3 lung');
    expect(tokens[1]).toMatchObject({ type: 'OPERATOR_NEAR', value: 'NEAR/3' });
  });

  it('tokenizes NEXT operator', () => {
    const tokens = tokenize('heart NEXT transplant');
    expect(tokens[1]).toMatchObject({ type: 'OPERATOR_NEXT', value: 'NEXT' });
  });

  it('tokenizes history references', () => {
    const tokens = tokenize('#1 AND #2');
    expect(tokens[0]).toMatchObject({ type: 'HISTORY_REF', value: '#1' });
    expect(tokens[2]).toMatchObject({ type: 'HISTORY_REF', value: '#2' });
  });

  it('tokenizes minus prefix', () => {
    const tokens = tokenize('cancer -lung');
    expect(tokens[1]).toMatchObject({ type: 'MINUS_PREFIX', value: '-' });
    expect(tokens[2]).toMatchObject({ type: 'TERM', value: 'lung' });
  });

  it('tokenizes parentheses', () => {
    const tokens = tokenize('(cancer OR therapy)');
    expect(tokens[0]).toMatchObject({ type: 'PAREN_OPEN' });
    expect(tokens[4]).toMatchObject({ type: 'PAREN_CLOSE' });
  });

  it('preserves position info for all tokens', () => {
    const tokens = tokenize('cancer AND therapy');
    expect(tokens[0].start).toBe(0);
    expect(tokens[0].end).toBe(6);
    expect(tokens[1].start).toBe(7);
    expect(tokens[1].end).toBe(10);
    expect(tokens[2].start).toBe(11);
    expect(tokens[2].end).toBe(18);
  });
});

// =========================================================================
// Parser tests — Phase 1 structural validation
// =========================================================================

describe('Parser — Phase 1 Structural Validation', () => {
  it('passes a valid simple query', () => {
    const tokens = tokenize('cancer AND therapy');
    const result = parse(tokens, 'cancer AND therapy');
    expect(result.structurallyComplete).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('detects unmatched opening parenthesis', () => {
    const tokens = tokenize('(cancer AND therapy');
    const result = parse(tokens, '(cancer AND therapy');
    expect(result.structurallyComplete).toBe(false);
    expect(result.errors.some(e => e.rule === 'UNMATCHED_PAREN')).toBe(true);
  });

  it('detects unmatched closing parenthesis', () => {
    const tokens = tokenize('cancer AND therapy)');
    const result = parse(tokens, 'cancer AND therapy)');
    expect(result.structurallyComplete).toBe(false);
    expect(result.errors.some(e => e.rule === 'UNMATCHED_PAREN')).toBe(true);
  });

  it('detects unmatched quotation marks', () => {
    const tokens = tokenize('"gene therapy');
    const result = parse(tokens, '"gene therapy');
    expect(result.structurallyComplete).toBe(false);
    expect(result.errors.some(e => e.rule === 'UNMATCHED_QUOTES')).toBe(true);
  });

  it('detects leading AND operator', () => {
    const tokens = tokenize('AND cancer');
    const result = parse(tokens, 'AND cancer');
    expect(result.errors.some(e => e.rule === 'LEADING_OPERATOR')).toBe(true);
  });

  it('detects trailing boolean operator', () => {
    const tokens = tokenize('cancer AND');
    const result = parse(tokens, 'cancer AND');
    expect(result.errors.some(e => e.rule === 'TRAILING_OPERATOR')).toBe(true);
  });

  it('detects adjacent operators', () => {
    const tokens = tokenize('cancer AND OR therapy');
    const result = parse(tokens, 'cancer AND OR therapy');
    expect(result.errors.some(e => e.rule === 'ADJACENT_OPERATORS')).toBe(true);
  });

  it('detects empty parenthetical group', () => {
    const tokens = tokenize('cancer AND ()');
    const result = parse(tokens, 'cancer AND ()');
    expect(result.errors.some(e => e.rule === 'EMPTY_GROUP')).toBe(true);
  });

  it('detects smart/curly quotes', () => {
    const tokens = tokenize('\u201Cgene therapy\u201D');
    const result = parse(tokens, '\u201Cgene therapy\u201D');
    expect(result.errors.some(e => e.rule === 'SMART_QUOTES_DETECTED')).toBe(true);
  });

  it('builds AST for simple binary expression', () => {
    const tokens = tokenize('cancer AND therapy');
    const result = parse(tokens, 'cancer AND therapy');
    expect(result.ast).toBeTruthy();
    expect(result.ast.type).toBe('BinaryExpression');
    expect(result.ast.operator).toBe('AND');
  });

  it('builds AST with proper precedence (OR groups ANDs)', () => {
    const tokens = tokenize('a AND b OR c');
    const result = parse(tokens, 'a AND b OR c');
    expect(result.ast.type).toBe('BinaryExpression');
    expect(result.ast.operator).toBe('OR');
  });
});

// =========================================================================
// Validator — Phase 2 database-specific tests via main validate()
// =========================================================================

describe('validate() — Cross-Database Conflict Detection', () => {

  // --- Boolean rules ---

  it('warns about lowercase booleans for PubMed', () => {
    const result = validate('cancer and therapy', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'LOWERCASE_BOOLEAN');
    expect(violation).toBeTruthy();
    expect(violation.severity).toBe('warning');
  });

  it('flags NOT keyword for Google Scholar', () => {
    const result = validate('cancer NOT lung', ['google-scholar']);
    const violation = result.violations.find(v => v.rule === 'NOT_KEYWORD_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
    expect(violation.severity).toBe('error');
    expect(violation.suggestion).toContain('-term');
  });

  // --- Truncation rules ---

  it('flags truncation for Google Scholar', () => {
    const result = validate('transplant*', ['google-scholar']);
    const violation = result.violations.find(v => v.rule === 'TRUNCATION_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('warns (not errors) on truncation for ClinicalTrials.gov', () => {
    // CT.gov v2 API, 29 Nov 2026: * is accepted (stent* = 6,889, same as
    // stent; sten* = 106), so it is an undocumented-behaviour warning.
    const result = validate('transplant*', ['clinicaltrials']);
    expect(result.violations.find(v => v.rule === 'TRUNCATION_NOT_SUPPORTED')).toBeUndefined();
    const violation = result.violations.find(v => v.rule === 'TRUNCATION_UNDOCUMENTED');
    expect(violation).toBeTruthy();
    expect(violation.severity).toBe('warning');
  });

  it('allows truncation for PubMed', () => {
    const result = validate('transplant*', ['pubmed']);
    const truncViolation = result.violations.find(v => v.rule === 'TRUNCATION_NOT_SUPPORTED');
    expect(truncViolation).toBeUndefined();
  });

  it('flags left truncation for non-Cochrane', () => {
    const result = validate('*glycemia', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'LEFT_TRUNCATION_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('allows left truncation for Cochrane', () => {
    const result = validate('*glycemia', ['cochrane']);
    const violation = result.violations.find(v => v.rule === 'LEFT_TRUNCATION_NOT_SUPPORTED');
    expect(violation).toBeUndefined();
  });

  it('flags single char wildcard for non-Cochrane', () => {
    const result = validate('wom?n', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('allows single char wildcard for Cochrane', () => {
    const result = validate('wom?n', ['cochrane']);
    const violation = result.violations.find(v => v.rule === 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED');
    expect(violation).toBeUndefined();
  });

  it('flags internal wildcard for non-Cochrane', () => {
    const result = validate('leuk*mia', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'INTERNAL_WILDCARD_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('enforces PMC min truncation length of 4', () => {
    const result = validate('col*', ['pmc']);
    const violation = result.violations.find(v => v.rule === 'MIN_TRUNCATION_LENGTH');
    expect(violation).toBeTruthy();
    expect(violation.message).toContain('4');
  });

  it('passes PMC min truncation when long enough', () => {
    const result = validate('colo*', ['pmc']);
    const violation = result.violations.find(v => v.rule === 'MIN_TRUNCATION_LENGTH');
    expect(violation).toBeUndefined();
  });

  it('enforces Cochrane min truncation length of 3', () => {
    const result = validate('co*', ['cochrane']);
    const violation = result.violations.find(v => v.rule === 'MIN_TRUNCATION_LENGTH');
    expect(violation).toBeTruthy();
    expect(violation.message).toContain('3');
  });

  // --- Field tag rules ---

  it('flags PubMed bracket tags for Cochrane', () => {
    const result = validate('cancer[ti]', ['cochrane']);
    const violation = result.violations.find(v => v.rule === 'BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('flags PubMed bracket tags for Google Scholar', () => {
    const result = validate('cancer[mesh]', ['google-scholar']);
    // Should get both BRACKET_FIELD_TAG_NOT_SUPPORTED and MESH_NOT_SUPPORTED
    expect(result.violations.some(v => v.rule === 'BRACKET_FIELD_TAG_NOT_SUPPORTED')).toBe(true);
  });

  it('allows PubMed bracket tags for PubMed', () => {
    const result = validate('cancer[ti]', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(violation).toBeUndefined();
  });

  it('flags Cochrane colon tags for PubMed', () => {
    const result = validate('(cancer):ti,ab', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'COLON_FIELD_TAG_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('flags AREA[] syntax for non-CT.gov databases', () => {
    const result = validate('AREA[TitleSearch]cancer', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'AREA_FIELD_TAG_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('allows AREA[] syntax for ClinicalTrials.gov', () => {
    const result = validate('AREA[TitleSearch]cancer', ['clinicaltrials']);
    const violation = result.violations.find(v => v.rule === 'AREA_FIELD_TAG_NOT_SUPPORTED');
    expect(violation).toBeUndefined();
  });

  it('flags Europe PMC prefix tags for PubMed', () => {
    const result = validate('TITLE:cancer', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'EPMC_PREFIX_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('flags intitle: for non-Scholar databases', () => {
    const result = validate('intitle:cancer', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'SCHOLAR_PREFIX_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('flags MeSH tags for Google Scholar', () => {
    const result = validate('cancer[mesh]', ['google-scholar']);
    const violation = result.violations.find(v => v.rule === 'MESH_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('flags MeSH tags for ClinicalTrials.gov', () => {
    const result = validate('cancer[majr]', ['clinicaltrials']);
    const violation = result.violations.find(v => v.rule === 'MESH_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  // --- Proximity rules ---

  it('flags PubMed proximity for Cochrane', () => {
    const result = validate('"heart transplant"[tiab:~3]', ['cochrane']);
    const violation = result.violations.find(v => v.rule === 'PUBMED_PROXIMITY_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('allows PubMed proximity for PubMed', () => {
    const result = validate('"heart transplant"[tiab:~3]', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'PUBMED_PROXIMITY_NOT_SUPPORTED');
    expect(violation).toBeUndefined();
  });

  it('flags NEAR for non-Cochrane', () => {
    const result = validate('cancer NEAR lung', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'NEAR_OPERATOR_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('allows NEAR for Cochrane', () => {
    const result = validate('cancer NEAR lung', ['cochrane']);
    const violation = result.violations.find(v => v.rule === 'NEAR_OPERATOR_NOT_SUPPORTED');
    expect(violation).toBeUndefined();
  });

  it('flags NEXT for non-Cochrane', () => {
    const result = validate('heart NEXT transplant', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'NEXT_OPERATOR_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  // --- History reference rules ---

  it('flags #N for Google Scholar', () => {
    const result = validate('#1 AND #2', ['google-scholar']);
    const violation = result.violations.find(v => v.rule === 'HISTORY_REF_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('flags #N for ClinicalTrials.gov', () => {
    const result = validate('#1 AND #2', ['clinicaltrials']);
    const violation = result.violations.find(v => v.rule === 'HISTORY_REF_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });

  it('allows #N for PubMed', () => {
    const result = validate('#1 AND #2', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'HISTORY_REF_NOT_SUPPORTED');
    expect(violation).toBeUndefined();
  });

  // --- Query length ---

  it('flags queries over 256 chars for Google Scholar', () => {
    const longQuery = 'a'.repeat(257);
    const result = validate(longQuery, ['google-scholar']);
    const violation = result.violations.find(v => v.rule === 'QUERY_TOO_LONG');
    expect(violation).toBeTruthy();
    expect(violation.message).toContain('256');
  });

  it('passes queries under 256 chars for Google Scholar', () => {
    const shortQuery = 'cancer AND therapy';
    const result = validate(shortQuery, ['google-scholar']);
    const violation = result.violations.find(v => v.rule === 'QUERY_TOO_LONG');
    expect(violation).toBeUndefined();
  });

  // --- Mixed booleans without parens ---

  it('warns about mixed AND/OR without parentheses', () => {
    const result = validate('cancer AND therapy OR treatment', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'MIXED_BOOLEANS_NO_PARENS');
    expect(violation).toBeTruthy();
    expect(violation.severity).toBe('warning');
  });

  it('does not warn about mixed AND/OR when parentheses are used', () => {
    const result = validate('(cancer AND therapy) OR treatment', ['pubmed']);
    const violation = result.violations.find(v => v.rule === 'MIXED_BOOLEANS_NO_PARENS');
    expect(violation).toBeUndefined();
  });

  // --- Smart quotes ---

  it('flags smart quotes for Cochrane', () => {
    const result = validate('\u201Cgene therapy\u201D', ['cochrane']);
    const violation = result.violations.find(v => v.rule === 'SMART_QUOTES_NOT_SUPPORTED');
    expect(violation).toBeTruthy();
  });
});

// =========================================================================
// Integration: Multi-database grouping
// =========================================================================

describe('validate() — Multi-Database Violation Grouping', () => {
  it('groups the same violation across multiple affected databases', () => {
    // *glycemia should fail for every database except Cochrane. (This used
    // to use transplant* with CT.gov, but CT.gov accepts * per the v2 API on
    // 29 Nov 2026: stent* = 6,889, so it now only warns.)
    const result = validate('*glycemia', ['pubmed', 'google-scholar', 'clinicaltrials', 'cochrane']);
    const leftViolations = result.violations.filter(v => v.rule === 'LEFT_TRUNCATION_NOT_SUPPORTED');

    // Should be grouped into one violation with all three databases listed
    expect(leftViolations).toHaveLength(1);
    expect(leftViolations[0].databases).toEqual(['pubmed', 'google-scholar', 'clinicaltrials']);
    expect(leftViolations[0].databases).not.toContain('cochrane');
  });

  it('splits a rule into separate cards when databases disagree on severity', () => {
    // transplant*: Google Scholar errors (no truncation), CT.gov only warns
    // (CT.gov v2 API 29 Nov 2026: * accepted, undocumented), PubMed is clean.
    const result = validate('transplant*', ['pubmed', 'google-scholar', 'clinicaltrials']);
    const scholar = result.violations.filter(v => v.rule === 'TRUNCATION_NOT_SUPPORTED');
    expect(scholar).toHaveLength(1);
    expect(scholar[0].databases).toEqual(['google-scholar']);
    const ctgov = result.violations.filter(v => v.rule === 'TRUNCATION_UNDOCUMENTED');
    expect(ctgov).toHaveLength(1);
    expect(ctgov[0].databases).toEqual(['clinicaltrials']);
    expect(result.violations.some(v => v.databases.includes('pubmed'))).toBe(false);
  });

  it('returns no phase 2 violations when phase 1 fails', () => {
    // Unmatched paren should prevent phase 2 from running
    const result = validate('(cancer AND therapy', ['pubmed', 'cochrane']);
    expect(result.structurallyComplete).toBe(false);
    // Only structural errors, no database-specific ones
    const dbViolations = result.violations.filter(v => v.databases.length > 0);
    expect(dbViolations).toHaveLength(0);
  });

  it('returns token stream for UI highlighting', () => {
    const result = validate('cancer[ti] AND "gene therapy"[mesh]', ['pubmed']);
    expect(result.tokens.length).toBeGreaterThan(0);
    // Every token should have start/end positions
    for (const token of result.tokens) {
      expect(typeof token.start).toBe('number');
      expect(typeof token.end).toBe('number');
      expect(token.end).toBeGreaterThan(token.start);
    }
  });
});

// =========================================================================
// Edge cases and real-world queries
// =========================================================================

describe('Real-World Query Patterns', () => {
  it('validates a typical PubMed search', () => {
    const query = '("heart failure"[mesh] OR "cardiac insufficiency"[tiab]) AND "drug therapy"[sh]';
    const result = validate(query, ['pubmed']);
    expect(result.structurallyComplete).toBe(true);
    expect(result.violations.filter(v => v.severity === 'error')).toHaveLength(0);
  });

  it('validates a typical Cochrane search', () => {
    const query = '(breast cancer AND hormone therapy):ti,ab,kw';
    const result = validate(query, ['cochrane']);
    expect(result.structurallyComplete).toBe(true);
    expect(result.violations.filter(v => v.severity === 'error')).toHaveLength(0);
  });

  it('detects cross-database conflicts for PubMed query run on Cochrane', () => {
    const query = 'cancer[ti] AND "gene therapy"[mesh]';
    const result = validate(query, ['pubmed', 'cochrane']);
    // Cochrane should flag the bracket field tags
    const bracketViolation = result.violations.find(v => v.rule === 'BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(bracketViolation).toBeTruthy();
    expect(bracketViolation.databases).toContain('cochrane');
    expect(bracketViolation.databases).not.toContain('pubmed');
  });

  it('handles complex nested query', () => {
    const query = '((cancer OR tumor) AND (therapy OR treatment)) NOT (pediatric OR child)';
    const result = validate(query, ['pubmed', 'cochrane', 'clinicaltrials']);
    expect(result.structurallyComplete).toBe(true);
  });

  it('validates ClinicalTrials.gov AREA query', () => {
    const query = 'AREA[ConditionSearch]cancer AND AREA[OverallStatus]Recruiting';
    const result = validate(query, ['clinicaltrials']);
    expect(result.structurallyComplete).toBe(true);
    expect(result.violations.filter(v => v.severity === 'error')).toHaveLength(0);
  });

  it('validates Europe PMC prefix query', () => {
    const query = 'TITLE:cancer AND ABSTRACT:therapy';
    const result = validate(query, ['europe-pmc']);
    expect(result.structurallyComplete).toBe(true);
    expect(result.violations.filter(v => v.severity === 'error')).toHaveLength(0);
  });

  it('returns empty violations for an empty query', () => {
    const result = validate('', ['pubmed']);
    expect(result.violations).toHaveLength(0);
    expect(result.tokens).toHaveLength(0);
  });
});
