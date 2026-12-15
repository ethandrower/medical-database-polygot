/**
 * Field tag allow-lists (fix/field-tag-allowlists).
 *
 * Before this change the dialects listed their tags but the validator never
 * consulted the lists: any [anything] passed for PubMed/PMC and any
 * AREA[Anything] passed for ClinicalTrials.gov. PubMed and PMC silently
 * ignore an unknown tag and search All Fields; ClinicalTrials.gov rejects
 * the query. The lists below were checked live on 29 Nov 2026.
 */

import { describe, it, expect } from 'vitest';
import { validate, tokenize, validatePhase2, getDialect } from '../index.js';
import { PUBMED_TAGS, PMC_TAGS, PUBMED_NOEXP_TAGS, PMC_NOEXP_TAGS } from '../dialects/data/ncbi-tags.js';
import { CTGOV_SEARCH_AREAS, CTGOV_FIELD_AREAS } from '../dialects/data/ctgov-areas.js';

const rules = (q, dbs) => validate(q, dbs).violations.map((v) => v.rule);
const find = (q, dbs, rule) => validate(q, dbs).violations.find((v) => v.rule === rule);

describe('PubMed allow-list', () => {
  it.each(PUBMED_TAGS)('accepts [%s]', (tag) => {
    expect(rules(`stent[${tag}]`, ['pubmed'])).not.toContain('UNKNOWN_FIELD_TAG');
  });

  it.each(['body', 'meth', 'capt', 'refr', 'sect', 'ack', 'das', 'ab', 'coi', 'pubdate', 'xyz', 'collection'])(
    'rejects [%s] (PubMed falls back to All Fields)',
    (tag) => {
      const v = find(`stent[${tag}]`, ['pubmed'], 'UNKNOWN_FIELD_TAG');
      expect(v).toBeDefined();
      expect(v.severity).toBe('error');
      expect(v.databases).toEqual(['pubmed']);
      expect(v.message).toMatch(/All Fields/);
    },
  );

  it('is case and whitespace insensitive', () => {
    for (const t of ['[TIAB]', '[MeSH Terms]', '[mesh  terms]', '[ Title/Abstract ]']) {
      expect(rules(`stent${t}`, ['pubmed'])).toEqual([]);
    }
  });

  it('accepts long-form tags containing / and -', () => {
    expect(rules('stent[Title/Abstract]', ['pubmed'])).toEqual([]);
    const tokens = tokenize('stent[Title/Abstract]');
    expect(tokens.map((t) => t.type)).toEqual(['TERM', 'BRACKET_FIELD_TAG']);
    expect(tokens[1]).toMatchObject({ value: '[Title/Abstract]', start: 5, end: 21 });
  });

  it.each([
    '("2015"[Date - Publication] : "2020"[Date - Publication])',
    'smith j[Author - First] AND "heart valve"[MeSH Terms]',
    '"2024/01/01"[Date - Create] : "3000"[Date - Create]',
    'stent AND "nih"[Grants and Funding]',
  ])('accepts the official names PubMed itself writes: %s', (q) => {
    expect(rules(q, ['pubmed', 'pmc'])).toEqual([]);
  });

  it('still rejects long names NCBI ignores', () => {
    expect(rules('stent[Text Words]', ['pubmed'])).toContain('UNKNOWN_FIELD_TAG');
    expect(rules('review[Publication Type]', ['pmc'])).toContain('UNKNOWN_FIELD_TAG');
    expect(rules('2020[Date - Completion]', ['pmc'])).toContain('UNKNOWN_FIELD_TAG');
  });

  it('points at the exact tag position', () => {
    const v = find('heart AND stent[xyz]', ['pubmed'], 'UNKNOWN_FIELD_TAG');
    expect([v.start, v.end]).toEqual([15, 20]);
  });

  it('gives a hint for common mistakes', () => {
    expect(find('stent[ab]', ['pubmed'], 'UNKNOWN_FIELD_TAG').suggestion).toMatch(/\[tiab\]/);
    expect(find('stent[coi]', ['pubmed'], 'UNKNOWN_FIELD_TAG').suggestion).toMatch(/\[cois\]/);
    expect(find('2020[pubdate]', ['pubmed'], 'UNKNOWN_FIELD_TAG').suggestion).toMatch(/\[dp\]/);
  });

  it('suggests the nearest tag for typos', () => {
    expect(find('stent[tiabb]', ['pubmed'], 'UNKNOWN_FIELD_TAG').suggestion).toBe('Did you mean [tiab]?');
    expect(find('stent[mesh trems]', ['pubmed'], 'UNKNOWN_FIELD_TAG').suggestion).toBe('Did you mean [mesh terms]?');
  });

  it('does not invent a suggestion when nothing is close', () => {
    expect(find('stent[qqqqqqqq]', ['pubmed'], 'UNKNOWN_FIELD_TAG').suggestion).toBeUndefined();
  });
});

