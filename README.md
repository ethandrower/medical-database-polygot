# search-syntax-validator

Cross-database medical search query syntax validator. Validates queries against 7 medical databases simultaneously, detecting conflicts and providing actionable fix suggestions before researchers run their searches.

**Live Demo:** Open `docs/index.html` locally or via GitHub Pages.

---

## Why This Exists

Different medical databases use incompatible query syntax:

| Feature | PubMed | Cochrane | ClinicalTrials.gov | Google Scholar |
|---------|--------|----------|--------------------|----------------|
| Field tags | `[ti]` | `:ti` | `AREA[Title]` | `intitle:` |
| MeSH | `"Stents"[mh]` | `[mh Stents]`, `[mh ^"Drug-Eluting Stents"]` | None | None |
| Truncation | `canc*` (4+ chars) | `can*` (3+ chars) | Accepted, undocumented | Not supported |
| Wildcards | Right only, also in phrases | All types, one `*` per word | None (`?` matches nothing) | None |
| `NOT` operator | Supported | Supported | Supported | **Not supported** |
| Query length | Unlimited | Unlimited | Unlimited | **256 chars max** |
| Operator precedence | Left-to-right | NOT > AND > OR | NOT > AND > OR | Undocumented |

This library catches these conflicts at authoring time, not after a failed search.

---

## Installation

```bash
npm install
```

The package has no runtime dependencies — only `vitest` for development testing.

> **Node.js requirement:** v18+ (uses ES modules)

---

## Usage

### As a Library (ES Module)

```javascript
import { validate } from './src/index.js';

const result = validate('cancer[ti] AND therapy*', ['pubmed', 'cochrane', 'google-scholar']);

console.log(result.violations);
// [
//   {
//     rule: 'BRACKET_FIELD_TAG_NOT_SUPPORTED',
//     message: 'Bracket-style field tags like [ti] are not supported in Cochrane',
//     severity: 'error',
//     databases: ['cochrane'],
//     start: 7,
//     end: 11,
//     suggestion: 'Use :ti instead'
//   },
//   {
//     rule: 'TRUNCATION_NOT_SUPPORTED',
//     severity: 'error',
//     databases: ['google-scholar'],
//     ...
//   }
// ]
```

### Validate Against All Databases

```javascript
import { validate, getAvailableDialects } from './src/index.js';

const allDbs = getAvailableDialects(); // ['pubmed', 'pmc', 'cochrane', 'clinicaltrials', 'google-scholar', 'europe-pmc', 'embase', 'medline-ovid', 'embase-ovid', 'embase-com']
const result = validate('cancer[ti] AND "gene therapy"[mesh]', allDbs);
```

### Access Lower-Level APIs

```javascript
import { tokenize } from './src/core/tokenizer.js';
import { parse } from './src/core/parser.js';
import { validatePhase2 } from './src/core/validator.js';
import { getDialect } from './src/dialects/index.js';

// Tokenize only
const tokens = tokenize('cancer AND therapy');

// Parse to AST + structural errors
const { ast, violations } = parse(tokens);

// Dialect-specific validation
const dialect = getDialect('cochrane');
const phase2Violations = validatePhase2(tokens, ast, [dialect]);
```

---

## Supported Databases

