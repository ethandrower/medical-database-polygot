/**
 * Ovid MEDLINE, Embase on Ovid and Embase.com.
 *
 *   - Ovid tokenizer mode: token types and positions for every construct
 *   - Embase.com tokenizer mode
 *   - Published multi-line strategies validate clean
 *   - Multi-line semantics (each line is a set; references must point back)
 *   - Invalid input, by exact rule id
 *   - The `embase` auto-detect alias, in both directions
 *   - Mixed validation (embase-ovid + pubmed + cochrane) with correct attribution
 *   - Regression: the default tokenizer and the six default dialects are unchanged
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { validate, tokenize, getAvailableDialects, getDialect, detectEmbasePlatform } from '../index.js';
import {
  CD013508_MEDLINE_OVID, CD013508_EMBASE_OVID, CD013508_MEDLINE_OVID_LINES,
  EHJ_MEDLINE_OVID, EHJ_EMBASE_COM,
} from './fixtures/published-strategies.js';
import { CORPUS, DEFAULT_DIALECTS } from './fixtures/default-mode-corpus.js';

const ovid = (q) => tokenize(q, { mode: 'ovid' });
const ecom = (q) => tokenize(q, { mode: 'embase-com' });
/** [type, value, start, end] for compact assertions. */
const tv = (tokens) => tokens.map((t) => [t.type, t.value, t.start, t.end]);
const rules = (result) => result.violations.map((v) => v.rule);
const find = (result, rule) => result.violations.find((v) => v.rule === rule);
const errors = (result) => result.violations.filter((v) => v.severity === 'error');

// =========================================================================
// Ovid tokenizer
// =========================================================================

describe('Ovid tokenizer: field suffixes', () => {
  it('term + single field', () => {
    expect(tv(ovid('stent.ti.'))).toEqual([
      ['TERM', 'stent', 0, 5],
      ['DOT_FIELD_TAG', '.ti.', 5, 9],
    ]);
  });

  it('comma list of fields, fields exposed lower-case', () => {
    const t = ovid('stent.TI,AB,kf.');
    expect(t[1]).toMatchObject({ type: 'DOT_FIELD_TAG', value: '.TI,AB,kf.', start: 5, end: 15 });
    expect(t[1].meta.fields).toEqual(['ti', 'ab', 'kf']);
  });

  it('closing dot is optional (.tw, .mp)', () => {
    expect(tv(ovid('stent.tw or graft.mp'))).toEqual([
      ['TERM', 'stent', 0, 5],
      ['DOT_FIELD_TAG', '.tw', 5, 8],
      ['OPERATOR_OR', 'or', 9, 11],
      ['TERM', 'graft', 12, 17],
      ['DOT_FIELD_TAG', '.mp', 17, 20],
    ]);
  });

  it('on a phrase and on a parenthesised group', () => {
    expect(tv(ovid('"stent thrombosis".ti,ab.'))).toEqual([
      ['PHRASE', '"stent thrombosis"', 0, 18],
      ['DOT_FIELD_TAG', '.ti,ab.', 18, 25],
    ]);
    expect(tv(ovid('(stent* adj3 thromb*).ti,ab.'))).toEqual([
      ['PAREN_OPEN', '(', 0, 1],
      ['WILDCARD_RIGHT', 'stent*', 1, 7],
      ['OPERATOR_ADJ', 'adj3', 8, 12],
      ['WILDCARD_RIGHT', 'thromb*', 13, 20],
      ['PAREN_CLOSE', ')', 20, 21],
      ['DOT_FIELD_TAG', '.ti,ab.', 21, 28],
    ]);
  });

  it('after a truncated term', () => {
    expect(tv(ovid('random$.tw.'))).toEqual([
      ['WILDCARD_RIGHT', 'random$', 0, 7],
      ['DOT_FIELD_TAG', '.tw.', 7, 11],
    ]);
  });

  it.each(['ti', 'ab', 'tw', 'mp', 'af', 'kw', 'kf', 'sh', 'hw', 'fs', 'pt', 'lg', 'jn', 'au', 'ot', 'rn', 'dq', 'tx'])(
    'tokenizes .%s.', (code) => {
      const t = ovid(`stent.${code}.`);
      expect(t).toHaveLength(2);
      expect(t[1]).toMatchObject({ type: 'DOT_FIELD_TAG', start: 5, end: 9 });
      expect(t[1].meta.fields).toEqual([code]);
    });

  it('multi-word phrase without quotes keeps each word as a term before the suffix', () => {
    expect(tv(ovid('clinical trials as topic.sh.'))).toEqual([
      ['TERM', 'clinical', 0, 8],
      ['TERM', 'trials', 9, 15],
      ['TERM', 'as', 16, 18],
      ['TERM', 'topic', 19, 24],
      ['DOT_FIELD_TAG', '.sh.', 24, 28],
    ]);
  });

  it('floating subheading: mo.fs', () => {
    expect(tv(ovid('mo.fs'))).toEqual([
      ['TERM', 'mo', 0, 2],
      ['DOT_FIELD_TAG', '.fs', 2, 5],
    ]);
  });

  it('frequency qualifier after a suffix', () => {
    const t = ovid('stent.ti,ab. /freq=3');
    expect(tv(t)).toEqual([
      ['TERM', 'stent', 0, 5],
      ['DOT_FIELD_TAG', '.ti,ab.', 5, 12],
      ['FREQUENCY', '/freq=3', 13, 20],
    ]);
    expect(t[2].meta.freq).toBe(3);
  });

  it('a suffix after a space is marked detached', () => {
    const t = ovid('stent .ti.');
    expect(t[1]).toMatchObject({ type: 'DOT_FIELD_TAG', start: 6, end: 10 });
    expect(t[1].meta.detached).toBe(true);
    expect(ovid('stent.ti.')[1].meta.detached).toBeUndefined();
  });
});

