/**
 * Cochrane Search Manager MeSH syntax: [mh Term], [mh ^"Multi Word"/AE].
 *
 * Source: https://www.cochranelibrary.com/search-manager-help
 * "MeSH searches can be entered directly in the Search Manager, and they must
 * be placed in square brackets, [ ], to be recognized."
 */

import { describe, it, expect } from 'vitest';
import { validate, tokenize, parse } from '../index.js';

const ALL_DBS = ['cochrane', 'pubmed', 'pmc', 'europe-pmc', 'google-scholar', 'clinicaltrials', 'embase'];
const NON_COCHRANE = ALL_DBS.filter((d) => d !== 'cochrane');

/** Compact token view: [type, value, start, end]. */
const tok = (q) => tokenize(q).map((t) => [t.type, t.value, t.start, t.end]);

const rulesFor = (result, db) =>
  result.violations.filter((v) => v.databases.includes(db)).map((v) => v.rule);

describe('Cochrane MeSH tokenizer', () => {
  const single = [
    ['[mh Stents]'],
    ['[mh ^Stents]'],
    ['[mh "Drug-Eluting Stents"]'],
    ['[mh ^"Drug-Eluting Stents"]'],
    ['[mh Stents/AE]'],
    ['[mh Stents/AE,CO]'],
    ['[mh ^Stents/AE]'],
    ['[mh "Drug-Eluting Stents"/AE]'],
    ['[mh ^"Drug-Eluting Stents"/AE,CO]'],
    ['[MH Stents]'],
    ['[Mh "Drug-Eluting Stents"]'],
    ['[mh Stents ]'],
    ['[mh  Stents]'],
  ];

  it.each(single)('%s is one COCHRANE_MESH token spanning the whole string', (q) => {
    expect(tok(q)).toEqual([['COCHRANE_MESH', q, 0, q.length]]);
  });

  it('two MeSH terms joined by OR', () => {
    const q = '[mh Stents] OR [mh ^"Drug-Eluting Stents"]';
    expect(tok(q)).toEqual([
      ['COCHRANE_MESH', '[mh Stents]', 0, 11],
      ['OPERATOR_OR', 'OR', 12, 14],
      ['COCHRANE_MESH', '[mh ^"Drug-Eluting Stents"]', 15, 42],
    ]);
  });

  it('MeSH with subheadings inside a group with colon field codes', () => {
    const q = '([mh Stents/AE] OR (stent thrombosis):ti,ab) AND #1';
    expect(tok(q)).toEqual([
      ['PAREN_OPEN', '(', 0, 1],
      ['COCHRANE_MESH', '[mh Stents/AE]', 1, 15],
      ['OPERATOR_OR', 'OR', 16, 18],
      ['PAREN_OPEN', '(', 19, 20],
      ['TERM', 'stent', 20, 25],
      ['TERM', 'thrombosis', 26, 36],
      ['PAREN_CLOSE', ')', 36, 37],
      ['COLON_FIELD_TAG', ':ti,ab', 37, 43],
      ['PAREN_CLOSE', ')', 43, 44],
      ['OPERATOR_AND', 'AND', 45, 48],
      ['HISTORY_REF', '#1', 49, 51],
    ]);
  });

  it('mixed Cochrane MeSH and PubMed tags in one string', () => {
    const q = '[mh Stents] OR "Stents"[mh] OR stent[tiab] OR "stent graft"[tiab:~3] OR stents[mh:noexp]';
    expect(tok(q)).toEqual([
      ['COCHRANE_MESH', '[mh Stents]', 0, 11],
      ['OPERATOR_OR', 'OR', 12, 14],
      ['PHRASE', '"Stents"', 15, 23],
      ['BRACKET_FIELD_TAG', '[mh]', 23, 27],
      ['OPERATOR_OR', 'OR', 28, 30],
      ['TERM', 'stent', 31, 36],
      ['BRACKET_FIELD_TAG', '[tiab]', 36, 42],
      ['OPERATOR_OR', 'OR', 43, 45],
      ['PROXIMITY', '"stent graft"[tiab:~3]', 46, 68],
      ['OPERATOR_OR', 'OR', 69, 71],
      ['TERM', 'stents', 72, 78],
      ['BRACKET_FIELD_TAG', '[mh:noexp]', 78, 88],
    ]);
  });

  it('does not accept [mesh ...] (no evidence Cochrane supports it)', () => {
    expect(tokenize('[mesh Stents]').some((t) => t.type === 'COCHRANE_MESH')).toBe(false);
  });

  it('does not swallow a following term after the closing bracket', () => {
    expect(tok('[mh Stents]thrombosis')).toEqual([
      ['COCHRANE_MESH', '[mh Stents]', 0, 11],
      ['TERM', 'thrombosis', 11, 21],
    ]);
  });

  it('an unclosed quoted descriptor is not a COCHRANE_MESH token', () => {
    expect(tokenize('[mh "Drug-Eluting Stents]').some((t) => t.type === 'COCHRANE_MESH')).toBe(false);
    expect(validate('[mh "Drug-Eluting Stents]', ['cochrane']).structurallyComplete).toBe(false);
  });
});