| ID | Database | Field Tag Style | Truncation | Key Limits |
|----|----------|----------------|------------|------------|
| `pubmed` | PubMed | `[ti]`, `[mesh]` | Right (`term*`) | MeSH supported |
| `pmc` | PubMed Central | `[ti]` | Right (4+ char min) | Full-text search |
| `cochrane` | Cochrane Library | `:ti`, `:ab`, `[mh Term]` | All types | No smart quotes |
| `clinicaltrials` | ClinicalTrials.gov | `AREA[Title]` | None | No truncation |
| `google-scholar` | Google Scholar | `intitle:` | None | 256 char max, no `NOT` |
| `europe-pmc` | Europe PMC | `TITLE:` | Right | No history refs |
| `medline-ovid` | Ovid MEDLINE | `.ti,ab.`, `exp Stents/` | `*` `$` `$N` (end only), `#` `?` | Multi-line; `.kw.`/`.dq.` are Embase-only; no `.tx.` |
| `embase-ovid` | Embase on Ovid | `.ti,ab,kw.`, `exp stent/` | `*` `$` `$N` (end only), `#` `?` | Multi-line; `.nm.` is MEDLINE-only; no `.tx.` |
| `embase-com` | Embase.com | `:ti,ab,kw`, `'stent'/exp` | `*` (3+ chars), `?`, `$` | `NEAR/n`, `NEXT/n`; left-to-right booleans |
| `embase` | Embase (auto-detect) | — | — | Alias: validates as `embase-ovid` or `embase-com` |

### Ovid and Embase

CiteMed never runs Embase or Ovid searches itself: users run them on Ovid or on
Embase.com and upload a RIS export. The validator checks the string they will paste.

**`embase` auto-detects the platform.** If the query has an Ovid marker it is
validated as `embase-ovid`, otherwise as `embase-com`. Ovid markers: a dot field
suffix (`.ti,ab.`, `.tw`), a trailing-slash heading (`exp Stents/`, `Stents/ae`),
`adj`/`adjN`, line-number references (`1 or 2`, `or/1-5`, `limit 5 to ...`) and
`$N`. A bare `$` counts only when there is no Embase.com marker, because
Embase.com also has a `$` wildcard. The choice is reported, and violations name the
concrete dialect:

```javascript
const r = validate('exp Stents/ or stent.tx.', ['embase']);
r.detectedPlatforms;          // { embase: 'embase-ovid' }
r.violations[0].databases;    // ['embase-ovid']
```

**Multi-line Ovid strategies.** Pass the whole strategy as one string, one Ovid
line per text line. Each non-empty line is a set, numbered from 1 (blank lines
don't count). A line may start with its own printed number (`3 exp Stents/` or
`3. exp Stents/`). A set reference (`1 or 2`, `or/1-5`, `limit 6 to ...`,
`remove duplicates from 7`) must point at an earlier line, or it is
`OVID_SET_REF_UNDEFINED`. Ovid tokens carry `line`, the set number.

**Own grammars.** Ovid and Embase.com have their own tokenizer modes:
`tokenize(query, { mode: 'ovid' })` and `{ mode: 'embase-com' }`. `validate()`
picks the mode from each dialect, tokenizes once per mode, and runs each mode's
structural and database checks. When modes are mixed, structural violations name
their dialects too, and the result carries `tokensByMode`. The default tokenizer
and the six existing dialects are unchanged (see the golden regression test).

Supported Ovid syntax: field suffixes on a term, phrase or group
(`(stent* adj3 thromb*).ti,ab.`); `exp`, `*` focus and `/ae,co` subheadings on
headings, including unquoted multi-word headings; `.fs.` floating subheadings;
`$`, `*`, `$N`, `*N` right truncation, `#` and `?` wildcards; `adj`/`adjN`;
case-insensitive `and`/`or`/`not`; `or/1-5`; `limit` and `remove duplicates`;
`/freq=N`; optional quotes. Rule sources, and the rules that could not be checked
against a source (marked `UNVERIFIED`), are listed in `src/core/ovid-rules.js`,
`src/core/embase-com-rules.js` and the dialect files.

---

## Validation Result

```typescript
interface ValidationResult {
  query: string;
  databases: string[];
  violations: Violation[];
  structurallyComplete: boolean; // false if unmatched quotes/parens
  tokens: Token[];
  tokensByMode?: { default?: Token[]; ovid?: Token[]; 'embase-com'?: Token[] }; // when grammars are mixed
  detectedPlatforms?: Record<string, string>; // e.g. { embase: 'embase-ovid' }, only when an alias was used
}

interface Violation {
  rule: string;           // e.g. 'TRUNCATION_NOT_SUPPORTED'
  message: string;        // Human-readable description
  severity: 'error' | 'warning' | 'info';
  databases: string[];    // Which databases triggered this
  start: number;          // Character offset in original query
  end: number;
  suggestion?: string;    // Optional fix hint
}
```