describe('Ovid tokenizer: subject headings', () => {
  it('exp Stents/', () => {
    const [h] = ovid('exp Stents/');
    expect(h).toMatchObject({ type: 'SUBJECT_HEADING', value: 'exp Stents/', start: 0, end: 11 });
    expect(h.meta).toMatchObject({ heading: 'Stents', exploded: true, focus: false, subheadings: [] });
  });

  it('Stents/ (no explode)', () => {
    const [h] = ovid('Stents/');
    expect(h).toMatchObject({ type: 'SUBJECT_HEADING', start: 0, end: 7 });
    expect(h.meta).toMatchObject({ exploded: false, focus: false });
  });

  it('*Stents/ (focus) and exp *Stents/', () => {
    expect(ovid('*Stents/')[0].meta).toMatchObject({ heading: 'Stents', focus: true, exploded: false });
    expect(ovid('exp *Stents/')[0].meta).toMatchObject({ heading: 'Stents', focus: true, exploded: true });
  });

  it('subheadings: Stents/co and Stents/ae,co', () => {
    expect(ovid('Stents/co')[0]).toMatchObject({ value: 'Stents/co', end: 9 });
    expect(ovid('Stents/co')[0].meta.subheadings).toEqual(['co']);
    expect(ovid('exp Stents/AE,co')[0].meta.subheadings).toEqual(['ae', 'co']);
  });

  it('multi-word headings without quotes, with hyphens and commas', () => {
    expect(ovid('exp Drug-Eluting Stents/')[0].meta.heading).toBe('Drug-Eluting Stents');
    expect(tv(ovid('Heart Bypass, Left/ or Heart Bypass, Right/'))).toEqual([
      ['SUBJECT_HEADING', 'Heart Bypass, Left/', 0, 19],
      ['OPERATOR_OR', 'or', 20, 22],
      ['SUBJECT_HEADING', 'Heart Bypass, Right/', 23, 43],
    ]);
  });

  it('a heading does not swallow a preceding operator or term', () => {
    expect(tv(ovid('stent* or Stents/'))).toEqual([
      ['WILDCARD_RIGHT', 'stent*', 0, 6],
      ['OPERATOR_OR', 'or', 7, 9],
      ['SUBJECT_HEADING', 'Stents/', 10, 17],
    ]);
    expect(tv(ovid('exp animals/ not humans.sh.'))).toEqual([
      ['SUBJECT_HEADING', 'exp animals/', 0, 12],
      ['OPERATOR_NOT', 'not', 13, 16],
      ['TERM', 'humans', 17, 23],
      ['DOT_FIELD_TAG', '.sh.', 23, 27],
    ]);
  });

  it('headings inside parentheses', () => {
    expect(tv(ovid('(animal/ or nonhuman/) not human/')).map((t) => t[0])).toEqual([
      'PAREN_OPEN', 'SUBJECT_HEADING', 'OPERATOR_OR', 'SUBJECT_HEADING', 'PAREN_CLOSE', 'OPERATOR_NOT', 'SUBJECT_HEADING',
    ]);
  });

  it('quoted heading: "Popliteal Artery"/ and exp \'Stents\'/', () => {
    expect(ovid('"Popliteal Artery"/')[0].meta).toMatchObject({ heading: 'Popliteal Artery', quote: '"' });
    expect(ovid("exp 'Stents'/")[0].meta).toMatchObject({ heading: 'Stents', quote: "'", exploded: true });
    expect(ovid('‘Stents’/')[0].meta.quote).toBe('curly');
  });

  it("Embase.com heading syntax is recognised as such: 'stent'/exp", () => {
    const [h] = ovid("'stent'/exp");
    expect(h).toMatchObject({ type: 'SUBJECT_HEADING', value: "'stent'/exp", start: 0, end: 11 });
    expect(h.meta).toMatchObject({ platform: 'embase-com', suffix: 'exp' });
  });
});

describe('Ovid tokenizer: truncation and wildcards', () => {
  it.each([
    ['stent*', 'WILDCARD_RIGHT'],
    ['stent$', 'WILDCARD_RIGHT'],
    ['stent$2', 'WILDCARD_RIGHT'],
    ['gene*1', 'WILDCARD_RIGHT'],
    ['wom#n', 'WILDCARD_SINGLE'],
    ['tumo#r', 'WILDCARD_SINGLE'],
    ['p?ediatric', 'WILDCARD_SINGLE'],
    ['disease?', 'WILDCARD_SINGLE'],
    ['*stent', 'WILDCARD_LEFT'],
    ['$stent', 'WILDCARD_LEFT'],
    ['sul*ur', 'WILDCARD_INTERNAL'],
    ['p?ediatric*', 'WILDCARD_INTERNAL'],
    ['stent', 'TERM'],
    ['psycho-educat*', 'WILDCARD_RIGHT'],
  ])('%s → %s', (value, type) => {
    expect(tv(ovid(value))).toEqual([[type, value, 0, value.length]]);
  });
});

