/**
 * Baseline facts that the validator already gets right on main.
 * They prove the harness end to end before any rule changes land.
 */

export const baseline = [
  {
    id: 'pubmed-tiab-proximity-recognised',
    db: 'pubmed',
    query: '"stent thrombosis"[tiab:~3]',
    expect: { clean: true },
    source: 'https://pubmed.ncbi.nlm.nih.gov/help/#proximity-searching',
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', '"stent thrombosis"[tiab:~3]');
      return { ok: /Title\/Abstract:~3/.test(r.translation) && r.count > 0, evidence: `${r.count} hits, ${r.translation}` };
    },
  },
  {
    id: 'pubmed-mh-recognised',
    db: 'pubmed',
    query: 'stents[mh]',
    expect: { clean: true },
    source: 'https://pubmed.ncbi.nlm.nih.gov/help/#mh',
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', 'stents[mh]');
      return { ok: /\[MeSH Terms\]/.test(r.translation), evidence: r.translation };
    },
  },
  {
    id: 'ctgov-lowercase-or-is-a-term',
    db: 'clinicaltrials',
    query: 'stent or thrombosis',
    expect: { rule: 'LOWERCASE_BOOLEAN', severity: 'warning' },
    source: 'https://clinicaltrials.gov/find-studies/constructing-complex-search-queries',
    probe: async ({ ctgov }) => {
      const lower = await ctgov('stent or thrombosis');
      const upper = await ctgov('stent OR thrombosis');
      return { ok: lower.count < upper.count / 2, evidence: `or=${lower.count} OR=${upper.count}` };
    },
  },
  {
    id: 'ctgov-unknown-area-rejected',
    db: 'clinicaltrials',
    query: 'AREA[TitleSearch]stent',
    expect: { clean: true },
    source: 'https://clinicaltrials.gov/data-api/about-api/search-areas',
    probe: async ({ ctgov }) => {
      const good = await ctgov('AREA[TitleSearch]stent');
      const bad = await ctgov('AREA[BogusField]stent');
      return { ok: good.count > 0 && bad.status === 400, evidence: `TitleSearch=${good.count}, BogusField status ${bad.status}` };
    },
  },
  {
    id: 'epmc-implicit-and',
    db: 'europe-pmc',
    query: 'stent AND thrombosis',
    expect: { clean: true },
    source: 'https://europepmc.org/searchsyntax',
    probe: async ({ europePmc }) => {
      const a = await europePmc('stent thrombosis');
      const b = await europePmc('stent AND thrombosis');
      return { ok: a.count === b.count && a.count > 0, evidence: `space=${a.count} AND=${b.count}` };
    },
  },
];