Violations with the same position are automatically merged across databases — one violation card per problem, listing all affected databases.

---

## Running Tests

```bash
npm test              # Run all 450+ tests once
npm run test:watch    # Watch mode for development
```

Tests cover:
- All 16 token types (operators, field tags, wildcards, proximity operators, etc.)
- Structural validation (unmatched quotes, parens, operator placement)
- All ~30 database-specific rules
- Cross-database conflict matrix

---

## Interactive Demo

The `docs/` folder contains a browser-based demo UI. This folder is named `docs/` because GitHub Pages requires it — it is **not** written documentation.

### Run locally

```bash
# Option 1: Python (no install needed)
python3 -m http.server 8000
# Open http://localhost:8000/docs/index.html

# Option 2: Node
npx serve .
# Open http://localhost:3000/docs/index.html
```

### Rebuild the demo bundle

When you change library source files, rebuild the browser bundle:

```bash
npm run build:docs
# Regenerates docs/validator-bundle.js
```

The bundle is a self-contained IIFE — no build tools or bundlers are needed to use it.

---

## Adding a New Database

1. Create `src/dialects/newdb.js` using an existing dialect as a template (e.g. [europe-pmc.js](src/dialects/europe-pmc.js))
2. Export it from `src/dialects/index.js`
3. Add test cases to `src/__tests__/comprehensive.test.js`
4. Rebuild the demo bundle: `npm run build:docs`

Minimum dialect config:

```javascript
export const newdb = {
  id: 'newdb',
  name: 'New Database',
  requiresUppercaseBooleans: true,
  supportsRightTruncation: false,
  supportsLeftTruncation: false,
  supportsInternalWildcard: false,
  supportsSingleCharWildcard: false,
  minTruncationLength: 0,
  fieldTagStyle: [],          // 'bracket', 'colon', 'prefix', 'area'
  allowedBracketTags: [],
  allowedColonTags: [],
  allowedPrefixTags: [],
  supportsMesh: false,
  supportsPubmedProximity: false,
  supportsNearOperator: false,
  supportsNextOperator: false,
  supportsHistoryRefs: false,
  forbidsSmartQuotes: false,
  maxQueryLength: 0,          // 0 = unlimited
  supportsNotOperator: true,
  operatorPrecedence: 'NOT > AND > OR',
  rules: {},
};
```

---

## Project Structure

```
medical-search-polygot/
├── src/
│   ├── index.js              # Public API (validate, tokenize, parse, dialects)
│   ├── core/
│   │   ├── tokenizer.js      # Lexer — converts query string to token stream
│   │   ├── parser.js         # Recursive descent parser + structural validation
│   │   ├── validator.js      # Database-specific rule engine
│   │   ├── ovid-tokenizer.js # Ovid tokenizer mode
│   │   ├── ovid-rules.js     # Ovid structural + platform rules
│   │   └── embase-com-rules.js # Embase.com rules
│   ├── dialects/
│   │   ├── index.js          # Dialect registry
│   │   ├── pubmed.js
│   │   ├── pmc.js
│   │   ├── cochrane.js
│   │   ├── clinicaltrials.js
│   │   ├── google-scholar.js
│   │   ├── europe-pmc.js
│   │   ├── medline-ovid.js   # Ovid MEDLINE
│   │   ├── embase-ovid.js    # Embase on Ovid
│   │   ├── ovid-common.js    # Shared Ovid config and field codes
│   │   ├── embase-com.js     # Embase.com
│   │   └── embase.js         # `embase` auto-detect alias
│   ├── types/
│   │   └── index.d.ts        # TypeScript type definitions
│   └── __tests__/
│       ├── validator.test.js         # Core unit tests
│       ├── comprehensive.test.js    # Cross-database conflict matrix
│       ├── ovid-embase.test.js      # Ovid / Embase.com, alias, mixed, regression golden
│       └── fixtures/                # Published strategies, default-mode golden
├── docs/                     # GitHub Pages demo UI (NOT written documentation)
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   └── validator-bundle.js   # Auto-generated — do not edit manually
├── scripts/
│   └── build-docs.js         # Generates docs/validator-bundle.js
└── package.json
```