describe('Ovid tokenizer: operators', () => {
  it('adjN, ADJ, adj (case-insensitive) with distance', () => {
    const t = ovid('a adj3 b ADJ5 c adj d Adj1 e');
    const adj = t.filter((x) => x.type === 'OPERATOR_ADJ');
    expect(adj.map((x) => [x.value, x.start, x.meta.distance])).toEqual([
      ['adj3', 2, 3], ['ADJ5', 9, 5], ['adj', 16, 1], ['Adj1', 22, 1],
    ]);
  });

  it('adjacent / adjuvant are terms, not operators', () => {
    expect(ovid('adjacent adjuvant').map((t) => t.type)).toEqual(['TERM', 'TERM']);
  });

  it('and / or / not in any case', () => {
    expect(ovid('a and b OR c Not d').map((t) => t.type)).toEqual([
      'TERM', 'OPERATOR_AND', 'TERM', 'OPERATOR_OR', 'TERM', 'OPERATOR_NOT', 'TERM',
    ]);
  });

  it('quoted operator is a phrase: "or"', () => {
    expect(tv(ovid('"or".ti.'))).toEqual([['PHRASE', '"or"', 0, 4], ['DOT_FIELD_TAG', '.ti.', 4, 8]]);
  });

  it('other platforms\' syntax is tokenized so it can be flagged', () => {
    expect(tv(ovid('#1 or a NEAR/3 b'))).toEqual([
      ['HISTORY_REF', '#1', 0, 2],
      ['OPERATOR_OR', 'or', 3, 5],
      ['TERM', 'a', 6, 7],
      ['OPERATOR_NEAR', 'NEAR/3', 8, 14],
      ['TERM', 'b', 15, 16],
    ]);
    expect(ovid('stent[ti]')[1]).toMatchObject({ type: 'BRACKET_FIELD_TAG', value: '[ti]', start: 5, end: 9 });
    expect(ovid('(stent):ti,ab')[3]).toMatchObject({ type: 'COLON_FIELD_TAG', value: ':ti,ab', start: 7, end: 13 });
  });
});

describe('Ovid tokenizer: lines, set references and commands', () => {
  it('bare numbers are set references', () => {
    const t = ovid('1\n2\n1 or 2');
    expect(tv(t).slice(2)).toEqual([
      ['SET_REF', '1', 4, 5],
      ['OPERATOR_OR', 'or', 6, 8],
      ['SET_REF', '2', 9, 10],
    ]);
    expect(t.map((x) => x.line)).toEqual([1, 2, 3, 3, 3]);
  });

  it('or/1-5 and and/3,4 combine syntax', () => {
    const [c] = ovid('or/1-5');
    expect(c).toMatchObject({ type: 'COMBINE', value: 'or/1-5', start: 0, end: 6 });
    expect(c.meta).toEqual({ operator: 'OR', ranges: [[1, 5]] });
    expect(ovid('and/3,4')[0].meta).toEqual({ operator: 'AND', ranges: [[3, 3], [4, 4]] });
    expect(ovid('OR/1-3,5')[0].meta.ranges).toEqual([[1, 3], [5, 5]]);
  });

  it('limit N to ...', () => {
    expect(tv(ovid('limit 5 to english language'))).toEqual([
      ['OVID_COMMAND', 'limit', 0, 5],
      ['SET_REF', '5', 6, 7],
      ['OVID_LIMIT_SPEC', 'to english language', 8, 27],
    ]);
    expect(ovid('limit 80 to yr="2009-2022"')[2].value).toBe('to yr="2009-2022"');
  });

  it('remove duplicates from N', () => {
    expect(tv(ovid('remove duplicates from 6'))).toEqual([
      ['OVID_COMMAND', 'remove duplicates from', 0, 22],
      ['SET_REF', '6', 23, 24],
    ]);
  });

  it('a leading number equal to the line number is a label (1 / 2. / 3))', () => {
    const t = ovid('1 exp Stents/\n2. stent*.tw.\n3) 1 or 2');
    expect(t.filter((x) => x.type === 'LINE_LABEL').map((x) => [x.value, x.start, x.line])).toEqual([
      ['1', 0, 1], ['2.', 14, 2], ['3)', 28, 3],
    ]);
    expect(t.filter((x) => x.type === 'SET_REF').map((x) => x.value)).toEqual(['1', '2']);
  });

  it('a leading number followed by an operator is a set reference, not a label', () => {
    expect(ovid('1 or 2')[0]).toMatchObject({ type: 'SET_REF', line: 1 });
  });

  it('blank lines are skipped and do not count as sets; CRLF works', () => {
    const t = ovid('stent*.tw.\r\n\r\n\nexp Stents/\r\n1 or 2');
    expect(t.find((x) => x.type === 'SUBJECT_HEADING')).toMatchObject({ line: 2, start: 15, end: 26 });
    expect(t.filter((x) => x.type === 'SET_REF').map((x) => x.line)).toEqual([3, 3]);
  });

  it('numbers next to words are part of a phrase, not set references', () => {
    expect(ovid('(type 2 diabetes).tw.').map((t) => t.type)).toEqual([
      'PAREN_OPEN', 'TERM', 'TERM', 'TERM', 'PAREN_CLOSE', 'DOT_FIELD_TAG',
    ]);
    expect(ovid('covid 19.tw.').map((t) => t.type)).toEqual(['TERM', 'TERM', 'DOT_FIELD_TAG']);
    expect(ovid('2019.yr.').map((t) => t.type)).toEqual(['TERM', 'DOT_FIELD_TAG']);
  });

  it('[mp=...] history annotation', () => {
    expect(ovid('stent.mp. [mp=title, abstract]')[2]).toMatchObject({ type: 'OVID_ANNOTATION', start: 10, end: 30 });
  });
});

describe('Tokenizer modes', () => {
  it('default mode is the default', () => {
    for (const q of CORPUS) expect(tokenize(q, { mode: 'default' })).toEqual(tokenize(q));
  });

  it('unknown mode throws', () => {
    expect(() => tokenize('x', { mode: 'nope' })).toThrow(/Unknown tokenizer mode/);
  });
});

// =========================================================================
// Embase.com tokenizer
// =========================================================================

