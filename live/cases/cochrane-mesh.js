/**
 * Cochrane Library Search Manager MeSH syntax: [mh Term], [mh ^"Term"],
 * [mh Term/AE]. Cochrane has no public search API, so these cases are
 * documentation-only (no probe).
 *
 * Search Manager help: "MeSH searches can be entered directly in the Search
 * Manager, and they must be placed in square brackets, [ ], to be recognized."
 * The Cochrane Library search syntax PDF documents ^ (single term, do not
 * explode) and /qualifier subheadings.
 */

const HELP = 'https://www.cochranelibrary.com/search-manager-help';
const SYNTAX_PDF =
  'https://www.cochranelibrary.com/documents/20182/439199364/Cochrane+Library+search+Syntax.pdf/43b2dbcd-651d-2ecd-fe83-c940dfda5fdc';

export const cochraneMesh = [
  {
    id: 'cochrane-mesh-brackets-single-word',
    db: 'cochrane',
    query: '[mh Stents]',
    expect: { clean: true },
    source: HELP,
  },
  {
    id: 'cochrane-mesh-brackets-or-noexplode-phrase',
    db: 'cochrane',
    query: '[mh Stents] OR [mh ^"Drug-Eluting Stents"]',
    expect: { clean: true },
    source: `${HELP} ; ${SYNTAX_PDF}`,
  },
  {
    id: 'cochrane-mesh-brackets-subheading',
    db: 'cochrane',
    query: '[mh Stents/AE]',
    expect: { clean: true },
    source: SYNTAX_PDF,
  },
  {
    id: 'cochrane-mesh-brackets-with-colon-fields',
    db: 'cochrane',
    query: '([mh "Drug-Eluting Stents"] OR (stent thrombosis):ti,ab) AND #1',
    expect: { clean: true },
    source: HELP,
  },
  {
    id: 'cochrane-pubmed-style-mh-not-recognised',
    db: 'cochrane',
    query: '"Stents"[mh]',
    expect: { rule: 'BRACKET_FIELD_TAG_NOT_SUPPORTED', severity: 'error' },
    source: HELP,
  },
];