---

## Known Limitations

- **Ovid / Embase.com field lists** — the allow-lists cover the common codes; rarer valid codes may be reported as unknown (Ovid: error; Embase.com: warning). Codes not confirmed against a fetched source are marked `UNVERIFIED` in the dialect files.
- **Demo bundle** — `docs/validator-bundle.js` is not rebuilt for the Ovid/Embase.com dialects: `scripts/build-docs.js` hard-codes its file list and its own `validate()`, so it needs extending first.
- **Unrecognized field tags** — A valid tag style with an unrecognized tag name (e.g. `[invalidfield]` in PubMed) is not flagged.
- **Implicit AND** — Queries like `cancer therapy` (no explicit AND) are parsed correctly but operator precedence differences between databases are not warned about.

---

## License

UNLICENSED — Internal CiteMed use only.

---

## Live Conformance Tests

Every rule here describes how a real database behaves, and databases change.
`live/cases/` pins each fact to what the validator must say about the same query:

- **Offline (in `npm test`):** the validator's verdict for each case.
- **Live (`npm run test:live`):** each case's probe against the public NCBI
  E-utilities (PubMed, PMC), Europe PMC REST and ClinicalTrials.gov v2 APIs.
  Run it before changing a rule and periodically to catch drift. Pass a filter
  to run a subset: `npm run test:live -- epmc`.

A failing probe means the database changed; a failing validator check means
the rule is wrong. Cochrane, Ovid, Embase.com and Google Scholar have no
public API, so their cases cite documentation instead of probing.

### Field Tag Allow-Lists

Every field tag is checked against the database's real list (rule `UNKNOWN_FIELD_TAG`):

- **PubMed and PMC** (`src/dialects/data/ncbi-tags.js`): verified live against E-utilities.
  Both databases silently ignore an unknown tag and search All Fields, so a typo quietly
  broadens the search. Re-check the whole list with `npm run verify:ncbi-tags`.
- **ClinicalTrials.gov** (`src/dialects/data/ctgov-areas.js`): generated from the API v2
  metadata with `npm run update:ctgov-areas`. Unknown areas make the API reject the query.
  Area names are case-sensitive.
- **Cochrane**: `:ti`, `:ab`, `:kw` and comma combinations are documented; the other
  labels are not yet confirmed, so unknown labels are a warning.

### Full-Text Searching

`getFullTextFields(dbId)` lists the fields that search beyond title and abstract,
for UIs that offer body or full-text tagging:

- **PMC:** `[body]`, `[meth]`, `[capt]`, `[refr]`, `[sect]`, `[ack]`, `[das]`, `[cois]`,
  proximity in the body (`"a b"[body:~5]`) and `"open access"[filter]`.
- **Europe PMC:** `BODY:`, `INTRO:`, `METHODS:`, `RESULTS:`, `DISCUSS:`, `CONCL:`, `CASE:`,
  `FIG:`, `TABLE:`, `REF:`, `SUPPL:` and more, plus `HAS_FT:Y` and `OPEN_ACCESS:Y`.
  Field names are case-insensitive. The list is generated from the live `/fields`
  endpoint (`npm run update:epmc-fields`).
- **Google Scholar:** full text by default; `intext:` and `allintext:`.
- **PubMed, ClinicalTrials.gov, Embase:** no full text. PubMed full-text tags get a
  suggestion to run the term in PMC or Europe PMC instead.

Traps the validator catches: an unknown Europe PMC field silently returns 0 results,
`HAS_FT:yes` returns 0 (only `Y`/`N` work), and `[tw]` in PMC searches the full text
rather than title and abstract.