describe('Embase.com tokenizer', () => {
  it("'quoted phrase'/exp", () => {
    const t = ecom("'stent thrombosis'/exp");
    expect(tv(t)).toEqual([
      ['PHRASE', "'stent thrombosis'", 0, 18],
      ['EMTREE_SUFFIX', '/exp', 18, 22],
    ]);
    expect(t[1].meta.suffix).toBe('exp');
  });

  it('/de and /mj', () => {
    expect(ecom("'stent'/de")[1].meta.suffix).toBe('de');
    expect(ecom("'stent'/mj")[1].meta.suffix).toBe('mj');
  });

  it(':ti,ab,kw after a group and after a phrase', () => {
    expect(tv(ecom('(stent* NEAR/3 thromb*):ti,ab,kw'))).toEqual([
      ['PAREN_OPEN', '(', 0, 1],
      ['WILDCARD_RIGHT', 'stent*', 1, 7],
      ['OPERATOR_NEAR', 'NEAR/3', 8, 14],
      ['WILDCARD_RIGHT', 'thromb*', 15, 22],
      ['PAREN_CLOSE', ')', 22, 23],
      ['COLON_FIELD_TAG', ':ti,ab,kw', 23, 32],
    ]);
    expect(ecom("'drug eluting stent':ti")[1]).toMatchObject({ type: 'COLON_FIELD_TAG', value: ':ti', start: 20 });
    expect(ecom('stent*:ab')[1]).toMatchObject({ type: 'COLON_FIELD_TAG', start: 6 });
  });

  it('NEXT/n and lower-case near/n', () => {
    expect(ecom('a NEXT/2 b')[1]).toMatchObject({ type: 'OPERATOR_NEXT', value: 'NEXT/2', start: 2, end: 8 });
    expect(ecom('a near/4 b')[1]).toMatchObject({ type: 'OPERATOR_NEAR', value: 'near/4' });
  });

  it('[english]/lim', () => {
    expect(ecom('stent AND [english]/lim')[2]).toMatchObject({ type: 'LIMIT_TAG', value: '[english]/lim', start: 10, end: 23 });
  });

  it('$ wildcard', () => {
    expect(tv(ecom('group$'))).toEqual([['WILDCARD_SINGLE', 'group$', 0, 6]]);
  });

  it("an apostrophe inside a word does not open a phrase: alzheimer's", () => {
    expect(ecom("alzheimer's OR dementia").map((t) => t.type)).not.toContain('PHRASE');
  });

  it('Ovid syntax is tokenized so it can be flagged', () => {
    expect(ecom('stent.ti,ab.')[1]).toMatchObject({ type: 'DOT_FIELD_TAG', start: 5, end: 12 });
    expect(ecom('a adj3 b')[1]).toMatchObject({ type: 'OPERATOR_ADJ', value: 'adj3' });
    expect(ecom('exp Stents/')[2]).toMatchObject({ type: 'EMTREE_SUFFIX', value: '/', start: 10 });
  });
});

// =========================================================================
// Valid real-world strategies
// =========================================================================

describe('Published strategies validate clean', () => {
  it('Cochrane CD013508 MEDLINE (Ovid), 81 lines, as medline-ovid', () => {
    expect(CD013508_MEDLINE_OVID_LINES).toHaveLength(81);
    const r = validate(CD013508_MEDLINE_OVID, ['medline-ovid']);
    expect(r.violations).toEqual([]);
    expect(r.structurallyComplete).toBe(true);
  });

  it('Cochrane CD013508 Embase (Ovid), 89 lines, as embase-ovid', () => {
    const r = validate(CD013508_EMBASE_OVID, ['embase-ovid']);
    expect(r.violations).toEqual([]);
  });

  it('the same strategies with their printed line numbers (labels) still validate clean', () => {
    const labelled = CD013508_MEDLINE_OVID_LINES.map((l, i) => `${i + 1} ${l}`).join('\n');
    expect(validate(labelled, ['medline-ovid']).violations).toEqual([]);
    const dotted = CD013508_MEDLINE_OVID_LINES.map((l, i) => `${i + 1}. ${l}`).join('\n');
    expect(validate(dotted, ['medline-ovid']).violations).toEqual([]);
  });

  it('Eur Heart J 2023 single-line Medline (Ovid) strategy as medline-ovid', () => {
    expect(validate(EHJ_MEDLINE_OVID, ['medline-ovid']).violations).toEqual([]);
  });

  it('Eur Heart J 2023 single-line Embase.com strategy as embase-com', () => {
    expect(validate(EHJ_EMBASE_COM, ['embase-com']).violations).toEqual([]);
  });

  it('a stent strategy using every supported Ovid construct', () => {
    const q = [
      'exp Stents/',
      'exp *Drug-Eluting Stents/ae,co',
      'Stents/co',
      '(stent* adj3 thromb*).ti,ab,kf.',
      '"stent thrombosis".ti,ab. /freq=2',
      '(wom#n or p?ediatric or tumo?r or stent$2).tw.',
      'stent$.mp.',
      'mo.fs.',
      'or/1-8',
      'randomized controlled trial.pt.',
      'exp animals/ not humans.sh.',
      '10 not 11',
      '9 and 12',
      'limit 13 to english language',
      'remove duplicates from 14',
    ].join('\n');
    expect(validate(q, ['medline-ovid']).violations).toEqual([]);
    expect(validate(q, ['embase-ovid']).violations).toEqual([]);
  });

  it('an Embase.com strategy using every supported construct', () => {
    const q = "('stent thrombosis'/exp OR 'drug eluting stent'/de OR 'stent'/mj OR (stent* NEAR/3 thromb*):ti,ab,kw OR " +
      "(stent* NEXT/2 occlu*):ti,ab OR sul*ur:ti OR sulf?nyl:ab OR group$:kw) AND #1 NOT [conference abstract]/lim";
    expect(validate(q, ['embase-com']).violations).toEqual([]);
  });
});

// =========================================================================
// Multi-line semantics
// =========================================================================

