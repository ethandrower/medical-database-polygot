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

const allDbs = getAvailableDialects(); // ['pubmed', 'pmc', 'cochrane', 'clinicaltrials', 'google-scholar', 'europe-pmc', 'embase']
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
| `embase` | Embase | *(placeholder)* | Right | Dot-style tags not yet supported |

---

## Validation Result

```typescript
interface ValidationResult {
  query: string;
  databases: string[];
  violations: Violation[];
  structurallyComplete: boolean; // false if unmatched quotes/parens
  tokens: Token[];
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
npm test              # Run all 244+ tests once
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
│   │   └── validator.js      # Database-specific rule engine
│   ├── dialects/
│   │   ├── index.js          # Dialect registry
│   │   ├── pubmed.js
│   │   ├── pmc.js
│   │   ├── cochrane.js
│   │   ├── clinicaltrials.js
│   │   ├── google-scholar.js
│   │   ├── europe-pmc.js
│   │   └── embase.js         # Placeholder — dot-style tags not yet implemented
│   ├── types/
│   │   └── index.d.ts        # TypeScript type definitions
│   └── __tests__/
│       ├── validator.test.js         # Core unit tests
│       └── comprehensive.test.js    # Cross-database conflict matrix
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

- **Embase** — Dot-style field tags (`.ti.`, `.ab.`, `.ti,ab.`) are not yet tokenized. The dialect config exists but validation is incomplete.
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