describe('PubMed bracket tags tokenize exactly as before (regression)', () => {
  const cases = [
    ['stents[mh]', [['TERM', 'stents', 0, 6], ['BRACKET_FIELD_TAG', '[mh]', 6, 10]]],
    ['"Stents"[mh]', [['PHRASE', '"Stents"', 0, 8], ['BRACKET_FIELD_TAG', '[mh]', 8, 12]]],
    ['stents[mh:noexp]', [['TERM', 'stents', 0, 6], ['BRACKET_FIELD_TAG', '[mh:noexp]', 6, 16]]],
    ['"Stents"[mh:noexp]', [['PHRASE', '"Stents"', 0, 8], ['BRACKET_FIELD_TAG', '[mh:noexp]', 8, 18]]],
    ['"stent thrombosis"[tiab:~3]', [['PROXIMITY', '"stent thrombosis"[tiab:~3]', 0, 27]]],
    ['stents[mesh]', [['TERM', 'stents', 0, 6], ['BRACKET_FIELD_TAG', '[mesh]', 6, 12]]],
    ['stents[MeSH Terms]', [['TERM', 'stents', 0, 6], ['BRACKET_FIELD_TAG', '[MeSH Terms]', 6, 18]]],
    ['stents[MeSH Major Topic]', [['TERM', 'stents', 0, 6], ['BRACKET_FIELD_TAG', '[MeSH Major Topic]', 6, 24]]],
    ['stent [mh]', [['TERM', 'stent', 0, 5], ['BRACKET_FIELD_TAG', '[mh]', 6, 10]]],
  ];

  it.each(cases)('%s', (q, expected) => {
    expect(tok(q)).toEqual(expected);
  });

  it('PubMed [mh], [mh:noexp] and [tiab:~3] stay clean in PubMed', () => {
    for (const q of ['stents[mh]', '"Stents"[mh]', 'stents[mh:noexp]', '"stent thrombosis"[tiab:~3]']) {
      expect(validate(q, ['pubmed']).violations, q).toEqual([]);
    }
  });
});

describe('Cochrane MeSH structural completeness', () => {
  const complete = [
    '[mh Stents]',
    '[mh A] OR [mh B]',
    '[mh Stents] OR [mh ^"Drug-Eluting Stents"]',
    '([mh A] OR stent*:ti,ab) AND x',
    '([mh Stents/AE] OR (stent thrombosis):ti,ab) AND #1',
    'NOT [mh Stents]',
    '[mh Stents] [mh Thrombosis]',
    '[mh Stents] NEAR/3 thrombosis',
  ];

  it.each(complete)('%s is structurally complete', (q) => {
    const { errors, structurallyComplete } = parse(tokenize(q), q);
    expect(errors.filter((e) => e.severity === 'error')).toEqual([]);
    expect(structurallyComplete).toBe(true);
  });

  it('[mh A] OR [mh B] parses to an OR of two operands', () => {
    const q = '[mh A] OR [mh B]';
    const { ast } = parse(tokenize(q), q);
    expect(ast.type).toBe('BinaryExpression');
    expect(ast.operator).toBe('OR');
    expect(ast.left.value).toBe('[mh A]');
    expect(ast.right.value).toBe('[mh B]');
  });

  it('adjacent MeSH terms form an implicit AND', () => {
    const q = '[mh Stents] [mh Thrombosis]';
    const { ast } = parse(tokenize(q), q);
    expect(ast.type).toBe('BinaryExpression');
    expect(ast.operator).toBe('AND');
  });

  it('a trailing operator after MeSH is still caught', () => {
    expect(validate('[mh Stents] OR', ['cochrane']).violations.map((v) => v.rule)).toContain('TRAILING_OPERATOR');
  });
});

