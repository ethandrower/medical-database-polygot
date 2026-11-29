/**
 * Full-text and article-section searching (feat/full-text-fields).
 *
 * Facts checked live on 29 Nov 2026 (see live/cases/full-text.js):
 *   - Europe PMC section fields (BODY, METHODS, RESULTS, ...) all return hits;
 *     field names are case-insensitive; an unknown field returns 0 silently.
 *   - Europe PMC flags take Y/N only (HAS_FT:yes returns 0).
 *   - Europe PMC FIRST_PDATE:[a TO b] / PUB_YEAR:[a TO b] ranges work.
 *   - PMC [tw] is translated as Body - All Words.
 */

import { describe, it, expect } from 'vitest';
import { validate, tokenize, getFullTextFields, FULL_TEXT_FIELDS } from '../index.js';
import { EPMC_FIELDS } from '../dialects/data/epmc-fields.js';

const rules = (q, dbs) => validate(q, dbs).violations.map((v) => v.rule);
const find = (q, dbs, rule) => validate(q, dbs).violations.find((v) => v.rule === rule);
const types = (q) => tokenize(q).map((t) => t.type);

const SECTIONS = ['BODY', 'INTRO', 'METHODS', 'RESULTS', 'DISCUSS', 'CONCL', 'CASE', 'FIG', 'TABLE', 'REF', 'SUPPL', 'ACK_FUND', 'ABBR', 'APPENDIX', 'AUTH_CON', 'COMP_INT', 'OTHER', 'DATA_AVAILABILITY', 'TITLE_ABS'];

describe('Europe PMC field list', () => {
  it('comes from the live /fields endpoint plus MESH, without internal names', () => {
    expect(EPMC_FIELDS).toEqual(expect.arrayContaining([...SECTIONS, 'MESH', 'HAS_FT', 'OPEN_ACCESS', 'TITLE', 'ABSTRACT']));
    for (const internal of ['_version_', 'text_hl', 'text_synonyms', 'QN1', 'QN2', 'SHARD']) {
      expect(EPMC_FIELDS).not.toContain(internal);
    }
  });
});

describe('Europe PMC section fields', () => {
  it.each(SECTIONS)('%s:term is valid', (f) => {
    expect(rules(`${f}:stent`, ['europe-pmc'])).toEqual([]);
    expect(types(`${f}:stent`)).toEqual(['PREFIX_FIELD_TAG', 'TERM']);
  });

  it('works with phrases, groups and booleans', () => {
    const q = '(BODY:"stent thrombosis" OR METHODS:randomised) AND RESULTS:mortality NOT CASE:report';
    expect(validate(q, ['europe-pmc']).violations).toEqual([]);
  });

  it.each(['body:stent', 'Body:stent', 'methods:"x y"', 'title:stent'])('field names are case-insensitive: %s', (q) => {
    expect(rules(q, ['europe-pmc'])).toEqual([]);
  });

  it('an unknown all-caps field is UNKNOWN_FIELD_TAG (zero results) with a suggestion', () => {
    const v = find('BODYY:stent', ['europe-pmc'], 'UNKNOWN_FIELD_TAG');
    expect(v.severity).toBe('error');
    expect(v.message).toMatch(/no results/);
    expect(v.suggestion).toBe('Did you mean BODY:?');
  });

  it('a field used outside Europe PMC points to the equivalent', () => {
    const v = find('BODY:stent', ['pubmed', 'pmc', 'google-scholar'], 'EPMC_PREFIX_NOT_SUPPORTED');
    expect(v.databases).toEqual(['pubmed', 'pmc', 'google-scholar']);
    expect(v.suggestion).toMatch(/\[body\]/);
    expect(find('METHODS:x', ['pmc'], 'EPMC_PREFIX_NOT_SUPPORTED').suggestion).toMatch(/\[meth\]/);
  });

  it('no longer reports a Europe PMC field as a Cochrane code (old false positive)', () => {
    expect(rules('BODY:"stent thrombosis" AND METHODS:randomised', ['europe-pmc'])).not.toContain('COLON_FIELD_TAG_NOT_SUPPORTED');
  });
});

