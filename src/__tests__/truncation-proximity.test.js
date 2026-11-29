/**
 * Truncation, wildcard, proximity and precedence rules.
 *
 * Every expectation here encodes a fact checked against the live API or the
 * official search guide on 29 Nov 2026 (see live/cases/truncation-proximity.js
 * for the probes that re-check them against the real databases).
 */

import { describe, it, expect } from 'vitest';
import { validate, tokenize } from '../index.js';
import { dialects } from '../dialects/index.js';

const ALL_DBS = ['pubmed', 'pmc', 'cochrane', 'clinicaltrials', 'google-scholar', 'europe-pmc'];

const find = (result, rule) => result.violations.filter((v) => v.rule === rule);
const one = (query, dbs, rule) => validate(query, dbs).violations.find((v) => v.rule === rule);

// =========================================================================
// Tokenizer: proximity tokens
// =========================================================================

describe('Tokenizer: proximity', () => {
  it('parses field proximity with short field name', () => {
    const [t, ...rest] = tokenize('"stent thrombosis"[tiab:~3]');
    expect(rest).toHaveLength(0);
    expect(t).toMatchObject({
      type: 'PROXIMITY',
      value: '"stent thrombosis"[tiab:~3]',
      start: 0,
      end: 27,
      proximity: { style: 'field', phrase: '"stent thrombosis"', fields: ['tiab'], distance: 3 },
    });
  });

  it('parses field proximity with long-form field names (Title/Abstract)', () => {
    const q = '"stent thrombosis"[Title/Abstract:~3]';
    const tokens = tokenize(q);
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({
      type: 'PROXIMITY',
      start: 0,
      end: q.length,
      proximity: { style: 'field', fields: ['Title/Abstract'], distance: 3 },
    });
  });

  it('parses Europe PMC tilde proximity "t1 t2"~N', () => {
    const tokens = tokenize('"stent thrombosis"~5');
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({
      type: 'PROXIMITY',
      value: '"stent thrombosis"~5',
      start: 0,
      end: 20,
      proximity: { style: 'tilde', phrase: '"stent thrombosis"', fields: [], distance: 5 },
    });
  });

  it('parses ~0 as distance 0 in both styles', () => {
    expect(tokenize('"a b"~0')[0].proximity).toMatchObject({ style: 'tilde', distance: 0 });
    expect(tokenize('"a b"[tiab:~0]')[0].proximity).toMatchObject({ style: 'field', distance: 0 });
  });

  it('reports correct positions for a proximity token mid-query', () => {
    const q = 'cancer AND "stent thrombosis"~12 OR x';
    const tokens = tokenize(q);
    const prox = tokens.find((t) => t.type === 'PROXIMITY');
    expect(prox.start).toBe(11);
    expect(prox.end).toBe(32);
    expect(q.slice(prox.start, prox.end)).toBe('"stent thrombosis"~12');
    expect(tokens.map((t) => t.type)).toEqual(['TERM', 'OPERATOR_AND', 'PROXIMITY', 'OPERATOR_OR', 'TERM']);
  });

  it('keeps a prefix field tag in front of tilde proximity', () => {
    const tokens = tokenize('TITLE:"stent thrombosis"~5');
    expect(tokens.map((t) => t.type)).toEqual(['PREFIX_FIELD_TAG', 'PROXIMITY']);
    expect(tokens[1].start).toBe(6);
  });

  it('does not treat a detached or malformed ~ as proximity', () => {
    expect(tokenize('"a b" ~5')[0].type).toBe('PHRASE');
    expect(tokenize('"a b"~5x')[0].type).toBe('PHRASE');
    expect(tokenize('"a b"~')[0].type).toBe('PHRASE');
  });

  it('leaves plain phrase + field tag tokenization unchanged', () => {
    expect(tokenize('"gene therapy"[tiab]').map((t) => t.type)).toEqual(['PHRASE', 'BRACKET_FIELD_TAG']);
  });
});

// =========================================================================
// PubMed / PMC minimum truncation length
// =========================================================================

