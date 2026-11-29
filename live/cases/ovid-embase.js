/**
 * Ovid MEDLINE, Embase on Ovid and Embase.com.
 *
 * Documentation-only: none of the three platforms has a public search API,
 * so each case cites the guide or published strategy that states the fact
 * and has no `probe`. Facts marked UNVERIFIED in src/ are not pinned here.
 */

const MB_FIELDS = 'https://libguides.lib.umanitoba.ca/ovid/fields';
const MB_SUBJECT = 'https://libguides.lib.umanitoba.ca/ovid/subject';
const MB_SYNTAX = 'https://libguides.lib.umanitoba.ca/SRresourcesForLibrarians/SearchSyntax';
const RU_WORD = 'https://libguides.ru.nl/EmbaseEN/SearchbyWord';
const RU_COMBINE = 'https://libguides.ru.nl/EmbaseEN/CombineSearches';
const SYD = 'https://library.sydney.edu.au/content/dam/library/documents/support/embase_searchingguide.pdf';
const SDU = 'https://www.sdu.dk/-/media/files/bibliotek/pdf/ovid-eng.pdf';
const ELS = 'https://www.elsevier.support/embase/answer/can-i-use-boolean-operators-wildcards-and-proximity-operators-in-embase';
const UW = 'https://guides.lib.uw.edu/embase/search';
const CD013508 = 'Ski et al., Cochrane Database Syst Rev 2024, doi:10.1002/14651858.CD013508.pub3 (PMC10996021), Appendix 1';
const EHJ = 'Koeckerling et al., Eur Heart J 2023, doi:10.1093/eurheartj/ehac722 (PMC10011342), Appendix 1';

export const ovidEmbase = [
  // ---- Ovid (both databases) ----
  {
    id: 'ovid-field-suffix-on-group',
    db: 'medline-ovid',
    query: '(teen* OR adolescen* OR youth OR young).ti,ab,kf.',
    expect: { clean: true },
    source: MB_FIELDS,
  },
  {
    id: 'ovid-kf-author-keywords-in-embase',
    db: 'embase-ovid',
    query: 'influenza.ti,ab,kf.',
    expect: { clean: true },
    source: RU_WORD,
  },
  {
    id: 'ovid-kw-author-keywords-in-embase',
    db: 'embase-ovid',
    query: 'stent.kw.',
    expect: { clean: true },
    source: MB_SYNTAX,
  },
  {
    id: 'ovid-subject-heading-exp-focus',
    db: 'embase-ovid',
    query: 'exp car driving/ or *distracted driving/ or mobile phone/',
    expect: { clean: true },
    source: MB_SUBJECT,
  },
  {
    id: 'ovid-adjn-any-order',
    db: 'embase-ovid',
    query: '(quality ADJ1 life).ti,ab.',
    expect: { clean: true },
    source: RU_COMBINE,
  },
  {
    id: 'ovid-adj-needs-two-operands',
    db: 'medline-ovid',
    query: '(patient adj3).ti,ab.',
    expect: { rule: 'OVID_ADJ_MISSING_OPERAND' },
    source: SDU,
  },
  {
    id: 'ovid-wildcards-hash-and-question',
    db: 'embase-ovid',
    query: 'wom#n or p?ediatric or depress*',
    expect: { clean: true },
    source: SYD,
  },
  {
    id: 'ovid-star-only-at-end-of-word',
    db: 'embase-ovid',
    query: 'sul*ur.ti.',
    expect: { rule: 'OVID_INTERNAL_TRUNCATION' },
    source: RU_WORD,
  },
  {
    id: 'ovid-no-left-truncation',
    db: 'medline-ovid',
    query: '*glycemia.tw.',
    expect: { rule: 'LEFT_TRUNCATION_NOT_SUPPORTED' },
    source: RU_WORD,
  },
  {
    id: 'ovid-truncation-plus-wildcard-truncates-early',
    db: 'medline-ovid',
    query: 'p?ediatric*.tw.',
    expect: { rule: 'OVID_MIXED_WILDCARDS', severity: 'warning' },
    source: SDU,
  },
  {
    id: 'ovid-lowercase-booleans-are-operators',
    db: 'medline-ovid',
    query: 'exp animals/ not humans.sh.',
    expect: { clean: true },
    source: CD013508,
  },
  {
    id: 'ovid-line-number-combining',
    db: 'medline-ovid',
    query: 'randomized.ab.\nplacebo.ab.\n1 or 2\nlimit 3 to yr="2009-2022"',
    expect: { clean: true },
    source: CD013508,
  },
  {
    id: 'ovid-dollar-truncation',
    db: 'embase-ovid',
    query: '(doubl$ adj blind$).tw.',
    expect: { clean: true },
    source: CD013508,
  },
  {
    id: 'ovid-floating-subheading-and-language',
    db: 'medline-ovid',
    query: "(mo.fs OR 'Mortality'/) AND (english).lg",
    expect: { clean: true },
    source: EHJ,
  },
  {
    id: 'ovid-no-full-text-field',
    db: 'embase-ovid',
    query: 'stent.tx.',
    expect: { rule: 'OVID_FULL_TEXT_FIELD' },
    source: 'Ovid MEDLINE and Embase are bibliographic databases; .tx. belongs to Ovid full-text collections (Journals@Ovid). Field lists: ' + MB_FIELDS,
  },

  // ---- Embase.com ----
  {
    id: 'embase-com-emtree-and-proximity',
    db: 'embase-com',
    query: "'stent thrombosis'/exp OR (stent* NEAR/3 thromb*):ti,ab,kw",
    expect: { clean: true },
    source: UW,
  },
  {
    id: 'embase-com-next-ordered',
    db: 'embase-com',
    query: 'cancer* NEXT/4 cell* NEXT/6 therapy',
    expect: { clean: true },
    source: ELS,
  },
  {
    id: 'embase-com-three-chars-before-star',
    db: 'embase-com',
    query: 'st*:ti',
    expect: { rule: 'MIN_TRUNCATION_LENGTH' },
    source: ELS,
  },
  {
    id: 'embase-com-no-leading-wildcard',
    db: 'embase-com',
    query: '*glycemia',
    expect: { rule: 'LEFT_TRUNCATION_NOT_SUPPORTED' },
    source: ELS,
  },
  {
    id: 'embase-com-wildcards-star-question-dollar',
    db: 'embase-com',
    query: 'sul*ur OR sulf?nyl OR group$',
    expect: { clean: true },
    source: ELS,
  },
  {
    id: 'embase-com-left-to-right-booleans',
    db: 'embase-com',
    query: 'stent AND thrombosis OR occlusion',
    expect: { rule: 'MIXED_BOOLEANS_NO_PARENS', severity: 'warning' },
    source: ELS,
  },
  {
    id: 'embase-com-history-refs',
    db: 'embase-com',
    query: '#2 AND #6',
    expect: { clean: true },
    source: UW,
  },
  {
    id: 'embase-com-rejects-ovid-suffix',
    db: 'embase-com',
    query: 'stent.ti,ab.',
    expect: { rule: 'EMBASE_COM_OVID_SYNTAX' },
    source: UW,
  },

  // ---- Auto-detect alias ----
  {
    id: 'embase-alias-detects-ovid',
    db: 'embase',
    query: 'exp stent/ or stent*.tw.',
    expect: { clean: true },
    source: CD013508,
  },
  {
    id: 'embase-alias-detects-embase-com',
    db: 'embase',
    query: "'stent'/exp OR stent*:ab,ti,kw",
    expect: { clean: true },
    source: EHJ,
  },
];