describe('Europe PMC flags', () => {
  it.each(['HAS_FT:Y', 'HAS_FT:y', 'HAS_FT:N', 'OPEN_ACCESS:Y', 'IN_EPMC:Y', 'IN_PMC:Y', 'HAS_FREE_FULLTEXT:Y', 'HAS_PDF:Y'])('%s is valid', (f) => {
    expect(rules(`stent AND ${f}`, ['europe-pmc'])).toEqual([]);
  });

  it.each(['HAS_FT:yes', 'HAS_FT:true', 'OPEN_ACCESS:yes', 'IN_EPMC:1'])('%s is INVALID_FLAG_VALUE', (f) => {
    const v = find(`stent AND ${f}`, ['europe-pmc'], 'INVALID_FLAG_VALUE');
    expect(v).toBeDefined();
    expect(v.suggestion).toMatch(/Y$/);
    expect(validate(`stent AND ${f}`, ['europe-pmc']).query.slice(v.start, v.end)).toBe(f);
  });

  it('a phrase value is not judged as a flag value', () => {
    expect(rules('LICENSE:"cc by"', ['europe-pmc'])).toEqual([]);
  });
});

describe('Europe PMC ranges', () => {
  it('tokenizes [a TO b] as a RANGE operand', () => {
    expect(types('FIRST_PDATE:[2020-01-01 TO 2024-12-31]')).toEqual(['PREFIX_FIELD_TAG', 'RANGE']);
  });

  it.each([
    'stent AND FIRST_PDATE:[2020-01-01 TO 2024-12-31]',
    'stent AND PUB_YEAR:[2020 TO 2021]',
    '(stent) AND (FIRST_PDATE:[2020-01-01 TO 2020-12-31])',
  ])('%s is structurally complete and clean', (q) => {
    const r = validate(q, ['europe-pmc']);
    expect(r.structurallyComplete).toBe(true);
    expect(r.violations).toEqual([]);
  });

  it('is an error elsewhere, with the local equivalent', () => {
    expect(find('x AND FIRST_PDATE:[2020 TO 2021]', ['pubmed'], 'RANGE_NOT_SUPPORTED').suggestion).toMatch(/\[dp\]/);
    expect(find('x AND PUB_YEAR:[2020 TO 2021]', ['clinicaltrials'], 'RANGE_NOT_SUPPORTED').suggestion).toMatch(/RANGE\[/);
  });

  it('does not swallow PubMed bracket tags', () => {
    expect(types('stent[tiab]')).toEqual(['TERM', 'BRACKET_FIELD_TAG']);
    expect(types('"a b"[mh]')).toEqual(['PHRASE', 'BRACKET_FIELD_TAG']);
  });

  it('fixes CT.gov "x AND AREA[StartDate]RANGE[...]" (was a false TRAILING_OPERATOR)', () => {
    const r = validate('stent AND AREA[StartDate]RANGE[2022-01-01,MAX]', ['clinicaltrials']);
    expect(r.structurallyComplete).toBe(true);
    expect(r.violations).toEqual([]);
  });

  it('still catches a real trailing operator', () => {
    expect(rules('stent AND', ['europe-pmc'])).toContain('TRAILING_OPERATOR');
  });
});

describe('Cochrane labels are not mistaken for Europe PMC fields', () => {
  it.each(['case:ti', 'body:ab', 'stent:ti,ab,kw', 'HIV:ti,ab', 'COVID:ti'])('%s stays a Cochrane label', (q) => {
    expect(types(q)).toEqual(['TERM', 'COLON_FIELD_TAG']);
    expect(rules(q, ['cochrane'])).toEqual([]);
  });

  it('but an uppercase Europe PMC field followed by a word is a field', () => {
    expect(types('CASE:report')).toEqual(['PREFIX_FIELD_TAG', 'TERM']);
    expect(types('TITLE:ti')).toEqual(['PREFIX_FIELD_TAG', 'TERM']);
  });
});

describe('PMC full-text tags', () => {
  it('a PMC full-text query is clean', () => {
    expect(validate('"stent thrombosis"[body] AND randomi*[meth] AND "open access"[filter]', ['pmc']).violations).toEqual([]);
  });

  it('[tw] in PMC warns that it means the full text', () => {
    const v = find('stent[tw]', ['pubmed', 'pmc'], 'TAG_SCOPE_DIFFERS');
    expect(v.severity).toBe('warning');
    expect(v.databases).toEqual(['pmc']);
    expect(v.message).toMatch(/Body - All Words/);
  });

  it('[tw] is fine in PubMed', () => {
    expect(rules('stent[tw]', ['pubmed'])).toEqual([]);
  });

  it.each(['body', 'meth', 'capt', 'refr', 'sect'])('PubMed [%s] explains there is no full text and where to go', (t) => {
    const v = find(`stent[${t}]`, ['pubmed'], 'UNKNOWN_FIELD_TAG');
    expect(v.suggestion).toMatch(/PubMed has no full text/);
    expect(v.suggestion).toMatch(/PMC/);
  });
});

describe('Google Scholar full-text operators', () => {
  it.each(['intext:stent', 'allintext:stent thrombosis', 'allintitle:stent', 'intitle:stent', 'author:"smith"', 'source:lancet'])('%s is valid', (q) => {
    expect(rules(q, ['google-scholar'])).toEqual([]);
  });

  it('intext: is a Scholar-only operator', () => {
    const v = find('intext:stent', ['europe-pmc', 'pubmed'], 'SCHOLAR_PREFIX_NOT_SUPPORTED');
    expect(v.databases).toEqual(['europe-pmc', 'pubmed']);
  });
});

describe('getFullTextFields()', () => {
  it('lists full-text fields for PMC, Europe PMC and Scholar', () => {
    for (const db of ['pmc', 'europe-pmc', 'google-scholar']) {
      const r = getFullTextFields(db);
      expect(r.supported).toBe(true);
      expect(r.fields.some((f) => f.kind === 'body')).toBe(true);
    }
  });

  it('says why PubMed, CT.gov and Embase have none', () => {
    for (const db of ['pubmed', 'clinicaltrials', 'embase']) {
      const r = getFullTextFields(db);
      expect(r.supported).toBe(false);
      expect(r.note).toBeTruthy();
    }
  });

  it('every advertised syntax passes the validator for its database', () => {
    for (const [db, fields] of Object.entries(FULL_TEXT_FIELDS)) {
      for (const f of fields) {
        const q = f.syntax.replace(/term1 term2/, 'stent thrombosis').replace(/term/g, 'stent');
        const r = validate(q, [db]);
        const errors = r.violations.filter((v) => v.severity === 'error');
        expect(errors, `${db}: ${q} -> ${JSON.stringify(errors)}`).toEqual([]);
      }
    }
  });

  it('PMC descriptions are verified, Europe PMC ones are flagged as inferred', () => {
    expect(FULL_TEXT_FIELDS.pmc.every((f) => f.verified)).toBe(true);
    expect(FULL_TEXT_FIELDS['europe-pmc'].every((f) => !f.verified)).toBe(true);
  });
});

describe('Multi-database full-text strategy', () => {
  it('attributes each problem to the right database', () => {
    const q = 'stent[body] AND BODY:thrombosis';
    const r = validate(q, ['pubmed', 'pmc', 'europe-pmc']);
    const byRule = Object.fromEntries(r.violations.map((v) => [`${v.rule}@${q.slice(v.start, v.end)}`, v.databases]));
    expect(byRule['UNKNOWN_FIELD_TAG@[body]']).toEqual(['pubmed']);
    expect(byRule['BRACKET_FIELD_TAG_NOT_SUPPORTED@[body]']).toEqual(['europe-pmc']);
    expect(byRule['EPMC_PREFIX_NOT_SUPPORTED@BODY:']).toEqual(['pubmed', 'pmc']);
  });
});