describe('Minimum truncation length', () => {
  it('PubMed: 4 characters exactly is allowed (colo*)', () => {
    // PubMed help: "at least 4 characters before the first wildcard: colo*"
    expect(one('colo*', ['pubmed'], 'MIN_TRUNCATION_LENGTH')).toBeUndefined();
    expect(one('colo*[tiab]', ['pubmed'], 'MIN_TRUNCATION_LENGTH')).toBeUndefined();
  });

  it('PubMed: 3 characters is an error saying the wildcard is silently ignored', () => {
    // Live: ste*[tiab] is translated as "ste"[Title/Abstract]
    const v = one('ste*[tiab]', ['pubmed'], 'MIN_TRUNCATION_LENGTH');
    expect(v).toBeTruthy();
    expect(v.severity).toBe('error');
    expect(v.message).toMatch(/silently ignores the wildcard/);
    expect(v.message).toMatch(/found 3/);
    expect(v.start).toBe(0);
    expect(v.end).toBe(4);
  });

  it('PubMed: counts characters before the FIRST wildcard', () => {
    // st*nt* has a 2-char stem even though the word is longer
    expect(one('st*nt*', ['pubmed'], 'MIN_TRUNCATION_LENGTH')).toBeTruthy();
  });

  it('PMC keeps its 4-character minimum (col* fails, colo* passes)', () => {
    expect(one('col*', ['pmc'], 'MIN_TRUNCATION_LENGTH')).toBeTruthy();
    expect(one('colo*', ['pmc'], 'MIN_TRUNCATION_LENGTH')).toBeUndefined();
  });

  it('Cochrane: 3 characters exactly is allowed (leu*), 2 is not', () => {
    expect(one('leu*', ['cochrane'], 'MIN_TRUNCATION_LENGTH')).toBeUndefined();
    expect(one('le*', ['cochrane'], 'MIN_TRUNCATION_LENGTH')).toBeTruthy();
  });

  it('Europe PMC has no minimum (st* is fine)', () => {
    // Live: BODY:st* = 12M hits
    expect(one('st*', ['europe-pmc'], 'MIN_TRUNCATION_LENGTH')).toBeUndefined();
    expect(one('TITLE:st*', ['europe-pmc'], 'MIN_TRUNCATION_LENGTH')).toBeUndefined();
  });

  it('multi-database: each database gets its own card and only the right ones fire', () => {
    const result = validate('ste*', ['pubmed', 'pmc', 'europe-pmc', 'cochrane']);
    const vs = find(result, 'MIN_TRUNCATION_LENGTH');
    // PubMed and PMC fire (different messages, so separate cards); Cochrane
    // (min 3) and Europe PMC (no min) do not.
    expect(vs.map((v) => v.databases)).toEqual([['pubmed'], ['pmc']]);
    expect(vs[0].message).toMatch(/PubMed/);
    expect(vs[1].message).toMatch(/PMC/);
  });

  it('does not double-report left-truncated words as too short', () => {
    expect(one('*stent', ['pubmed'], 'MIN_TRUNCATION_LENGTH')).toBeUndefined();
  });
});

// =========================================================================
// Truncation inside phrases
// =========================================================================

describe('Truncation inside quoted phrases', () => {
  const Q = '"drug elut* stent*"';

  it('PubMed: allowed, no violation', () => {
    // PubMed help: "Phrases can include more than one wildcard"; live 15,342 hits
    expect(one(Q, ['pubmed'], 'TRUNCATION_IN_PHRASE')).toBeUndefined();
    expect(one(`${Q}[tiab]`, ['pubmed'], 'TRUNCATION_IN_PHRASE')).toBeUndefined();
  });

  it('PMC: warning that it may return no results', () => {
    // Documented, but live "drug elut* stent*"[body] = 0 hits
    const v = one(Q, ['pmc'], 'TRUNCATION_IN_PHRASE');
    expect(v.severity).toBe('warning');
    expect(v.message).toMatch(/may return no results/);
  });

  it('Europe PMC: error', () => {
    // Live: BODY:"drug elut* stent*" = 0
    const v = one(Q, ['europe-pmc'], 'TRUNCATION_IN_PHRASE');
    expect(v.severity).toBe('error');
    expect(v.message).toMatch(/no results/);
  });

  it('multi-database: pubmed clean, pmc warning, europe-pmc and cochrane errors, each attributed', () => {
    const result = validate(Q, ['pubmed', 'pmc', 'europe-pmc', 'cochrane']);
    const vs = find(result, 'TRUNCATION_IN_PHRASE');
    expect(vs).toHaveLength(3);
    const byDb = Object.fromEntries(vs.map((v) => [v.databases.join(','), v.severity]));
    expect(byDb).toEqual({ pmc: 'warning', 'europe-pmc': 'error', cochrane: 'error' });
    expect(vs.every((v) => !v.databases.includes('pubmed'))).toBe(true);
    for (const v of vs) {
      expect(v.start).toBe(0);
      expect(v.end).toBe(Q.length);
    }
  });

  it('phrases without * never fire', () => {
    expect(find(validate('"drug eluting stent"', ALL_DBS), 'TRUNCATION_IN_PHRASE')).toHaveLength(0);
  });
});