describe('Multi-line Ovid input', () => {
  it('a line can combine earlier lines', () => {
    expect(validate('stent*.tw.\nexp Stents/\n1 or 2', ['medline-ovid']).violations).toEqual([]);
  });

  it('a reference to a later line is an error at the reference', () => {
    const q = 'stent*.tw.\n1 or 3\nexp Stents/';
    const v = find(validate(q, ['medline-ovid']), 'OVID_SET_REF_UNDEFINED');
    expect(v).toMatchObject({ severity: 'error', databases: ['medline-ovid'] });
    expect(q.slice(v.start, v.end)).toBe('3');
    expect(v.message).toMatch(/Line 2 refers to set 3/);
  });

  it('a line referring to itself is an error', () => {
    const v = find(validate('stent*.tw.\n1 or 2', ['medline-ovid']), 'OVID_SET_REF_UNDEFINED');
    expect(v.message).toMatch(/set 2/);
  });

  it('1 or 2 on its own (single line) refers to sets that do not exist', () => {
    const r = validate('1 or 2', ['medline-ovid']);
    expect(rules(r).filter((x) => x === 'OVID_SET_REF_UNDEFINED')).toHaveLength(2);
  });

  it('set 0 does not exist', () => {
    expect(rules(validate('stent.ti.\n0 or 1', ['medline-ovid']))).toContain('OVID_SET_REF_UNDEFINED');
  });

  it('or/1-N reaching the current line is an error; reversed ranges are an error', () => {
    expect(rules(validate('a.ti.\nb.ti.\nor/1-3', ['medline-ovid']))).toContain('OVID_SET_REF_UNDEFINED');
    expect(rules(validate('a.ti.\nb.ti.\nor/2-1', ['medline-ovid']))).toContain('OVID_COMBINE_RANGE_INVALID');
    expect(validate('a.ti.\nb.ti.\nor/1-2', ['medline-ovid']).violations).toEqual([]);
  });

  it('limit and remove duplicates must reference an earlier line', () => {
    expect(rules(validate('stent.ti.\nlimit 3 to english language', ['medline-ovid']))).toContain('OVID_SET_REF_UNDEFINED');
    expect(rules(validate('stent.ti.\nremove duplicates from 2', ['medline-ovid']))).toContain('OVID_SET_REF_UNDEFINED');
  });

  it('blank lines do not shift set numbers', () => {
    expect(validate('stent.ti.\n\n\ngraft.ti.\n\n1 or 2', ['medline-ovid']).violations).toEqual([]);
  });

  it('structural errors are reported per line', () => {
    const r = validate('stent and\n(graft or', ['medline-ovid']);
    expect(rules(r)).toEqual(expect.arrayContaining(['TRAILING_OPERATOR', 'UNMATCHED_PAREN', 'TRAILING_OPERATOR']));
    expect(r.structurallyComplete).toBe(false);
  });
});

// =========================================================================
// Invalid input, by exact rule id
// =========================================================================