describe('Cochrane MeSH per-dialect verdicts', () => {
  const forms = [
    '[mh Stents]',
    '[mh ^Stents]',
    '[mh "Drug-Eluting Stents"]',
    '[mh ^"Drug-Eluting Stents"]',
    '[mh Stents/AE]',
    '[mh Stents/AE,CO]',
  ];

  it.each(forms)('%s is clean in Cochrane', (q) => {
    expect(validate(q, ['cochrane']).violations).toEqual([]);
  });

  it('the bug report query is clean in Cochrane', () => {
    const r = validate('[mh Stents] OR [mh ^"Drug-Eluting Stents"]', ['cochrane']);
    expect(r.structurallyComplete).toBe(true);
    expect(r.violations).toEqual([]);
  });

  it('[mh Stents] is no longer reported as a PubMed field tag in Cochrane', () => {
    const rules = validate('[mh Stents]', ['cochrane']).violations.map((v) => v.rule);
    expect(rules).not.toContain('BRACKET_FIELD_TAG_NOT_SUPPORTED');
  });

  it('validating against every database at once: one grouped error for all but Cochrane', () => {
    const q = '[mh Stents] OR [mh ^"Drug-Eluting Stents"]';
    const r = validate(q, ALL_DBS);
    expect(r.structurallyComplete).toBe(true);
    expect(rulesFor(r, 'cochrane')).toEqual([]);

    const mesh = r.violations.filter((v) => v.rule === 'COCHRANE_MESH_NOT_SUPPORTED');
    expect(mesh).toHaveLength(2);
    expect(mesh.map((v) => [v.start, v.end])).toEqual([[0, 11], [15, 42]]);
    for (const v of mesh) {
      expect(v.severity).toBe('error');
      // The embase alias reports the concrete platform it resolved to
      // (feat/ovid-embase-dialects), e.g. embase-com.
      const resolved = NON_COCHRANE.map((d) => r.detectedPlatforms?.[d] ?? d);
      expect(v.databases.sort()).toEqual(resolved.sort());
      expect(v.message).toMatch(/Cochrane Library MeSH syntax/);
    }
    for (const alias of NON_COCHRANE) {
      const db = r.detectedPlatforms?.[alias] ?? alias;
      expect(rulesFor(r, db)).toEqual(['COCHRANE_MESH_NOT_SUPPORTED', 'COCHRANE_MESH_NOT_SUPPORTED']);
    }
  });

  it.each(NON_COCHRANE)('%s rejects [mh Stents] with COCHRANE_MESH_NOT_SUPPORTED only', (db) => {
    const r = validate('[mh Stents]', [db]);
    expect(r.violations.map((v) => v.rule)).toEqual(['COCHRANE_MESH_NOT_SUPPORTED']);
  });

  it('suggestion names each database\'s equivalent', () => {
    const [v] = validate('[mh "Drug-Eluting Stents"]', ['pubmed']).violations;
    expect(v.suggestion).toContain('PubMed/PMC: "Drug-Eluting Stents"[mh]');
    expect(v.suggestion).toContain('Europe PMC: MESH:"Drug-Eluting Stents"');
    expect(v.suggestion).toMatch(/Google Scholar and ClinicalTrials\.gov have no MeSH/);
  });

  it('^ (do not explode) suggests [mh:noexp] for PubMed/PMC', () => {
    const [v] = validate('[mh ^"Drug-Eluting Stents"]', ['pmc']).violations;
    expect(v.suggestion).toContain('"Drug-Eluting Stents"[mh:noexp]');
  });

  it('subheadings: suggestion uses the descriptor and flags the subheading', () => {
    const [v] = validate('[mh Stents/AE,CO]', ['europe-pmc']).violations;
    expect(v.suggestion).toContain('MESH:"Stents"');
    expect(v.suggestion).toMatch(/subheading/);
  });
});

describe('PubMed-style MeSH in Cochrane keeps erroring, with a Cochrane suggestion', () => {
  it('"Stents"[mh] errors in Cochrane and suggests [mh "Stents"]', () => {
    const r = validate('"Stents"[mh]', ['cochrane']);
    expect(r.violations).toHaveLength(1);
    const [v] = r.violations;
    expect(v.rule).toBe('BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(v.severity).toBe('error');
    expect(v.suggestion).toBe('In Cochrane, put the MeSH descriptor inside square brackets: [mh "Stents"]');
  });

  it('stents[mh:noexp] suggests [mh ^"stents"]', () => {
    const [v] = validate('stents[mh:noexp]', ['cochrane']).violations;
    expect(v.rule).toBe('BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(v.suggestion).toContain('[mh ^"stents"]');
  });

  it('suggestion keeps every word of an unquoted multi-word heading', () => {
    const [v] = validate('stent AND hip arthroplasty[mh]', ['cochrane']).violations;
    expect(v.suggestion).toContain('[mh "hip arthroplasty"]');
  });

  it('suggestion survives merging when Cochrane is not the first database', () => {
    const r = validate('"Stents"[mh]', ['europe-pmc', 'cochrane']);
    const v = r.violations.find((x) => x.rule === 'BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(v.databases).toEqual(['europe-pmc', 'cochrane']);
    expect(v.suggestion).toContain('[mh "Stents"]');
  });

  it('"Stents"[mh] is clean in PubMed and PMC, errors elsewhere', () => {
    const r = validate('"Stents"[mh]', ALL_DBS);
    expect(rulesFor(r, 'pubmed')).toEqual([]);
    expect(rulesFor(r, 'pmc')).toEqual([]);
    for (const alias of ['cochrane', 'europe-pmc', 'google-scholar', 'clinicaltrials', 'embase']) {
      const db = r.detectedPlatforms?.[alias] ?? alias;
      expect(rulesFor(r, db), db).toContain('BRACKET_FIELD_TAG_NOT_SUPPORTED');
    }
  });

  it('non-MeSH bracket tags in Cochrane get no MeSH suggestion', () => {
    const [v] = validate('stent[tiab]', ['cochrane']).violations;
    expect(v.rule).toBe('BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(v.suggestion).toBeUndefined();
  });
});
