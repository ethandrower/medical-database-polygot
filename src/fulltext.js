/**
 * Full-text and article-section search fields, per database.
 *
 * For UIs that offer "search the article body" tagging: getFullTextFields()
 * says which databases can search beyond title/abstract and with what syntax.
 * Every `syntax` here passes the validator for its database.
 *
 * Evidence (29 Nov 2026):
 *   PMC: PMC User Guide field table (descriptions quoted from it) and live
 *        E-utilities translations.
 *   Europe PMC: field names from the live /fields endpoint; each section
 *        field returned hits live. Europe PMC's syntax help pages refuse
 *        automated fetches, so descriptions are inferred from the field
 *        names (verified: false).
 *   Google Scholar: searches full text by default; intext:/allintext: are
 *        Google operators Scholar accepts (verified: false).
 *   PubMed, ClinicalTrials.gov, Embase, Ovid MEDLINE: no full-text search.
 */

/**
 * @typedef {Object} FullTextField
 * @property {string} syntax       How to apply it to a term, with "term" as placeholder.
 * @property {string} label        Short human label.
 * @property {string} description  What it searches.
 * @property {'body'|'section'|'filter'} kind
 *   body = the whole article text; section = one part of it;
 *   filter = restrict to records that have full text.
 * @property {boolean} verified    Description confirmed by official documentation.
 */

/** @type {Record<string, FullTextField[]>} */
export const FULL_TEXT_FIELDS = {
  pmc: [
    { syntax: 'term[body]', label: 'Body - All Words', kind: 'body', verified: true, description: 'All words and numbers in the body of the article, except the abstract and references.' },
    { syntax: 'term[meth]', label: 'Methods', kind: 'section', verified: true, description: 'Words from the methods section.' },
    { syntax: 'term[capt]', label: 'Figure/Table Caption', kind: 'section', verified: true, description: 'Words and numbers in figure and table captions.' },
    { syntax: 'term[refr]', label: 'Reference', kind: 'section', verified: true, description: 'Words and numbers in the titles in the references section.' },
    { syntax: 'term[sect]', label: 'Section Title', kind: 'section', verified: true, description: 'Words and numbers in section titles.' },
    { syntax: 'term[ack]', label: 'Acknowledgements', kind: 'section', verified: true, description: 'Words in the acknowledgements section.' },
    { syntax: 'term[das]', label: 'Data Availability', kind: 'section', verified: true, description: 'The data availability statement.' },
    { syntax: 'term[cois]', label: 'Conflict of Interest Statement', kind: 'section', verified: true, description: 'The conflict of interest statement.' },
    { syntax: '"term1 term2"[body:~5]', label: 'Body proximity', kind: 'body', verified: true, description: 'Terms within N words of each other, in any order, in the article body.' },
    { syntax: '"open access"[filter]', label: 'Open Access Subset', kind: 'filter', verified: true, description: 'Articles licensed for reuse (the PMC Open Access Subset).' },
  ],
  'europe-pmc': [
    { syntax: 'BODY:term', label: 'Body', kind: 'body', verified: false, description: 'The full article text.' },
    { syntax: 'INTRO:term', label: 'Introduction', kind: 'section', verified: false, description: 'The introduction section.' },
    { syntax: 'METHODS:term', label: 'Methods', kind: 'section', verified: false, description: 'The methods section.' },
    { syntax: 'RESULTS:term', label: 'Results', kind: 'section', verified: false, description: 'The results section.' },
    { syntax: 'DISCUSS:term', label: 'Discussion', kind: 'section', verified: false, description: 'The discussion section.' },
    { syntax: 'CONCL:term', label: 'Conclusion', kind: 'section', verified: false, description: 'The conclusion section.' },
    { syntax: 'CASE:term', label: 'Case Report', kind: 'section', verified: false, description: 'The case report section.' },
    { syntax: 'FIG:term', label: 'Figures', kind: 'section', verified: false, description: 'Figure captions.' },
    { syntax: 'TABLE:term', label: 'Tables', kind: 'section', verified: false, description: 'Tables and table captions.' },
    { syntax: 'REF:term', label: 'References', kind: 'section', verified: false, description: 'The reference list.' },
    { syntax: 'SUPPL:term', label: 'Supplementary Material', kind: 'section', verified: false, description: 'Supplementary material.' },
    { syntax: 'ACK_FUND:term', label: 'Acknowledgements and Funding', kind: 'section', verified: false, description: 'Acknowledgements and funding statements.' },
    { syntax: 'DATA_AVAILABILITY:term', label: 'Data Availability', kind: 'section', verified: false, description: 'The data availability statement.' },
    { syntax: 'BODY:"term1 term2"~5', label: 'Body proximity', kind: 'body', verified: false, description: 'Terms within N words of each other in the article body.' },
    { syntax: 'HAS_FT:Y', label: 'Has Full Text', kind: 'filter', verified: false, description: 'Records with full text in Europe PMC.' },
    { syntax: 'OPEN_ACCESS:Y', label: 'Open Access', kind: 'filter', verified: false, description: 'Open access records.' },
  ],
  'google-scholar': [
    { syntax: 'term', label: 'Full text (default)', kind: 'body', verified: false, description: 'Google Scholar searches the full text of indexed articles by default.' },
    { syntax: 'intext:term', label: 'In text', kind: 'body', verified: false, description: 'The term must appear in the article text.' },
    { syntax: 'allintext:term1 term2', label: 'All in text', kind: 'body', verified: false, description: 'Every following term must appear in the article text.' },
  ],
};

/** Databases with no full-text search, and where to go instead. */
export const NO_FULL_TEXT = {
  pubmed: 'PubMed indexes citations (title, abstract, MeSH, keywords), not article text. Use PMC [body] or Europe PMC BODY:.',
  clinicaltrials: 'ClinicalTrials.gov records are trial registrations, not articles; there is no full-text field.',
  embase: 'Embase indexes citations, not article text.',
  cochrane: 'Unlabelled Cochrane searches cover "All text"; whether that includes the full text of reviews is not documented here.',
};

/**
 * Full-text fields for a database id.
 * @param {string} dialectId
 * @returns {{ supported: boolean, fields: FullTextField[], note?: string }}
 */
export function getFullTextFields(dialectId) {
  const fields = FULL_TEXT_FIELDS[dialectId];
  if (fields) return { supported: true, fields };
  return { supported: false, fields: [], ...(NO_FULL_TEXT[dialectId] ? { note: NO_FULL_TEXT[dialectId] } : {}) };
}
