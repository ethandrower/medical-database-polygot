/**
 * Full-text searching facts (feat/full-text-fields).
 */

const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/fields';
const PMC_GUIDE = 'https://pmc.ncbi.nlm.nih.gov/about/userguide/';

const epmcHits = (query) => async ({ europePmc }) => {
  const r = await europePmc(query);
  return { ok: r.count > 0, evidence: `${r.count} hits ${r.error ?? ''}` };
};

const SECTIONS = ['BODY', 'INTRO', 'METHODS', 'RESULTS', 'DISCUSS', 'CONCL', 'CASE', 'FIG', 'TABLE', 'REF', 'SUPPL', 'TITLE_ABS'];

export const fullText = [
  ...SECTIONS.map((f) => ({
    id: `epmc-section-${f.toLowerCase()}`,
    db: 'europe-pmc',
    query: `${f}:stent`,
    expect: { clean: true },
    source: EPMC,
    probe: epmcHits(`${f}:stent`),
  })),
  {
    id: 'epmc-lowercase-field-same-as-uppercase',
    db: 'europe-pmc',
    query: 'body:stent',
    expect: { clean: true },
    source: EPMC,
    probe: async ({ europePmc }) => {
      const a = await europePmc('body:stent');
      const b = await europePmc('BODY:stent');
      return { ok: a.count === b.count && a.count > 0, evidence: `body=${a.count} BODY=${b.count}` };
    },
  },
  {
    id: 'epmc-unknown-field-zero-results',
    db: 'europe-pmc',
    query: 'BOGUSFIELD:stent',
    expect: { rule: 'UNKNOWN_FIELD_TAG', severity: 'error' },
    source: EPMC,
    probe: async ({ europePmc }) => {
      const r = await europePmc('BOGUSFIELD:stent');
      return { ok: r.count === 0, evidence: `${r.count} hits` };
    },
  },
  { id: 'epmc-mesh-field-works', db: 'europe-pmc', query: 'MESH:"Stents"', expect: { clean: true }, source: EPMC, probe: epmcHits('MESH:"Stents"') },
  { id: 'epmc-has-ft-y', db: 'europe-pmc', query: 'stent AND HAS_FT:Y', expect: { clean: true }, source: EPMC, probe: epmcHits('stent AND HAS_FT:Y') },
  { id: 'epmc-open-access-y', db: 'europe-pmc', query: 'stent AND OPEN_ACCESS:Y', expect: { clean: true }, source: EPMC, probe: epmcHits('stent AND OPEN_ACCESS:Y') },
  ...['HAS_FT:yes', 'HAS_FT:true', 'OPEN_ACCESS:yes'].map((flag) => ({
    id: `epmc-flag-${flag.replace(':', '-').toLowerCase()}-zero`,
    db: 'europe-pmc',
    query: `stent AND ${flag}`,
    expect: { rule: 'INVALID_FLAG_VALUE' },
    source: EPMC,
    probe: async ({ europePmc }) => {
      const r = await europePmc(`stent AND ${flag}`);
      return { ok: r.count === 0, evidence: `${r.count} hits` };
    },
  })),
  {
    id: 'epmc-date-range',
    db: 'europe-pmc',
    query: 'stent AND FIRST_PDATE:[2020-01-01 TO 2020-12-31]',
    expect: { clean: true },
    source: EPMC,
    probe: async ({ europePmc }) => {
      const all = await europePmc('stent');
      const ranged = await europePmc('stent AND FIRST_PDATE:[2020-01-01 TO 2020-12-31]');
      return { ok: ranged.count > 0 && ranged.count < all.count, evidence: `ranged=${ranged.count} all=${all.count}` };
    },
  },
  {
    id: 'pmc-tw-means-body',
    db: 'pmc',
    query: 'stent[tw]',
    expect: { rule: 'TAG_SCOPE_DIFFERS', severity: 'warning' },
    source: PMC_GUIDE,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pmc', 'stent[tw]');
      return { ok: /Body - All Words/.test(r.translation), evidence: r.translation };
    },
  },
  {
    id: 'pmc-body-proximity',
    db: 'pmc',
    query: '"stent thrombosis"[body:~3]',
    expect: { clean: true },
    source: PMC_GUIDE,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pmc', '"stent thrombosis"[body:~3]');
      return { ok: /Body - All Words:~3/.test(r.translation) && r.count > 0, evidence: `${r.count} hits, ${r.translation}` };
    },
  },
  {
    id: 'pmc-open-access-filter',
    db: 'pmc',
    query: 'stent[body] AND "open access"[filter]',
    expect: { clean: true },
    source: PMC_GUIDE,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pmc', 'stent[body] AND "open access"[filter]');
      return { ok: /\[Filter\]/.test(r.translation) && r.count > 0, evidence: `${r.count} hits` };
    },
  },
  {
    id: 'pubmed-has-no-body-field',
    db: 'pubmed',
    query: 'stent[body]',
    expect: { rule: 'UNKNOWN_FIELD_TAG' },
    source: 'https://pubmed.ncbi.nlm.nih.gov/help/',
    probe: async ({ ncbi, ncbiFellBackToAllFields }) => {
      const r = await ncbi('pubmed', 'stent[body]');
      return { ok: ncbiFellBackToAllFields(r), evidence: r.translation.slice(0, 80) };
    },
  },
  {
    id: 'scholar-intext',
    db: 'google-scholar',
    query: 'intext:stent',
    expect: { clean: true },
    source: 'Google search operators (no public Scholar API; UNVERIFIED against an official Scholar page)',
  },
];