// =========================================================================
// Proximity fields (PubMed / PMC)
// =========================================================================

describe('PROXIMITY_FIELD_NOT_SUPPORTED', () => {
  it('PubMed: [ab:~3] is an error explaining the distance is silently ignored', () => {
    // Live: "stent thrombosis"[ab:~3] became "stent thrombosis"[All Fields]
    const v = one('"stent thrombosis"[ab:~3]', ['pubmed'], 'PROXIMITY_FIELD_NOT_SUPPORTED');
    expect(v).toBeTruthy();
    expect(v.severity).toBe('error');
    expect(v.message).toMatch(/\[ab\]/);
    expect(v.message).toMatch(/silently ignored/);
    expect(v.message).toMatch(/\[tiab\]/);
    expect(v.suggestion).toBe('Use a supported field, e.g. "stent thrombosis"[tiab:~3]');
  });

  it('PubMed: ti, tiab, ad and their long forms are allowed, case-insensitively', () => {
    for (const f of ['ti', 'tiab', 'ad', 'Title', 'Title/Abstract', 'Affiliation', 'TIAB', 'title/abstract']) {
      expect(one(`"stent thrombosis"[${f}:~3]`, ['pubmed'], 'PROXIMITY_FIELD_NOT_SUPPORTED'), f).toBeUndefined();
    }
  });

  it('PubMed: body, mesh and all are not proximity fields', () => {
    for (const f of ['body', 'mesh', 'all', 'au']) {
      expect(one(`"stent thrombosis"[${f}:~3]`, ['pubmed'], 'PROXIMITY_FIELD_NOT_SUPPORTED'), f).toBeTruthy();
    }
  });

  it('PMC: every documented proximity field is allowed', () => {
    // 'cois' not 'coi': live PMC maps [cois:~3] to Conflict of Interest Statements, [coi:~3] falls back to All Fields
    for (const f of ['ack', 'ad', 'all', 'body', 'cois', 'cn', 'das', 'capt', 'gr', 'meth', 'refr', 'sect', 'ti', 'tiab']) {
      expect(one(`"stent thrombosis"[${f}:~3]`, ['pmc'], 'PROXIMITY_FIELD_NOT_SUPPORTED'), f).toBeUndefined();
    }
  });

  it('PMC: [ab:~3] and [mesh:~3] are errors', () => {
    // Live: PMC [ab:~3] fell back to All Fields; [mesh:~3] = 0 hits
    expect(one('"stent thrombosis"[ab:~3]', ['pmc'], 'PROXIMITY_FIELD_NOT_SUPPORTED')).toBeTruthy();
    expect(one('"stent thrombosis"[mesh:~3]', ['pmc'], 'PROXIMITY_FIELD_NOT_SUPPORTED')).toBeTruthy();
  });

  it('multi-database: [body:~3] is attributed to PubMed only', () => {
    // Live: PMC "stent thrombosis"[body:~3] = 17,730 hits
    const result = validate('"stent thrombosis"[body:~3]', ['pubmed', 'pmc', 'europe-pmc']);
    const vs = find(result, 'PROXIMITY_FIELD_NOT_SUPPORTED');
    expect(vs).toHaveLength(1);
    expect(vs[0].databases).toEqual(['pubmed']);
    // Europe PMC does not know the bracket syntax at all
    expect(one('"stent thrombosis"[body:~3]', ['europe-pmc'], 'PUBMED_PROXIMITY_NOT_SUPPORTED')).toBeTruthy();
  });

  it('~0 is accepted in an allowed field', () => {
    // Live: "stent thrombosis"[tiab:~0] translated as [Title/Abstract:~0]
    expect(validate('"stent thrombosis"[tiab:~0]', ['pubmed']).violations).toHaveLength(0);
  });

  it('non-PubMed dialects get only the syntax error, not the field error', () => {
    for (const db of ['cochrane', 'clinicaltrials', 'google-scholar', 'europe-pmc']) {
      const r = validate('"stent thrombosis"[ab:~3]', [db]);
      expect(find(r, 'PUBMED_PROXIMITY_NOT_SUPPORTED'), db).toHaveLength(1);
      expect(find(r, 'PROXIMITY_FIELD_NOT_SUPPORTED'), db).toHaveLength(0);
    }
  });
});

// =========================================================================
// Proximity + wildcard
// =========================================================================

