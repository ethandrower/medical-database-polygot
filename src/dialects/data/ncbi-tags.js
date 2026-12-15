/**
 * PubMed and PMC search field tags.
 *
 * Every tag here was checked live against NCBI E-utilities esearch on
 * 29 Nov 2026 (official einfo names: 15 Dec 2026): a tag counts as recognised when NCBI's query translation
 * keeps it, and as unknown when NCBI rewrites the term as an All Fields
 * search. Both databases silently ignore unknown tags, which is why the
 * validator must reject them. Sources:
 *   https://pubmed.ncbi.nlm.nih.gov/help/#search-tags
 *   https://pmc.ncbi.nlm.nih.gov/about/userguide/
 *
 * Tags are compared lowercased with internal whitespace collapsed, so
 * [MeSH Terms], [mesh terms] and [MESH  TERMS] are the same tag.
 */

/** Tags recognised by both PubMed and PMC. */
const SHARED = [
  // short forms
  'all', 'ad', 'au', 'auid', 'cois', 'cn', 'crdt', 'rn', 'ed', 'edat', 'filter',
  'sb', '1au', 'fau', 'fir', 'gr', 'ir', 'ip', 'iss', 'ta', 'la', 'lastau',
  'lauth', 'fauth', 'lid', 'majr', 'sh', 'mh', 'mesh', 'lr', 'jid', 'pg',
  'pmid', 'uid', 'dp', 'pdat', 'epdat', 'ppdat', 'nm', 'tw', 'ti', 'tiab', 'vi',
  'vol',
  // long forms
  'all fields', 'affiliation', 'author', 'journal', 'language', 'mesh terms',
  'mesh major topic', 'mesh subheading', 'subheading', 'publication date',
  'subset', 'supplementary concept', 'text word', 'title', 'title/abstract',
  // official names from NCBI einfo; PubMed writes these itself in Advanced
  // Search and Search Details, e.g. "2015"[Date - Publication]
  'author - corporate', 'author - first', 'author - full', 'author - identifier',
  'author - last', 'conflict of interest statements', 'date - create',
  'date - entry', 'date - modification', 'date - publication', 'ec/rn number',
  'editor', 'electronic publication date', 'grants and funding', 'investigator',
  'issue', 'location id', 'pagination', 'print publication date', 'volume',
  // einfo field codes
  'affl', 'coln', 'ecno', 'epdt', 'faut', 'filt', 'finv', 'full', 'grnt', 'jour',
  'lang', 'laut', 'mdat', 'page', 'pid', 'ppdt', 'subh', 'subs', 'titl',
];

/** PubMed only: citation-level fields PMC does not index. */
const PUBMED_ONLY = [
  'aid', 'book', 'dcom', 'isbn', 'mhda', 'ot', 'ps', 'pa', 'pl', 'pt', 'pubn',
  'si', 'tt',
  'other term', 'publication type',
  'author cluster id', 'date - completion', 'date - mesh', 'extended pmid',
  'pharmacological action', 'place of publication', 'publisher', 'publisher id',
  'secondary source id', 'subject - personal name', 'transliterated title',
  'aucl', 'cdat', 'cnty', 'eid', 'otrm', 'papx', 'ptyp', 'word',
];

/** PMC only: full-text and section fields of the article itself. */
const PMC_ONLY = [
  'body', 'meth', 'capt', 'refr', 'refa', 'sect', 'ack', 'das', 'pmcrdat',
  'pubdate',
  'body - all words', 'methods', 'figure/table caption', 'reference',
  'section title',
  'acknowledgments', 'article identifier', 'caption', 'citation',
  'data availability', 'pmc live date', 'reference author',
  'arti', 'cit', 'dso', 'methkwd', 'pmclivedate',
];

export const PUBMED_TAGS = [...SHARED, ...PUBMED_ONLY];
export const PMC_TAGS = [...SHARED, ...PMC_ONLY];

/** Tags that accept the :noexp modifier (checked live). */
export const PUBMED_NOEXP_TAGS = ['mh', 'mesh', 'majr', 'sh', 'pt', 'mesh terms', 'mesh major topic', 'mesh subheading', 'publication type'];
export const PMC_NOEXP_TAGS = ['mh', 'mesh', 'majr', 'sh', 'mesh terms', 'mesh major topic', 'mesh subheading'];

/**
 * Hand-written hints for tags people commonly type that do not exist.
 * Keyed by the unknown tag; value is the replacement to suggest.
 */
export const PUBMED_TAG_HINTS = {
  ab: '[tiab]; there is no abstract-only tag',
  abstract: '[tiab]; there is no abstract-only tag',
  coi: '[cois]',
  pubdate: '[dp]',
  kw: '[ot] (author keywords)',
  keyword: '[ot] (author keywords)',
  // PMC full-text fields: PubMed indexes citations only, never article text.
  ...Object.fromEntries(['body', 'meth', 'capt', 'refr', 'refa', 'sect', 'ack', 'das', 'body - all words', 'methods', 'figure/table caption', 'reference', 'section title', 'acknowledgments', 'caption', 'data availability'].map(
    (t) => [t, `[tiab] here; PubMed has no full text. To search the article text, run this term in PMC ([${t}]) or Europe PMC (BODY:)`],
  )),
};

export const PMC_TAG_HINTS = {
  ab: '[tiab]; there is no abstract-only tag',
  abstract: '[tiab]; there is no abstract-only tag',
  coi: '[cois] (PMC documents [coi] but only [cois] works)',
  pt: 'a filter such as "review"[filter]; PMC has no publication type tag',
  ot: '[tiab] or [body]; PMC has no author keyword tag',
  collection: '[filter]',
  license: '"cc by license"[filter] and the other license filters',
  article_property: 'an article property filter such as hasabstract',
};
