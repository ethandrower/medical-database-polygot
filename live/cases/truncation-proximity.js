/**
 * Truncation, wildcard, proximity and precedence facts (checked 29 Nov 2026).
 *
 * Ids start with "tp-" so they can be run alone: npm run test:live -- tp-
 */

const PUBMED_HELP = 'https://pubmed.ncbi.nlm.nih.gov/help/';
const PMC_GUIDE = 'https://pmc.ncbi.nlm.nih.gov/about/userguide/';
const EPMC_API = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const CTGOV_API = 'https://clinicaltrials.gov/api/v2/studies';
const COCHRANE_GUIDE = 'https://www.cochranelibrary.com/documents/20182/439199364/Cochrane+Library+search+Syntax.pdf';

const ncbiEvidence = (r) => `${r.count} hits (status ${r.status}), ${r.translation}`;

export const truncationProximity = [
  // ---------------------------------------------------------------- PubMed
  {
    id: 'tp-pubmed-short-stem-wildcard-dropped',
    db: 'pubmed',
    query: 'ste*[tiab]',
    expect: { rule: 'MIN_TRUNCATION_LENGTH', severity: 'error' },
    source: `${PUBMED_HELP}#wildcards`,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', 'ste*[tiab]');
      return { ok: /^"ste"\[Title\/Abstract\]$/.test(r.translation), evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-four-char-stem-truncates',
    db: 'pubmed',
    query: 'colo*[tiab]',
    expect: { clean: true },
    source: `${PUBMED_HELP}#wildcards`,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', 'colo*[tiab]');
      return { ok: /colo\*/.test(r.translation) && r.count > 100000, evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-truncation-in-phrase-works',
    db: 'pubmed',
    query: '"drug elut* stent*"[tiab]',
    expect: { clean: true },
    source: `${PUBMED_HELP}#wildcards`,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', '"drug elut* stent*"[tiab]');
      return { ok: /elut\*/.test(r.translation) && r.count > 1000, evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-proximity-ab-falls-back-to-all-fields',
    db: 'pubmed',
    query: '"stent thrombosis"[ab:~3]',
    expect: { rule: 'PROXIMITY_FIELD_NOT_SUPPORTED', severity: 'error' },
    source: `${PUBMED_HELP}#proximity-searching`,
    probe: async ({ ncbi, ncbiFellBackToAllFields }) => {
      const r = await ncbi('pubmed', '"stent thrombosis"[ab:~3]');
      return { ok: ncbiFellBackToAllFields(r) && !/~3/.test(r.translation), evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-proximity-ti-recognised',
    db: 'pubmed',
    query: '"stent thrombosis"[ti:~3]',
    expect: { clean: true },
    source: `${PUBMED_HELP}#proximity-searching`,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', '"stent thrombosis"[ti:~3]');
      return { ok: /\[Title:~3\]/.test(r.translation) && r.count > 0, evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-proximity-long-form-field-recognised',
    db: 'pubmed',
    query: '"stent thrombosis"[Title/Abstract:~3]',
    expect: { clean: true },
    source: `${PUBMED_HELP}#proximity-searching`,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', '"stent thrombosis"[Title/Abstract:~3]');
      return { ok: /\[Title\/Abstract:~3\]/.test(r.translation) && r.count > 0, evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-proximity-affiliation-recognised',
    db: 'pubmed',
    query: '"stent thrombosis"[ad:~3]',
    expect: { clean: true },
    source: `${PUBMED_HELP}#proximity-searching`,
    probe: async ({ ncbi, ncbiFellBackToAllFields }) => {
      // Recognised as a proximity field (few or no hits is expected for this phrase)
      const r = await ncbi('pubmed', '"stent thrombosis"[ad:~3]');
      return { ok: /\[Affiliation:~3\]/.test(r.translation) && !ncbiFellBackToAllFields(r), evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-proximity-zero-distance',
    db: 'pubmed',
    query: '"stent thrombosis"[tiab:~0]',
    expect: { clean: true },
    source: `${PUBMED_HELP}#proximity-searching`,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pubmed', '"stent thrombosis"[tiab:~0]');
      return { ok: /\[Title\/Abstract:~0\]/.test(r.translation) && r.count > 0, evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-proximity-with-wildcard-ignored',
    db: 'pubmed',
    query: '"stent thromb*"[tiab:~3]',
    expect: { rule: 'PROXIMITY_WITH_WILDCARD', severity: 'warning' },
    source: `${PUBMED_HELP}#proximity-searching`,
    probe: async ({ ncbi }) => {
      // The ~3 disappears from the translation: proximity was ignored
      const r = await ncbi('pubmed', '"stent thromb*"[tiab:~3]');
      return { ok: r.translation !== '' && !/~3/.test(r.translation), evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pubmed-tilde-proximity-not-recognised',
    db: 'pubmed',
    query: '"stent thrombosis"~5',
    expect: { rule: 'TILDE_PROXIMITY_NOT_SUPPORTED', severity: 'error' },
    source: `${PUBMED_HELP}#proximity-searching`,
    probe: async ({ ncbi }) => {
      // ~5 is read as a separate term: "stent thrombosis" AND 5[UID]
      const r = await ncbi('pubmed', '"stent thrombosis"~5');
      return { ok: /\[UID\]/.test(r.translation) || r.count === 0, evidence: ncbiEvidence(r) };
    },
  },

  // ------------------------------------------------------------------- PMC
  {
    id: 'tp-pmc-short-stem-documented-minimum',
    db: 'pmc',
    query: 'col*',
    expect: { rule: 'MIN_TRUNCATION_LENGTH', severity: 'error' },
    // Documentation-only: live col*[body] still expands in PMC, so there is
    // no observable failure to probe; the guide states the 4-char minimum.
    source: PMC_GUIDE,
  },
  {
    id: 'tp-pmc-truncation-in-phrase-returns-nothing',
    db: 'pmc',
    query: '"drug elut* stent*"[body]',
    expect: { rule: 'TRUNCATION_IN_PHRASE', severity: 'warning' },
    source: PMC_GUIDE,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pmc', '"drug elut* stent*"[body]');
      return { ok: r.count === 0, evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pmc-proximity-body-recognised',
    db: 'pmc',
    query: '"stent thrombosis"[body:~3]',
    expect: { notRule: 'PROXIMITY_FIELD_NOT_SUPPORTED' },
    source: PMC_GUIDE,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pmc', '"stent thrombosis"[body:~3]');
      return { ok: /:~3\]/.test(r.translation) && r.count > 1000, evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pmc-proximity-ab-falls-back-to-all-fields',
    db: 'pmc',
    query: '"stent thrombosis"[ab:~3]',
    expect: { rule: 'PROXIMITY_FIELD_NOT_SUPPORTED', severity: 'error' },
    source: PMC_GUIDE,
    probe: async ({ ncbi, ncbiFellBackToAllFields }) => {
      const r = await ncbi('pmc', '"stent thrombosis"[ab:~3]');
      return { ok: ncbiFellBackToAllFields(r) && !/~3/.test(r.translation), evidence: ncbiEvidence(r) };
    },
  },
  {
    id: 'tp-pmc-proximity-with-wildcard',
    db: 'pmc',
    query: '"stent thromb*"[body:~3]',
    expect: { rule: 'PROXIMITY_WITH_WILDCARD', severity: 'warning' },
    // Documentation-only: the guide says no wildcards in proximity searches;
    // live PMC keeps [body:~3] in the translation, so nothing clean to probe.
    source: PMC_GUIDE,
  },
  {
    id: 'tp-pmc-tilde-proximity-not-recognised',
    db: 'pmc',
    query: '"stent thrombosis"~5',
    expect: { rule: 'TILDE_PROXIMITY_NOT_SUPPORTED', severity: 'error' },
    source: PMC_GUIDE,
    probe: async ({ ncbi }) => {
      const r = await ncbi('pmc', '"stent thrombosis"~5');
      return { ok: /\[UID\]/.test(r.translation) || r.count === 0, evidence: ncbiEvidence(r) };
    },
  },

  // ------------------------------------------------------------ Europe PMC
  {
    id: 'tp-epmc-truncation-no-minimum',
    db: 'europe-pmc',
    query: 'st*',
    expect: { clean: true },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      const r = await europePmc('BODY:st*');
      return { ok: r.count > 1000000, evidence: `BODY:st* = ${r.count} (status ${r.status})` };
    },
  },
  {
    id: 'tp-epmc-truncation-in-phrase-returns-nothing',
    db: 'europe-pmc',
    query: '"drug elut* stent*"',
    expect: { rule: 'TRUNCATION_IN_PHRASE', severity: 'error' },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      const wild = await europePmc('BODY:"drug elut* stent*"');
      const plain = await europePmc('BODY:"drug eluting stent"');
      return { ok: wild.count === 0 && plain.count > 0, evidence: `wildcard=${wild.count} plain=${plain.count}` };
    },
  },
  {
    id: 'tp-epmc-question-mark-matches-no-variants',
    db: 'europe-pmc',
    query: 'wom?n',
    expect: { rule: 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED', severity: 'error' },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      const q = await europePmc('BODY:wom?n');
      const women = await europePmc('BODY:women');
      return { ok: q.count !== null && women.count > 100 * q.count, evidence: `wom?n=${q.count} women=${women.count}` };
    },
  },
  {
    id: 'tp-epmc-left-truncation-unusable',
    db: 'europe-pmc',
    query: '*stent',
    expect: { rule: 'LEFT_TRUNCATION_NOT_SUPPORTED', severity: 'error' },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      // 29 Nov 2026 morning: HTTP 503. Later the same day: a hit count ~50x
      // that of BODY:stent, i.e. not a suffix search. Either way, unusable.
      const left = await europePmc('BODY:*stent');
      const plain = await europePmc('BODY:stent');
      const ok = left.status >= 500 || (left.count !== null && left.count > 10 * plain.count);
      return { ok, evidence: `*stent status ${left.status} count ${left.count}, stent=${plain.count}` };
    },
  },
  {
    id: 'tp-epmc-tilde-proximity-works',
    db: 'europe-pmc',
    query: '"stent thrombosis"~5',
    expect: { clean: true },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      // A ~5 window matches more than the exact phrase
      const prox = await europePmc('"stent thrombosis"~5');
      const exact = await europePmc('"stent thrombosis"');
      return { ok: prox.count > exact.count && exact.count > 0, evidence: `~5=${prox.count} exact=${exact.count}` };
    },
  },
  {
    id: 'tp-epmc-tilde-proximity-with-field',
    db: 'europe-pmc',
    query: 'TITLE:"stent thrombosis"~5',
    expect: { clean: true },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      const r = await europePmc('TITLE:"stent thrombosis"~5');
      return { ok: r.count > 0 && !r.error, evidence: `${r.count} hits (status ${r.status})` };
    },
  },
  {
    id: 'tp-epmc-tilde-proximity-with-wildcard-returns-almost-nothing',
    db: 'europe-pmc',
    query: '"stent thromb*"~5',
    expect: { rule: 'PROXIMITY_WITH_WILDCARD', severity: 'error' },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      const wild = await europePmc('"stent thromb*"~5');
      const plain = await europePmc('"stent thrombosis"~5');
      return { ok: wild.count !== null && plain.count > 100 * wild.count, evidence: `wildcard=${wild.count} plain=${plain.count}` };
    },
  },
  {
    id: 'tp-epmc-mixed-booleans-lucene-precedence',
    db: 'europe-pmc',
    query: 'stent OR thrombosis AND restenosis',
    expect: { rule: 'MIXED_BOOLEANS_NO_PARENS', severity: 'warning' },
    source: EPMC_API,
    probe: async ({ europePmc }) => {
      // Neither left-to-right nor AND-before-OR
      const bare = await europePmc('stent OR thrombosis AND restenosis');
      const ltr = await europePmc('(stent OR thrombosis) AND restenosis');
      const std = await europePmc('stent OR (thrombosis AND restenosis)');
      return {
        ok: bare.count > 0 && bare.count !== ltr.count && bare.count !== std.count,
        evidence: `bare=${bare.count} left-to-right=${ltr.count} AND-first=${std.count}`,
      };
    },
  },

  // ----------------------------------------------------- ClinicalTrials.gov
  {
    id: 'tp-ctgov-truncation-accepted-but-unreliable',
    db: 'clinicaltrials',
    query: 'sten*',
    expect: { rule: 'TRUNCATION_UNDOCUMENTED', severity: 'warning' },
    source: CTGOV_API,
    probe: async ({ ctgov }) => {
      // Accepted (200), but stent* does not add anything over stent and
      // sten* matches far fewer studies than stent: it does not expand.
      const stent = await ctgov('stent');
      const stentStar = await ctgov('stent*');
      const stenStar = await ctgov('sten*');
      return {
        ok: stentStar.status === 200 && stenStar.status === 200 && stentStar.count === stent.count && stenStar.count < stent.count,
        evidence: `stent=${stent.count} stent*=${stentStar.count} sten*=${stenStar.count}`,
      };
    },
  },
  {
    id: 'tp-ctgov-question-mark-matches-nothing',
    db: 'clinicaltrials',
    query: 'wom?n',
    expect: { rule: 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED', severity: 'error' },
    source: CTGOV_API,
    probe: async ({ ctgov }) => {
      const q = await ctgov('wom?n');
      const women = await ctgov('women');
      return { ok: q.count === 0 && women.count > 0, evidence: `wom?n=${q.count} women=${women.count}` };
    },
  },

  // --------------------------------------------- Cochrane (documentation)
  {
    id: 'tp-cochrane-two-wildcards-in-one-word',
    db: 'cochrane',
    query: 'leuk*mia*',
    expect: { rule: 'MULTIPLE_WILDCARDS_IN_WORD', severity: 'error' },
    source: COCHRANE_GUIDE,
  },
  {
    id: 'tp-cochrane-question-mark-with-one-star',
    db: 'cochrane',
    query: 'wom?n*',
    expect: { clean: true },
    source: COCHRANE_GUIDE,
  },
  {
    id: 'tp-cochrane-three-char-root',
    db: 'cochrane',
    query: 'leu*',
    expect: { clean: true },
    source: COCHRANE_GUIDE,
  },
  {
    id: 'tp-cochrane-two-char-root-too-short',
    db: 'cochrane',
    query: 'le*',
    expect: { rule: 'MIN_TRUNCATION_LENGTH', severity: 'error' },
    source: COCHRANE_GUIDE,
  },
];