describe('PROXIMITY_WITH_WILDCARD', () => {
  it('PubMed: warning that the proximity operator will be ignored', () => {
    // PubMed help: "Proximity searching is not compatible with wildcards (*)";
    // live "stent thromb*"[tiab:~3] translated as "stent thromb*"[Title/Abstract]
    const r = validate('"stent thromb*"[tiab:~3]', ['pubmed']);
    const v = find(r, 'PROXIMITY_WITH_WILDCARD');
    expect(v).toHaveLength(1);
    expect(v[0].severity).toBe('warning');
    expect(v[0].message).toMatch(/proximity operator will be ignored/);
    // It is a proximity token, not a phrase: no phrase-truncation rule
    expect(find(r, 'TRUNCATION_IN_PHRASE')).toHaveLength(0);
  });

  it('PMC: warning too', () => {
    expect(one('"stent thromb*"[body:~3]', ['pmc'], 'PROXIMITY_WITH_WILDCARD')?.severity).toBe('warning');
  });

  it('Europe PMC: error on "t1 t2*"~N', () => {
    // Live: "stent thromb*"~5 = 18 hits vs 26,698 for "stent thrombosis"~5
    const v = one('"stent thromb*"~5', ['europe-pmc'], 'PROXIMITY_WITH_WILDCARD');
    expect(v.severity).toBe('error');
  });

  it('not raised where the proximity syntax itself is unsupported', () => {
    const r = validate('"stent thromb*"[tiab:~3]', ['cochrane']);
    expect(find(r, 'PROXIMITY_WITH_WILDCARD')).toHaveLength(0);
    expect(find(r, 'PUBMED_PROXIMITY_NOT_SUPPORTED')).toHaveLength(1);
  });

  it('multi-database: pubmed+pmc share one warning card, europe-pmc gets the syntax error', () => {
    const r = validate('"stent thromb*"[tiab:~3]', ['pubmed', 'pmc', 'europe-pmc']);
    const v = find(r, 'PROXIMITY_WITH_WILDCARD');
    expect(v).toHaveLength(1);
    expect(v[0].databases).toEqual(['pubmed', 'pmc']);
    expect(find(r, 'PUBMED_PROXIMITY_NOT_SUPPORTED')[0].databases).toEqual(['europe-pmc']);
  });

  it('no warning without a wildcard', () => {
    expect(find(validate('"stent thrombosis"[tiab:~3]', ['pubmed', 'pmc']), 'PROXIMITY_WITH_WILDCARD')).toHaveLength(0);
  });
});

// =========================================================================
// Europe PMC tilde proximity
// =========================================================================

describe('Tilde proximity "t1 t2"~N', () => {
  it('Europe PMC: clean, including ~0 and with a field prefix', () => {
    // Live: "stent thrombosis"~5 = 26,698; TITLE:"stent thrombosis"~5 = 2,053
    for (const q of ['"stent thrombosis"~5', '"stent thrombosis"~0', 'TITLE:"stent thrombosis"~5']) {
      expect(validate(q, ['europe-pmc']).violations, q).toHaveLength(0);
    }
  });

  it('every other dialect: TILDE_PROXIMITY_NOT_SUPPORTED error, never the PubMed-syntax error', () => {
    for (const db of ['pubmed', 'pmc', 'cochrane', 'clinicaltrials', 'google-scholar']) {
      const r = validate('"stent thrombosis"~5', [db]);
      const v = find(r, 'TILDE_PROXIMITY_NOT_SUPPORTED');
      expect(v, db).toHaveLength(1);
      expect(v[0].severity).toBe('error');
      expect(find(r, 'PUBMED_PROXIMITY_NOT_SUPPORTED'), db).toHaveLength(0);
    }
  });

  it('PubMed: suggestion rewrites to bracket proximity with the same distance', () => {
    // Live: PubMed reads "stent thrombosis"~5 as "stent thrombosis" AND 5[UID] = 0 hits
    const v = one('"stent thrombosis"~5', ['pubmed'], 'TILDE_PROXIMITY_NOT_SUPPORTED');
    expect(v.suggestion).toContain('"stent thrombosis"[tiab:~5]');
  });

  it('multi-database across all six: one card listing every database except Europe PMC', () => {
    const q = 'cancer AND "stent thrombosis"~5';
    const v = find(validate(q, ALL_DBS), 'TILDE_PROXIMITY_NOT_SUPPORTED');
    expect(v).toHaveLength(1);
    expect(v[0].databases).toEqual(['pubmed', 'pmc', 'cochrane', 'clinicaltrials', 'google-scholar']);
    expect(q.slice(v[0].start, v[0].end)).toBe('"stent thrombosis"~5');
  });
});

// =========================================================================
// Europe PMC wildcards and precedence
// =========================================================================