describe('PMC allow-list', () => {
  it.each(PMC_TAGS)('accepts [%s]', (tag) => {
    expect(rules(`stent[${tag}]`, ['pmc'])).not.toContain('UNKNOWN_FIELD_TAG');
  });

  it.each(['pt', 'ot', 'ab', 'coi', 'aid', 'isbn', 'tt', 'collection', 'license', 'funder', 'article_property'])(
    'rejects [%s] (live: PMC falls back to All Fields)',
    (tag) => {
      expect(rules(`stent[${tag}]`, ['pmc'])).toContain('UNKNOWN_FIELD_TAG');
    },
  );

  it('accepts the full-text section fields', () => {
    expect(rules('stent[body] AND thrombosis[meth] AND figure[capt] AND x[refr] AND y[sect]', ['pmc'])).toEqual([]);
  });

  it('accepts [Body - All Words] long form', () => {
    expect(rules('stent[Body - All Words]', ['pmc'])).toEqual([]);
  });

  it('PMC-specific hints explain the missing field', () => {
    expect(find('stent[pt]', ['pmc'], 'UNKNOWN_FIELD_TAG').suggestion).toMatch(/filter/);
    expect(find('stent[license]', ['pmc'], 'UNKNOWN_FIELD_TAG').suggestion).toMatch(/license"\[filter\]/);
  });
});

describe('Attribution across PubMed and PMC together', () => {
  it('[body] is an error for PubMed only', () => {
    const v = find('stent[body]', ['pubmed', 'pmc'], 'UNKNOWN_FIELD_TAG');
    expect(v.databases).toEqual(['pubmed']);
  });

  it('[pt] is an error for PMC only', () => {
    const v = find('review[pt]', ['pubmed', 'pmc'], 'UNKNOWN_FIELD_TAG');
    expect(v.databases).toEqual(['pmc']);
  });

  it('[ab] is one grouped violation for both, with neutral wording', () => {
    const vs = validate('stent[ab]', ['pubmed', 'pmc']).violations.filter((v) => v.rule === 'UNKNOWN_FIELD_TAG');
    expect(vs).toHaveLength(1);
    expect(vs[0].databases).toEqual(['pubmed', 'pmc']);
    expect(vs[0].suggestion).not.toMatch(/PubMed|PMC/);
  });

  it('non-bracket databases get the style error, not a second allow-list error', () => {
    const r = rules('stent[xyz]', ['cochrane']);
    expect(r).toContain('BRACKET_FIELD_TAG_NOT_SUPPORTED');
    expect(r).not.toContain('UNKNOWN_FIELD_TAG');
  });
});

describe(':noexp modifier', () => {
  it.each(PUBMED_NOEXP_TAGS)('PubMed accepts [%s:noexp]', (tag) => {
    expect(rules(`stents[${tag}:noexp]`, ['pubmed'])).toEqual([]);
  });

  it.each(PMC_NOEXP_TAGS)('PMC accepts [%s:noexp]', (tag) => {
    expect(rules(`stents[${tag}:noexp]`, ['pmc'])).toEqual([]);
  });

  it('rejects :noexp on a text field', () => {
    const v = find('stent[tiab:noexp]', ['pubmed'], 'UNKNOWN_TAG_MODIFIER');
    expect(v).toBeDefined();
    expect(v.suggestion).toBe('Use [tiab]');
  });

  it('rejects [pt:noexp] in PMC, which has no [pt]', () => {
    expect(rules('review[pt:noexp]', ['pmc'])).toContain('UNKNOWN_FIELD_TAG');
  });

  it('rejects an invented modifier', () => {
    const v = find('stents[mh:explode]', ['pubmed'], 'UNKNOWN_TAG_MODIFIER');
    expect(v.message).toMatch(/only tag modifier is :noexp/);
  });
});

describe('ClinicalTrials.gov AREA allow-list', () => {
  it('has the 19 search areas and the leaf fields from the API metadata', () => {
    expect(CTGOV_SEARCH_AREAS).toHaveLength(19);
    expect(CTGOV_FIELD_AREAS.length).toBeGreaterThan(300);
    expect(CTGOV_FIELD_AREAS).toEqual(expect.arrayContaining(['BriefTitle', 'Condition', 'InterventionName', 'OverallStatus', 'Phase']));
  });

  it.each(CTGOV_SEARCH_AREAS)('accepts AREA[%s]', (area) => {
    expect(rules(`AREA[${area}]stent`, ['clinicaltrials'])).not.toContain('UNKNOWN_FIELD_TAG');
  });

  it.each(['BriefTitle', 'OfficialTitle', 'Condition', 'InterventionName', 'Keyword', 'LeadSponsorName', 'NCTId'])(
    'accepts field AREA[%s]',
    (area) => {
      expect(rules(`AREA[${area}]stent`, ['clinicaltrials'])).toEqual([]);
    },
  );

  it.each(['AgeRange', 'CollaboratorSearch', 'ArmsInterventionsModule', 'BogusField'])(
    'rejects AREA[%s] (live: HTTP 400)',
    (area) => {
      const v = find(`AREA[${area}]stent`, ['clinicaltrials'], 'UNKNOWN_FIELD_TAG');
      expect(v.severity).toBe('error');
      expect(v.message).toMatch(/rejects the whole query/);
    },
  );

  it('area names are case-sensitive and the fix is suggested', () => {
    const v = find('AREA[brieftitle]stent', ['clinicaltrials'], 'UNKNOWN_FIELD_TAG');
    expect(v.suggestion).toBe('Did you mean AREA[BriefTitle]?');
  });

  it('flags each bad area separately', () => {
    const vs = validate('AREA[Foo]a AND AREA[Bar]b AND AREA[Condition]c', ['clinicaltrials']).violations;
    expect(vs.filter((v) => v.rule === 'UNKNOWN_FIELD_TAG')).toHaveLength(2);
  });
});

describe('Cochrane field labels', () => {
  it.each([':ti', ':ab', ':kw', ':ti,ab', ':ti,ab,kw', ':ab,ti', ':kw,ti,ab'])('accepts %s in any order', (label) => {
    expect(rules(`stent${label}`, ['cochrane'])).toEqual([]);
  });

  it('warns (not errors) on an undocumented label, since the list is unverified', () => {
    const v = find('stent:ti,zz', ['cochrane'], 'UNKNOWN_FIELD_TAG');
    expect(v.severity).toBe('warning');
    expect(v.message).toMatch(/:zz/);
  });

  it('does not offer fuzzy matches between unrelated 2-letter labels', () => {
    const v = find('stent:zz', ['cochrane'], 'UNKNOWN_FIELD_TAG');
    expect(v.suggestion).toMatch(/^Known labels:/);
  });

  it('suggests a 1-edit fix for a short label', () => {
    expect(find('stent:tj', ['cochrane'], 'UNKNOWN_FIELD_TAG').suggestion).toBe('Did you mean :ti?');
  });

  it('recognises a label after a truncated term or a phrase', () => {
    expect(tokenize('stent*:ti,ab').map((t) => t.type)).toEqual(['WILDCARD_RIGHT', 'COLON_FIELD_TAG']);
    expect(tokenize('"heart attack":ti').map((t) => t.type)).toEqual(['PHRASE', 'COLON_FIELD_TAG']);
    expect(rules('stent*:ti,ab', ['cochrane'])).toEqual([]);
    expect(rules('stent*:ti,ab', ['pubmed'])).toContain('COLON_FIELD_TAG_NOT_SUPPORTED');
  });

  it('does not treat a lone colon after a space as a label', () => {
    expect(tokenize('stent :ti').map((t) => t.type)).not.toContain('COLON_FIELD_TAG');
  });
});

describe('Realistic strategies stay clean', () => {
  it('PubMed', () => {
    const q = '("Stents"[mh] OR stent*[tiab]) AND ("Thrombosis"[mh:noexp] OR thrombos*[tiab]) AND english[la] AND 2015:2025[dp]';
    expect(validate(q, ['pubmed']).violations).toEqual([]);
  });

  it('PMC full text', () => {
    const q = '(stent[body] OR stent[tiab]) AND thrombosis[meth] AND "open access"[filter]';
    expect(validate(q, ['pmc']).violations).toEqual([]);
  });

  it('ClinicalTrials.gov', () => {
    const q = 'AREA[InterventionName]stent AND AREA[Condition]thrombosis AND AREA[OverallStatus]COMPLETED';
    expect(validate(q, ['clinicaltrials']).violations).toEqual([]);
  });
});

describe('Allow-list checks are opt-in per dialect', () => {
  it('a colon-style dialect without unknownTagBehaviour is not checked', () => {
    const custom = { ...getDialect('cochrane'), id: 'custom-colon', unknownTagBehaviour: undefined };
    const q = 'stent:zz';
    expect(validatePhase2(tokenize(q), q, [custom]).map((v) => v.rule)).not.toContain('UNKNOWN_FIELD_TAG');
  });

  it('the same dialect with unknownTagBehaviour is checked', () => {
    const q = 'stent:zz';
    expect(validatePhase2(tokenize(q), q, [getDialect('cochrane')]).map((v) => v.rule)).toContain('UNKNOWN_FIELD_TAG');
  });
});
