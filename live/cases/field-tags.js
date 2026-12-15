/**
 * Field tag allow-list facts (fix/field-tag-allowlists).
 * Each probe shows what the real database does with the tag.
 */

const recognised = (db, term, longName) => async ({ ncbi, ncbiFellBackToAllFields }) => {
  const r = await ncbi(db, term);
  const ok = !ncbiFellBackToAllFields(r) && (!longName || r.translation.includes(longName));
  return { ok, evidence: r.translation || '(empty translation)' };
};

const ignored = (db, term) => async ({ ncbi, ncbiFellBackToAllFields }) => {
  const r = await ncbi(db, term);
  return { ok: ncbiFellBackToAllFields(r), evidence: r.translation.slice(0, 90) };
};

const PUBMED_GUIDE = 'https://pubmed.ncbi.nlm.nih.gov/help/#search-tags';
const PMC_GUIDE = 'https://pmc.ncbi.nlm.nih.gov/about/userguide/';
const CTGOV_META = 'https://clinicaltrials.gov/api/v2/studies/search-areas';

export const fieldTags = [
  // PubMed: unknown tags silently become All Fields
  { id: 'pubmed-body-ignored', db: 'pubmed', query: 'stent[body]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PUBMED_GUIDE, probe: ignored('pubmed', 'stent[body]') },
  { id: 'pubmed-ab-ignored', db: 'pubmed', query: 'stent[ab]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PUBMED_GUIDE, probe: ignored('pubmed', 'stent[ab]') },
  { id: 'pubmed-xyz-ignored', db: 'pubmed', query: 'stent[xyz]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PUBMED_GUIDE, probe: ignored('pubmed', 'stent[xyz]') },
  { id: 'pubmed-tiab-recognised', db: 'pubmed', query: 'stent[tiab]', expect: { clean: true }, source: PUBMED_GUIDE, probe: recognised('pubmed', 'stent[tiab]', '[Title/Abstract]') },
  { id: 'pubmed-long-form-recognised', db: 'pubmed', query: 'stent[Title/Abstract]', expect: { clean: true }, source: PUBMED_GUIDE, probe: recognised('pubmed', 'stent[Title/Abstract]', '[Title/Abstract]') },
  { id: 'pubmed-cois-recognised', db: 'pubmed', query: 'stent[cois]', expect: { clean: true }, source: PUBMED_GUIDE, probe: recognised('pubmed', 'stent[cois]', 'Conflict of Interest') },
  { id: 'pubmed-mh-noexp-recognised', db: 'pubmed', query: 'stents[mh:noexp]', expect: { clean: true }, source: PUBMED_GUIDE, probe: recognised('pubmed', 'stents[mh:noexp]', 'MeSH Terms:noexp') },

  // Official long names, as PubMed writes them in Advanced Search
  { id: 'pubmed-date-publication-recognised', db: 'pubmed', query: 'stent AND ("2015"[Date - Publication] : "2020"[Date - Publication])', expect: { clean: true }, source: PUBMED_GUIDE, probe: recognised('pubmed', '"2015"[Date - Publication] : "2020"[Date - Publication]', '[Date - Publication]') },
  { id: 'pubmed-author-first-recognised', db: 'pubmed', query: 'smith j[Author - First]', expect: { clean: true }, source: PUBMED_GUIDE, probe: recognised('pubmed', 'smith j[Author - First]', '[Author - First]') },
  { id: 'pmc-date-publication-recognised', db: 'pmc', query: '"2015"[Date - Publication]', expect: { clean: true }, source: PMC_GUIDE, probe: recognised('pmc', '"2015"[Date - Publication]', '[Date - Publication]') },
  { id: 'pubmed-text-words-ignored', db: 'pubmed', query: 'stent[Text Words]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PUBMED_GUIDE, probe: ignored('pubmed', 'stent[Text Words]') },

  // PMC: different tag set, same silent fallback
  { id: 'pmc-body-recognised', db: 'pmc', query: 'stent[body]', expect: { clean: true }, source: PMC_GUIDE, probe: recognised('pmc', 'stent[body]', 'Body - All Words') },
  { id: 'pmc-meth-recognised', db: 'pmc', query: 'stent[meth]', expect: { clean: true }, source: PMC_GUIDE, probe: recognised('pmc', 'stent[meth]', 'Methods') },
  { id: 'pmc-capt-recognised', db: 'pmc', query: 'stent[capt]', expect: { clean: true }, source: PMC_GUIDE, probe: recognised('pmc', 'stent[capt]', 'Figure/Table Caption') },
  { id: 'pmc-pt-ignored', db: 'pmc', query: 'review[pt]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PMC_GUIDE, probe: ignored('pmc', 'review[pt]') },
  { id: 'pmc-coi-ignored-despite-docs', db: 'pmc', query: 'stent[coi]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PMC_GUIDE, probe: ignored('pmc', 'stent[coi]') },
  { id: 'pmc-license-tag-ignored', db: 'pmc', query: 'stent[license]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PMC_GUIDE, probe: ignored('pmc', 'stent[license]') },
  { id: 'pmc-collection-tag-ignored', db: 'pmc', query: 'stent[collection]', expect: { rule: 'UNKNOWN_FIELD_TAG' }, source: PMC_GUIDE, probe: ignored('pmc', 'stent[collection]') },

  // ClinicalTrials.gov: unknown areas are rejected outright
  ...['AgeRange', 'CollaboratorSearch', 'brieftitle'].map((area) => ({
    id: `ctgov-area-${area}-rejected`,
    db: 'clinicaltrials',
    query: `AREA[${area}]stent`,
    expect: { rule: 'UNKNOWN_FIELD_TAG', severity: 'error' },
    source: CTGOV_META,
    probe: async ({ ctgov }) => {
      const r = await ctgov(`AREA[${area}]stent`);
      return { ok: r.status === 400, evidence: `status ${r.status} ${r.error ?? ''}`.slice(0, 100) };
    },
  })),
  ...['BriefTitle', 'Condition', 'InterventionName', 'InterventionNameSearch'].map((area) => ({
    id: `ctgov-area-${area}-accepted`,
    db: 'clinicaltrials',
    query: `AREA[${area}]stent`,
    expect: { clean: true },
    source: CTGOV_META,
    probe: async ({ ctgov }) => {
      const r = await ctgov(`AREA[${area}]stent`);
      return { ok: r.status === 200 && r.count > 0, evidence: `status ${r.status}, ${r.count} studies` };
    },
  })),

  // Cochrane: documentation only (no public API)
  {
    id: 'cochrane-ti-ab-kw-labels',
    db: 'cochrane',
    query: 'stent*:ti,ab,kw',
    expect: { clean: true },
    source: 'https://cochranelibrary.com/search-manager-help (field labels :ti :ab :kw, comma-combined)',
  },
];