describe('Ovid invalid input', () => {
  const db = ['medline-ovid'];

  it('OVID_FULL_TEXT_FIELD for .tx., with the exact message', () => {
    for (const id of ['medline-ovid', 'embase-ovid']) {
      const v = find(validate('stent.tx.', [id]), 'OVID_FULL_TEXT_FIELD');
      expect(v).toMatchObject({ severity: 'error', start: 5, end: 9, databases: [id] });
      expect(v.message).toBe('Ovid MEDLINE/Embase have no full-text field; .tx. only works in Ovid full-text journal collections');
    }
  });

  it('OVID_UNKNOWN_FIELD for an unknown suffix', () => {
    expect(find(validate('stent.zz.', db), 'OVID_UNKNOWN_FIELD')).toMatchObject({ severity: 'error', start: 5, end: 9 });
    expect(rules(validate('stent.ti,zz.', db))).toEqual(['OVID_UNKNOWN_FIELD']);
  });

  it('per-database fields: .kw. .dq. .tn. .dv. are Embase-only, .nm. is MEDLINE-only, .kf. is both', () => {
    for (const code of ['kw', 'dq', 'tn', 'dv']) {
      expect(rules(validate(`stent.${code}.`, ['medline-ovid']))).toEqual(['OVID_FIELD_NOT_IN_DATABASE']);
      expect(validate(`stent.${code}.`, ['embase-ovid']).violations).toEqual([]);
    }
    expect(rules(validate('stent.nm.', ['embase-ovid']))).toEqual(['OVID_FIELD_NOT_IN_DATABASE']);
    expect(validate('stent.nm.', ['medline-ovid']).violations).toEqual([]);
    expect(validate('stent.kf.', ['medline-ovid', 'embase-ovid']).violations).toEqual([]);
  });

  it('wrong-database violations name only the database that rejects the field', () => {
    const r = validate('stent.kw.', ['medline-ovid', 'embase-ovid']);
    expect(r.violations).toHaveLength(1);
    expect(r.violations[0].databases).toEqual(['medline-ovid']);
  });

  it('LEFT_TRUNCATION_NOT_SUPPORTED for *stent', () => {
    expect(find(validate('*stent.ti.', db), 'LEFT_TRUNCATION_NOT_SUPPORTED')).toMatchObject({ start: 0, end: 6 });
  });

  it('OVID_INTERNAL_TRUNCATION for sul*ur', () => {
    expect(rules(validate('sul*ur.ti.', db))).toEqual(['OVID_INTERNAL_TRUNCATION']);
  });

  it('OVID_MIXED_WILDCARDS warning for p?ediatric*', () => {
    expect(find(validate('p?ediatric*.ti.', db), 'OVID_MIXED_WILDCARDS')).toMatchObject({ severity: 'warning' });
  });

  it('OVID_ADJ_MISSING_OPERAND when adj lacks an operand on either side', () => {
    for (const q of ['stent adj3', 'adj3 stent', '(adj3 stent).ti.', '(stent adj3).ti.', 'stent adj3 or graft']) {
      expect(rules(validate(q, db)), q).toContain('OVID_ADJ_MISSING_OPERAND');
    }
  });

  it('OVID_HASH_SET_REF for #1', () => {
    const v = find(validate('stent.ti.\n#1 or stent.ab.', db), 'OVID_HASH_SET_REF');
    expect(v).toMatchObject({ severity: 'error', start: 10, end: 12 });
    expect(v.suggestion).toMatch(/Use 1 instead of #1/);
  });

  it('OVID_NEAR_NOT_SUPPORTED for NEAR/3 and NEXT', () => {
    expect(rules(validate('(stent NEAR/3 thromb*).ti.', db))).toEqual(['OVID_NEAR_NOT_SUPPORTED']);
    expect(rules(validate('(stent NEXT thromb*).ti.', db))).toEqual(['OVID_NEAR_NOT_SUPPORTED']);
  });

  it('OVID_COLON_FIELD_NOT_SUPPORTED for :ti,ab, with the Ovid equivalent as suggestion', () => {
    const v = find(validate('(stent):ti,ab', db), 'OVID_COLON_FIELD_NOT_SUPPORTED');
    expect(v.suggestion).toBe('Use .ti,ab. instead of :ti,ab');
  });

  it('OVID_BRACKET_FIELD_NOT_SUPPORTED for [ti]', () => {
    expect(rules(validate('stent[ti]', db))).toEqual(['OVID_BRACKET_FIELD_NOT_SUPPORTED']);
  });

  it("OVID_EMBASE_COM_SYNTAX for 'stent'/exp", () => {
    const v = find(validate("'stent'/exp", ['embase-ovid']), 'OVID_EMBASE_COM_SYNTAX');
    expect(v).toMatchObject({ start: 0, end: 11, severity: 'error' });
    expect(v.suggestion).toMatch(/exp Heading\//);
  });

  it('OVID_MISSING_OPERATOR between a heading and a term, or two set references', () => {
    expect(rules(validate('exp Stents/ stent*.tw.', db))).toContain('OVID_MISSING_OPERATOR');
    expect(rules(validate('a.ti.\nb.ti.\n1 2', db))).toContain('OVID_MISSING_OPERATOR');
    expect(rules(validate('(stent).ti. (graft).ti.', db))).toContain('OVID_MISSING_OPERATOR');
  });

  it('OVID_FIELD_SUFFIX_NO_TERM when a suffix has nothing to attach to', () => {
    expect(rules(validate('stent or .ti.', db))).toContain('OVID_FIELD_SUFFIX_NO_TERM');
    expect(rules(validate('stent .ti.', db))).toEqual(['OVID_FIELD_SUFFIX_NO_TERM']);
    expect(rules(validate('.ti.', db))).toEqual(['OVID_FIELD_SUFFIX_NO_TERM']);
  });

  it('OVID_FREQ_NEEDS_FIELD warning when /freq has no field suffix', () => {
    expect(find(validate('stent /freq=3', db), 'OVID_FREQ_NEEDS_FIELD')).toMatchObject({ severity: 'warning' });
  });

  it('OVID_CURLY_QUOTES warning for a heading copied with curly quotes', () => {
    expect(find(validate('‘Stents’/', db), 'OVID_CURLY_QUOTES')).toMatchObject({ severity: 'warning' });
  });

  it('OVID_HISTORY_ANNOTATION warning for a pasted [mp=...] note', () => {
    expect(rules(validate('stent.mp. [mp=title, abstract]', db))).toEqual(['OVID_HISTORY_ANNOTATION']);
  });

  it('OVID_UNRECOGNIZED_CHARACTER warning for a typographic hyphen', () => {
    const v = find(validate('(psycho‐educat*).tw.', db), 'OVID_UNRECOGNIZED_CHARACTER');
    expect(v).toMatchObject({ severity: 'warning', start: 7, end: 8 });
  });

  it('structural rules: leading, trailing and adjacent operators, empty group, unmatched quote', () => {
    expect(rules(validate('or stent', db))).toContain('LEADING_OPERATOR');
    expect(rules(validate('not stent', db))).toContain('LEADING_OPERATOR');
    expect(rules(validate('stent or', db))).toContain('TRAILING_OPERATOR');
    expect(rules(validate('stent or and graft', db))).toContain('ADJACENT_OPERATORS');
    expect(rules(validate('stent or ()', db))).toContain('EMPTY_GROUP');
    expect(rules(validate('"stent', db))).toContain('UNMATCHED_QUOTES');
    expect(rules(validate('(or stent)', db))).toContain('OPERATOR_AFTER_OPEN_PAREN');
    expect(rules(validate('(stent or)', db))).toContain('OPERATOR_BEFORE_CLOSE_PAREN');
  });

  it('lower-case booleans never warn on Ovid', () => {
    const r = validate('stent and graft or tube not balloon', ['medline-ovid', 'embase-ovid']);
    expect(r.violations).toEqual([]);
  });
});

describe('Embase.com invalid input', () => {
  const db = ['embase-com'];

  it('EMBASE_COM_OVID_SYNTAX for .ti,ab. adj3 and a trailing /', () => {
    const v = find(validate('stent.ti,ab.', db), 'EMBASE_COM_OVID_SYNTAX');
    expect(v).toMatchObject({ start: 5, end: 12 });
    expect(v.suggestion).toBe('Use :ti,ab instead of .ti,ab.');
    expect(rules(validate('stent adj3 thromb*', db))).toEqual(['EMBASE_COM_OVID_SYNTAX']);
    expect(rules(validate('Stents/', db))).toEqual(['EMBASE_COM_OVID_SYNTAX']);
  });

  it('MIN_TRUNCATION_LENGTH: at least 3 characters before *', () => {
    expect(find(validate('st*', db), 'MIN_TRUNCATION_LENGTH')).toMatchObject({ databases: ['embase-com'] });
    expect(validate('ste*', db).violations).toEqual([]);
  });

  it('LEFT_TRUNCATION_NOT_SUPPORTED for *stent', () => {
    expect(rules(validate('*stent', db))).toContain('LEFT_TRUNCATION_NOT_SUPPORTED');
  });

  it('EMBASE_COM_NO_FULL_TEXT for :ft', () => {
    expect(rules(validate('stent:ft', db))).toEqual(['EMBASE_COM_NO_FULL_TEXT']);
  });

  it('EMBASE_COM_UNKNOWN_FIELD warning for an unknown colon code', () => {
    expect(find(validate('stent:zz', db), 'EMBASE_COM_UNKNOWN_FIELD')).toMatchObject({ severity: 'warning' });
  });

  it('EMBASE_COM_UNKNOWN_SUFFIX warning for /xyz', () => {
    expect(find(validate("'stent'/xyz", db), 'EMBASE_COM_UNKNOWN_SUFFIX')).toMatchObject({ severity: 'warning' });
  });

  it('EMBASE_COM_UNMATCHED_QUOTE', () => {
    expect(rules(validate("'stent thrombosis OR graft", db))).toContain('EMBASE_COM_UNMATCHED_QUOTE');
  });

  it('EMBASE_COM_CURLY_QUOTES warning', () => {
    expect(find(validate('‘stent’/exp', db), 'EMBASE_COM_CURLY_QUOTES')).toMatchObject({ severity: 'warning' });
  });

  it('BRACKET_FIELD_TAG_NOT_SUPPORTED for PubMed tags', () => {
    expect(rules(validate('stent[tiab]', db))).toEqual(['BRACKET_FIELD_TAG_NOT_SUPPORTED']);
  });

  it('mixed AND/OR without parentheses warns (Embase.com reads left to right)', () => {
    expect(find(validate('a AND b OR c', db), 'MIXED_BOOLEANS_NO_PARENS')).toMatchObject({ severity: 'warning' });
  });

  it('NEAR/n, NEXT/n, #N and lower-case booleans are fine', () => {
    expect(validate('(a NEAR/3 b) and (c NEXT/1 d) or #2', db).violations).toEqual([]);
  });
});

// =========================================================================
// Auto-detect alias
// =========================================================================

describe('`embase` auto-detect alias', () => {
  it.each([
    ['exp Stents/', 'embase-ovid'],
    ['stent.ti,ab.', 'embase-ovid'],
    ['stent.tw', 'embase-ovid'],
    ['Stents/ae,co', 'embase-ovid'],
    ['stent adj3 thromb*', 'embase-ovid'],
    ['stent\nthromb*\n1 or 2', 'embase-ovid'],
    ['or/1-5', 'embase-ovid'],
    ['limit 5 to english language', 'embase-ovid'],
    ['tumo$2r', 'embase-ovid'],
    ['random$', 'embase-ovid'],
    ["'stent thrombosis'/exp OR (stent* NEAR/3 thromb*):ti,ab,kw", 'embase-com'],
    ["'stent'/de", 'embase-com'],
    ['stent NEXT/2 thromb*', 'embase-com'],
    ['#1 AND #2', 'embase-com'],
    ['stent* AND thromb*', 'embase-com'],
    ['group$:ti', 'embase-com'],
    ['', 'embase-com'],
  ])('%j → %s', (q, expected) => {
    expect(detectEmbasePlatform(q)).toBe(expected);
    expect(validate(q, ['embase']).detectedPlatforms).toEqual({ embase: expected });
  });

  it('valid Embase.com syntax is no longer flagged (the old placeholder bug)', () => {
    const r = validate("'stent thrombosis'/exp OR (stent* NEAR/3 thromb*):ti,ab,kw", ['embase']);
    expect(r.violations).toEqual([]);
    expect(rules(r)).not.toContain('NEAR_OPERATOR_NOT_SUPPORTED');
    expect(rules(r)).not.toContain('COLON_FIELD_TAG_NOT_SUPPORTED');
  });

  it('broken Ovid is no longer waved through: violations name embase-ovid', () => {
    const r = validate('exp Stents/ or stent.tx.', ['embase']);
    expect(r.detectedPlatforms).toEqual({ embase: 'embase-ovid' });
    expect(find(r, 'OVID_FULL_TEXT_FIELD').databases).toEqual(['embase-ovid']);
  });

  it('broken Embase.com is flagged as embase-com', () => {
    const r = validate("'stent'/exp OR st*:ti", ['embase']);
    expect(find(r, 'MIN_TRUNCATION_LENGTH').databases).toEqual(['embase-com']);
  });

  it('alias next to its concrete dialect is validated once', () => {
    const r = validate('exp Stents/ or stent.tx.', ['embase', 'embase-ovid']);
    expect(r.violations.filter((v) => v.rule === 'OVID_FULL_TEXT_FIELD')).toHaveLength(1);
  });

  it('detectedPlatforms is absent when the alias is not used', () => {
    expect(validate('exp Stents/', ['medline-ovid'])).not.toHaveProperty('detectedPlatforms');
    expect(validate('stent', ['pubmed'])).not.toHaveProperty('detectedPlatforms');
  });

  it('published strategies are detected correctly', () => {
    expect(detectEmbasePlatform(CD013508_EMBASE_OVID)).toBe('embase-ovid');
    expect(detectEmbasePlatform(EHJ_MEDLINE_OVID)).toBe('embase-ovid');
    expect(detectEmbasePlatform(EHJ_EMBASE_COM)).toBe('embase-com');
  });
});

// =========================================================================
// Mixed validation
// =========================================================================

describe('Mixed validation: embase-ovid + pubmed + cochrane', () => {
  const dbs = ['embase-ovid', 'pubmed', 'cochrane'];

  it('each database gets its own violations for the same token', () => {
    const q = 'stent*[tiab] AND (heart NEAR/3 attack):ti,ab';
    const r = validate(q, dbs);
    const at = (rule) => {
      const v = find(r, rule);
      return v && [v.databases, q.slice(v.start, v.end)];
    };
    expect(at('OVID_BRACKET_FIELD_NOT_SUPPORTED')).toEqual([['embase-ovid'], '[tiab]']);
    expect(at('OVID_NEAR_NOT_SUPPORTED')).toEqual([['embase-ovid'], 'NEAR/3']);
    expect(at('OVID_COLON_FIELD_NOT_SUPPORTED')).toEqual([['embase-ovid'], ':ti,ab']);
    expect(at('BRACKET_FIELD_TAG_NOT_SUPPORTED')).toEqual([['cochrane'], '[tiab]']);
    expect(at('NEAR_OPERATOR_NOT_SUPPORTED')).toEqual([['pubmed'], 'NEAR/3']);
    expect(at('COLON_FIELD_TAG_NOT_SUPPORTED')).toEqual([['pubmed'], ':ti,ab']);
    for (const v of r.violations) expect(v.databases.length, v.rule).toBeGreaterThan(0);
  });

  it('the same rule at the same place merges across grammars', () => {
    const r = validate('(stent OR graft', dbs);
    const v = r.violations.filter((x) => x.rule === 'UNMATCHED_PAREN');
    expect(v).toHaveLength(1);
    expect(v[0].databases.sort()).toEqual(['cochrane', 'embase-ovid', 'pubmed']);
    expect(r.structurallyComplete).toBe(false);
  });

  it('an Ovid-only structural error does not block PubMed/Cochrane Phase 2', () => {
    const r = validate('stent* adj3', dbs);
    expect(find(r, 'OVID_ADJ_MISSING_OPERAND').databases).toEqual(['embase-ovid']);
    expect(r.structurallyComplete).toBe(false);
    const pubmedOnly = validate('stent* adj3', ['pubmed', 'cochrane']);
    expect(r.violations.filter((v) => !v.databases.includes('embase-ovid'))).toEqual(pubmedOnly.violations);
  });

  it('lower-case booleans warn for PubMed/Cochrane only', () => {
    const r = validate('stent and graft', dbs);
    expect(find(r, 'LOWERCASE_BOOLEAN').databases.sort()).toEqual(['cochrane', 'pubmed']);
  });

  it('a valid Ovid strategy is clean for embase-ovid and flagged only for the others', () => {
    const r = validate('exp Stents/ or (stent* adj3 thromb*).ti,ab.', dbs);
    for (const v of r.violations) expect(v.databases).not.toContain('embase-ovid');
  });

  it('tokens are tokenized once per mode', () => {
    const r = validate('stent.ti.', dbs);
    expect(Object.keys(r.tokensByMode).sort()).toEqual(['default', 'ovid']);
    expect(r.tokens).toBe(r.tokensByMode.default);
    expect(r.tokensByMode.ovid[1].type).toBe('DOT_FIELD_TAG');
  });

  it('three modes at once: embase-ovid + embase-com + pubmed', () => {
    const r = validate('stent.tx.', ['embase-ovid', 'embase-com', 'pubmed']);
    expect(Object.keys(r.tokensByMode).sort()).toEqual(['default', 'embase-com', 'ovid']);
    expect(find(r, 'OVID_FULL_TEXT_FIELD').databases).toEqual(['embase-ovid']);
    expect(find(r, 'EMBASE_COM_OVID_SYNTAX').databases).toEqual(['embase-com']);
  });
});

// =========================================================================
// Registry
// =========================================================================

describe('Dialect registry', () => {
  it('surfaces the new dialects and keeps the alias', () => {
    expect(getAvailableDialects()).toEqual(expect.arrayContaining(['embase', 'medline-ovid', 'embase-ovid', 'embase-com']));
    expect(getDialect('medline-ovid')).toMatchObject({ name: 'Ovid MEDLINE', tokenizerMode: 'ovid' });
    expect(getDialect('embase-ovid')).toMatchObject({ name: 'Embase (Ovid)', tokenizerMode: 'ovid' });
    expect(getDialect('embase-com')).toMatchObject({ name: 'Embase.com', tokenizerMode: 'embase-com' });
    expect(getDialect('embase').aliasOf).toEqual(['embase-ovid', 'embase-com']);
  });

  it('validating against every available dialect works', () => {
    const r = validate('exp Stents/ or stent*.tw.', getAvailableDialects());
    expect(r.detectedPlatforms).toEqual({ embase: 'embase-ovid' });
    expect(r.violations.every((v) => v.databases.length > 0)).toBe(true);
    expect(r.violations.flatMap((v) => v.databases)).not.toContain('embase');
  });
});

// =========================================================================
// Regression: default grammar unchanged
// =========================================================================

describe('Regression: default tokenizer and default dialects are byte-for-byte unchanged', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const golden = JSON.parse(readFileSync(resolve(here, 'fixtures/default-mode-golden.json'), 'utf8'));

  it('golden covers the whole corpus', () => {
    expect(golden.map((g) => g.query)).toEqual(CORPUS);
  });

  for (const [i, g] of golden.entries()) {
    it(`#${i} ${JSON.stringify(g.query.slice(0, 50))}`, () => {
      expect(JSON.parse(JSON.stringify(tokenize(g.query)))).toEqual(g.tokens);
      for (const db of DEFAULT_DIALECTS) {
        const { violations, structurallyComplete } = validate(g.query, [db]);
        expect(JSON.parse(JSON.stringify({ violations, structurallyComplete })), db).toEqual(g.results[db]);
      }
    });
  }

  it('default-only validation returns no tokensByMode and no detectedPlatforms', () => {
    const r = validate('cancer[ti]', DEFAULT_DIALECTS);
    expect(r).not.toHaveProperty('tokensByMode');
    expect(r).not.toHaveProperty('detectedPlatforms');
  });

  it('errors helper sanity', () => {
    expect(errors(validate('stent.tx.', ['medline-ovid']))).toHaveLength(1);
  });
});