describe('Europe PMC wildcards', () => {
  it('? is unsupported and the message says it will not match variants', () => {
    // Live: BODY:wom?n = 137 hits vs 2M for BODY:women
    const v = one('wom?n', ['europe-pmc'], 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED');
    expect(v.severity).toBe('error');
    expect(v.message).toMatch(/will not match/);
  });

  it('left truncation stays an error', () => {
    // Live: BODY:*stent crashed the service (HTTP 503)
    expect(one('*stent', ['europe-pmc'], 'LEFT_TRUNCATION_NOT_SUPPORTED')?.severity).toBe('error');
  });
});

describe('Europe PMC precedence (Lucene)', () => {
  it('dialect declares lucene precedence', () => {
    expect(dialects['europe-pmc'].operatorPrecedence).toBe('lucene');
  });

  it('mixed AND/OR without parentheses: warning that results are unpredictable', () => {
    // Live: unparenthesised = 21,145; (a OR b) AND c = 40,225; a OR (b AND c) = 237,471
    const v = one('stent OR thrombosis AND restenosis', ['europe-pmc'], 'MIXED_BOOLEANS_NO_PARENS');
    expect(v.severity).toBe('warning');
    expect(v.message).toMatch(/unpredictable results in Europe PMC/);
  });

  it('no warning once parenthesised', () => {
    expect(one('(stent OR thrombosis) AND restenosis', ['europe-pmc'], 'MIXED_BOOLEANS_NO_PARENS')).toBeUndefined();
  });

  it('multi-database: Europe PMC gets its own card; PubMed and Cochrane share the generic one', () => {
    const vs = find(validate('stent OR thrombosis AND restenosis', ['pubmed', 'europe-pmc', 'cochrane']), 'MIXED_BOOLEANS_NO_PARENS');
    expect(vs).toHaveLength(2);
    expect(vs.find((v) => v.databases.includes('europe-pmc')).databases).toEqual(['europe-pmc']);
    expect(vs.find((v) => v.databases.includes('pubmed')).databases).toEqual(['pubmed', 'cochrane']);
  });
});

// =========================================================================
// ClinicalTrials.gov
// =========================================================================

describe('ClinicalTrials.gov wildcards', () => {
  it('* is a warning, never an error', () => {
    // Live: stent* = 6,889 (same as stent), sten* = 106
    const r = validate('sten*', ['clinicaltrials']);
    expect(r.violations.filter((v) => v.severity === 'error')).toHaveLength(0);
    expect(find(r, 'TRUNCATION_UNDOCUMENTED')).toHaveLength(1);
  });

  it('? stays unsupported (wom?n = 0 hits)', () => {
    const v = one('wom?n', ['clinicaltrials'], 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED');
    expect(v.severity).toBe('error');
    expect(v.message).toMatch(/no results/);
  });

  it('left truncation is still an error', () => {
    expect(one('*glycemia', ['clinicaltrials'], 'LEFT_TRUNCATION_NOT_SUPPORTED')).toBeTruthy();
  });
});

// =========================================================================
// Cochrane: one * per word
// =========================================================================

describe('MULTIPLE_WILDCARDS_IN_WORD (Cochrane)', () => {
  it('leuk*mia* is an error in Cochrane', () => {
    // Cochrane syntax guide: two or more * in one word are not allowed
    const v = one('leuk*mia*', ['cochrane'], 'MULTIPLE_WILDCARDS_IN_WORD');
    expect(v.severity).toBe('error');
    expect(v.start).toBe(0);
    expect(v.end).toBe(9);
  });

  it('*glycemi* (left + right) is also two wildcards', () => {
    expect(one('*glycemi*', ['cochrane'], 'MULTIPLE_WILDCARDS_IN_WORD')).toBeTruthy();
  });

  it('one * is fine, and ? may be combined with one *', () => {
    for (const q of ['leuk*mia', 'leuk*', '*glycemia', 'wom?n', 'wom?n*']) {
      expect(validate(q, ['cochrane']).violations, q).toHaveLength(0);
    }
  });

  it('is Cochrane-only: other databases report their own wildcard rules instead', () => {
    const r = validate('leuk*mia*', ['pubmed', 'cochrane', 'europe-pmc']);
    expect(find(r, 'MULTIPLE_WILDCARDS_IN_WORD').map((v) => v.databases)).toEqual([['cochrane']]);
    // Previously leuk*mia* tokenized as a plain TERM and slipped past the
    // internal-wildcard rule everywhere.
    expect(find(r, 'INTERNAL_WILDCARD_NOT_SUPPORTED').map((v) => v.databases)).toEqual([['pubmed', 'europe-pmc']]);
  });

  it('wom?n* outside Cochrane still reports the ? wildcard', () => {
    expect(one('wom?n*', ['pubmed'], 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED')).toBeTruthy();
  });
});
