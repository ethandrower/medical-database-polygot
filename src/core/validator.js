/**
 * Validator (Rule Engine) — Phase 2 database-specific validation.
 *
 * Traverses the token stream and checks each token against the rules defined
 * in each selected dialect's configuration object. Produces a list of
 * violations grouped by token+rule across databases.
 *
 * Design decisions (from ECD-1314 architecture comment):
 *   - Config-driven rules — rules are data, not code
 *   - Compute, don't cache — recompute on every change
 *   - Group violations by token+rule — one card per problem listing all affected databases
 *
 * Rule catalog (~28-30 rules) from the Confluence "Search Term Syntax And Errors" doc.
 *
 * @module validator
 */

/** @typedef {import('../types/index.d.ts').Token} Token */
/** @typedef {import('../types/index.d.ts').Violation} Violation */
/** @typedef {import('../types/index.d.ts').DialectConfig} DialectConfig */

/**
 * Run Phase 2 (database-specific) validation against the given dialects.
 *
 * @param {Token[]} tokens - Token stream from the tokenizer.
 * @param {string} query - The original query string.
 * @param {DialectConfig[]} dialects - Dialect configs for all selected databases.
 * @returns {Violation[]} Array of violations, grouped by token+rule across databases.
 */
export function validatePhase2(tokens, query, dialects) {
  /**
   * Intermediate map: "rule::start::end" -> Violation (with databases array)
   * @type {Map<string, Violation>}
   */
  const violationMap = new Map();

  for (const dialect of dialects) {
    const dbViolations = checkDialect(tokens, query, dialect);
    for (const v of dbViolations) {
      const key = `${v.rule}::${v.start}::${v.end}`;
      const existing = violationMap.get(key);
      if (existing) {
        // Merge: add this database to the existing violation
        if (!existing.databases.includes(dialect.id)) {
          existing.databases.push(dialect.id);
        }
        // Keep a dialect-specific suggestion even if an earlier dialect had none
        if (!existing.suggestion && v.suggestion) existing.suggestion = v.suggestion;
      } else {
        violationMap.set(key, { ...v, databases: [dialect.id] });
      }
    }
  }

  return Array.from(violationMap.values());
}

/**
 * Check all rules for a single dialect against the token stream.
 *
 * @param {Token[]} tokens
 * @param {string} query
 * @param {DialectConfig} dialect
 * @returns {Violation[]}
 */
function checkDialect(tokens, query, dialect) {
  /** @type {Violation[]} */
  const violations = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    // --- Boolean operator checks ---
    checkBooleanCase(token, dialect, violations);
    checkNotKeyword(token, dialect, violations);

    // --- Truncation & wildcard checks ---
    checkRightTruncation(token, dialect, violations);
    checkLeftTruncation(token, dialect, violations);
    checkInternalWildcard(token, dialect, violations);
    checkSingleCharWildcard(token, dialect, violations);
    checkMinTruncationLength(token, dialect, violations);
    checkTruncationInPhrase(token, tokens, i, dialect, violations);

    // --- Field tag checks ---
    checkBracketFieldTag(token, tokens, i, dialect, violations);
    checkCochraneMesh(token, dialect, violations);
    checkColonFieldTag(token, dialect, violations);
    checkAreaFieldTag(token, dialect, violations);
    checkPrefixFieldTag(token, dialect, violations);
    checkMeshTag(token, dialect, violations);

    // --- Proximity checks ---
    checkPubmedProximity(token, dialect, violations);
    checkNearOperator(token, dialect, violations);
    checkNextOperator(token, dialect, violations);

    // --- History reference check ---
    checkHistoryRef(token, dialect, violations);

    // --- Smart/curly quotes (Cochrane-specific) ---
    checkSmartQuotes(token, dialect, violations);
  }

  // --- Query-level checks (not per-token) ---
  checkQueryLength(query, dialect, violations);
  checkMixedBooleansWithoutParens(tokens, dialect, violations);

  return violations;
}

// ---------------------------------------------------------------------------
// Boolean rules
// ---------------------------------------------------------------------------

/**
 * Rule: LOWERCASE_BOOLEAN
 * Lowercase boolean operators treated as search terms in most databases.
 */
function checkBooleanCase(token, dialect, violations) {
  if (!dialect.requiresUppercaseBooleans) return;

  const isBoolToken = token.type === 'OPERATOR_AND' ||
                      token.type === 'OPERATOR_OR' ||
                      token.type === 'OPERATOR_NOT';
  if (!isBoolToken) return;

  if (token.value !== token.value.toUpperCase()) {
    violations.push({
      rule: 'LOWERCASE_BOOLEAN',
      message: `Boolean operator must be UPPERCASE — "${token.value}" will be treated as a search term`,
      severity: 'warning',
      databases: [],
      start: token.start,
      end: token.end,
      suggestion: `Use ${token.value.toUpperCase()} instead of ${token.value}`,
    });
  }
}

/**
 * Rule: NOT_KEYWORD_NOT_SUPPORTED
 * Google Scholar does not support the NOT keyword.
 */
function checkNotKeyword(token, dialect, violations) {
  if (dialect.supportsNotKeyword) return;
  if (token.type !== 'OPERATOR_NOT') return;

  violations.push({
    rule: 'NOT_KEYWORD_NOT_SUPPORTED',
    message: 'NOT keyword is not supported — use -term syntax instead',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
    suggestion: 'Replace NOT term with -term',
  });
}

// ---------------------------------------------------------------------------
// Truncation & wildcard rules
// ---------------------------------------------------------------------------

/**
 * Rule: TRUNCATION_NOT_SUPPORTED
 * Google Scholar and ClinicalTrials.gov do not support character-level truncation.
 */
function checkRightTruncation(token, dialect, violations) {
  if (dialect.supportsRightTruncation) return;
  if (token.type !== 'WILDCARD_RIGHT') return;

  violations.push({
    rule: 'TRUNCATION_NOT_SUPPORTED',
    message: 'Does not support truncation/wildcards',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: LEFT_TRUNCATION_NOT_SUPPORTED
 * Only Cochrane supports *term (left truncation).
 */
function checkLeftTruncation(token, dialect, violations) {
  if (dialect.supportsLeftTruncation) return;
  if (token.type !== 'WILDCARD_LEFT') return;

  violations.push({
    rule: 'LEFT_TRUNCATION_NOT_SUPPORTED',
    message: 'Left truncation (*term) is only supported in Cochrane',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: INTERNAL_WILDCARD_NOT_SUPPORTED
 * Only Cochrane supports te*rm (internal wildcard).
 */
function checkInternalWildcard(token, dialect, violations) {
  if (dialect.supportsInternalWildcard) return;
  if (token.type !== 'WILDCARD_INTERNAL') return;

  violations.push({
    rule: 'INTERNAL_WILDCARD_NOT_SUPPORTED',
    message: 'Internal wildcards (e.g., leuk*mia) are only supported in Cochrane',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: SINGLE_CHAR_WILDCARD_NOT_SUPPORTED
 * Only Cochrane supports wom?n (single character wildcard).
 */
function checkSingleCharWildcard(token, dialect, violations) {
  if (dialect.supportsSingleCharWildcard) return;
  if (token.type !== 'WILDCARD_SINGLE') return;

  violations.push({
    rule: 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED',
    message: 'Single character wildcard (?) is only supported in Cochrane',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: MIN_TRUNCATION_LENGTH
 * PMC requires 4 chars before *, Cochrane requires 3.
 */
function checkMinTruncationLength(token, dialect, violations) {
  if (dialect.minTruncationLength === 0) return;
  if (token.type !== 'WILDCARD_RIGHT') return;

  const stem = token.value.replace(/\*$/, '');
  if (stem.length < dialect.minTruncationLength) {
    violations.push({
      rule: 'MIN_TRUNCATION_LENGTH',
      message: `Requires at least ${dialect.minTruncationLength} characters before the * wildcard (found ${stem.length})`,
      severity: 'error',
      databases: [],
      start: token.start,
      end: token.end,
      suggestion: `Add more characters before * — need at least ${dialect.minTruncationLength}`,
    });
  }
}

/**
 * Rule: TRUNCATION_IN_PHRASE
 * PubMed and PMC cannot combine truncation with phrase searching.
 */
function checkTruncationInPhrase(token, tokens, index, dialect, violations) {
  if (dialect.supportsTruncationInPhrases) return;
  if (token.type !== 'PHRASE') return;

  // Check if the phrase content contains a *
  const content = token.value.slice(1, -1); // strip quotes
  if (content.includes('*')) {
    violations.push({
      rule: 'TRUNCATION_IN_PHRASE',
      message: 'Cannot combine truncation (*) with phrase searching (quotes)',
      severity: 'error',
      databases: [],
      start: token.start,
      end: token.end,
      suggestion: 'Remove the wildcard from inside the quoted phrase, or remove the quotes',
    });
  }
}

// ---------------------------------------------------------------------------
// Field tag rules
// ---------------------------------------------------------------------------

/**
 * Rule: BRACKET_FIELD_TAG_NOT_SUPPORTED
 * PubMed [field] syntax not recognized by Cochrane, CT.gov, Google Scholar, Europe PMC.
 */
function checkBracketFieldTag(token, tokens, index, dialect, violations) {
  if (token.type !== 'BRACKET_FIELD_TAG') return;
  if (dialect.fieldTagStyle.includes('bracket')) return;

  /** @type {Violation} */
  const violation = {
    rule: 'BRACKET_FIELD_TAG_NOT_SUPPORTED',
    message: `PubMed field tag syntax ${token.value} is not recognized`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  };

  // PubMed "Term"[mh] in Cochrane: point at Cochrane's own MeSH syntax.
  const tag = token.value.slice(1, -1).toLowerCase();
  const meshTag = tag.match(/^(?:mh|mesh|mesh terms)(:noexp)?$/);
  if (dialect.supportsCochraneMeshSyntax && meshTag) {
    const prev = index > 0 ? tokens[index - 1] : null;
    const adjacent = prev && prev.end === token.start &&
      (prev.type === 'PHRASE' || prev.type === 'TERM');
    const descriptor = adjacent ? prev.value.replace(/^["\u201C\u201D]|["\u201C\u201D]$/g, '') : 'Term';
    const caret = meshTag[1] ? '^' : '';
    violation.suggestion =
      `In Cochrane, put the MeSH descriptor inside square brackets: [mh ${caret}"${descriptor}"]`;
  }

  violations.push(violation);
}

/**
 * Rule: COCHRANE_MESH_NOT_SUPPORTED
 * Cochrane Search Manager MeSH syntax [mh Term] / [mh ^"Term"/AE] is
 * Cochrane-only. The suggestion names every database's equivalent so it stays
 * correct when the violation is merged across databases.
 */
function checkCochraneMesh(token, dialect, violations) {
  if (token.type !== 'COCHRANE_MESH') return;
  if (dialect.supportsCochraneMeshSyntax) return;

  const inner = token.value.slice(1, -1).replace(/^mh\s+/i, '').trim();
  const noExplode = inner.startsWith('^');
  const body = noExplode ? inner.slice(1) : inner;
  const descriptor = body.startsWith('"')
    ? body.slice(1, body.indexOf('"', 1))
    : body.split('/')[0];
  const hasQualifier = body.slice(body.startsWith('"') ? body.indexOf('"', 1) + 1 : 0).includes('/');

  violations.push({
    rule: 'COCHRANE_MESH_NOT_SUPPORTED',
    message: `${token.value} is Cochrane Library MeSH syntax and is not recognized here`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
    suggestion:
      `PubMed/PMC: "${descriptor}"[${noExplode ? 'mh:noexp' : 'mh'}]; ` +
      `Europe PMC: MESH:"${descriptor}"; ` +
      'Embase: use the Emtree term instead; ' +
      'Google Scholar and ClinicalTrials.gov have no MeSH field, search the term as free text' +
      (hasQualifier ? '. Add the subheading in each database\'s own syntax' : ''),
  });
}

/**
 * Rule: COLON_FIELD_TAG_NOT_SUPPORTED
 * Cochrane :field syntax not recognized by PubMed, PMC, CT.gov, Scholar, Europe PMC.
 */
function checkColonFieldTag(token, dialect, violations) {
  if (token.type !== 'COLON_FIELD_TAG') return;
  if (dialect.fieldTagStyle.includes('colon')) return;

  violations.push({
    rule: 'COLON_FIELD_TAG_NOT_SUPPORTED',
    message: `Cochrane field code syntax ${token.value} is not recognized`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: AREA_FIELD_TAG_NOT_SUPPORTED
 * ClinicalTrials.gov AREA[] syntax not recognized by any other database.
 */
function checkAreaFieldTag(token, dialect, violations) {
  if (token.type !== 'AREA_FIELD_TAG') return;
  if (dialect.fieldTagStyle.includes('area')) return;

  violations.push({
    rule: 'AREA_FIELD_TAG_NOT_SUPPORTED',
    message: `ClinicalTrials.gov AREA[] syntax ${token.value} is not recognized`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: PREFIX_FIELD_TAG_NOT_SUPPORTED
 * Europe PMC FIELD: and Google Scholar intitle:/author:/source: syntax.
 */
function checkPrefixFieldTag(token, dialect, violations) {
  if (token.type !== 'PREFIX_FIELD_TAG') return;

  // Check if this specific prefix tag is in the dialect's allowed list.
  // A dialect using 'prefix' style doesn't mean it recognizes ALL prefix tags —
  // Europe PMC uses TITLE: but doesn't recognize intitle:, and vice versa.
  const tagName = token.value.replace(/:$/, '');
  const isKnown = dialect.allowedPrefixTags.some(
    allowed => allowed.toLowerCase() === tagName.toLowerCase()
  );
  if (isKnown) return;

  const isScholar = ['intitle', 'author', 'source'].includes(tagName.toLowerCase());

  if (isScholar) {
    violations.push({
      rule: 'SCHOLAR_PREFIX_NOT_SUPPORTED',
      message: `Google Scholar syntax ${token.value} is not recognized`,
      severity: 'error',
      databases: [],
      start: token.start,
      end: token.end,
    });
  } else {
    violations.push({
      rule: 'EPMC_PREFIX_NOT_SUPPORTED',
      message: `Europe PMC field syntax ${token.value} is not recognized`,
      severity: 'error',
      databases: [],
      start: token.start,
      end: token.end,
    });
  }
}

/**
 * Rule: MESH_NOT_SUPPORTED
 * Google Scholar and ClinicalTrials.gov do not support MeSH.
 */
function checkMeshTag(token, dialect, violations) {
  if (dialect.supportsMesh) return;
  if (token.type !== 'BRACKET_FIELD_TAG') return;

  const tagContent = token.value.slice(1, -1).toLowerCase();
  if (tagContent === 'mesh' || tagContent === 'majr') {
    violations.push({
      rule: 'MESH_NOT_SUPPORTED',
      message: `MeSH field tag ${token.value} is not supported — this database does not use MeSH terminology`,
      severity: 'error',
      databases: [],
      start: token.start,
      end: token.end,
    });
  }
}

// ---------------------------------------------------------------------------
// Proximity rules
// ---------------------------------------------------------------------------

/**
 * Rule: PUBMED_PROXIMITY_NOT_SUPPORTED
 * PubMed proximity syntax "t1 t2"[field:~N] not recognized outside PubMed/PMC.
 */
function checkPubmedProximity(token, dialect, violations) {
  if (dialect.supportsPubmedProximity) return;
  if (token.type !== 'PROXIMITY') return;

  violations.push({
    rule: 'PUBMED_PROXIMITY_NOT_SUPPORTED',
    message: 'PubMed proximity syntax is not recognized',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: NEAR_OPERATOR_NOT_SUPPORTED
 * NEAR/NEAR/N is Cochrane-only.
 */
function checkNearOperator(token, dialect, violations) {
  if (dialect.supportsNearOperator) return;
  if (token.type !== 'OPERATOR_NEAR') return;

  violations.push({
    rule: 'NEAR_OPERATOR_NOT_SUPPORTED',
    message: `Proximity operator ${token.value} is only supported in Cochrane`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: NEXT_OPERATOR_NOT_SUPPORTED
 * NEXT is Cochrane-only.
 */
function checkNextOperator(token, dialect, violations) {
  if (dialect.supportsNextOperator) return;
  if (token.type !== 'OPERATOR_NEXT') return;

  violations.push({
    rule: 'NEXT_OPERATOR_NOT_SUPPORTED',
    message: 'NEXT adjacency operator is only supported in Cochrane',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

// ---------------------------------------------------------------------------
// History reference rule
// ---------------------------------------------------------------------------

/**
 * Rule: HISTORY_REF_NOT_SUPPORTED
 * #N search history references not supported in CT.gov, Scholar, Europe PMC.
 */
function checkHistoryRef(token, dialect, violations) {
  if (dialect.supportsHistoryReferences) return;
  if (token.type !== 'HISTORY_REF') return;

  violations.push({
    rule: 'HISTORY_REF_NOT_SUPPORTED',
    message: `Search history reference ${token.value} is not supported`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
  });
}

// ---------------------------------------------------------------------------
// Smart/curly quotes rule
// ---------------------------------------------------------------------------

/**
 * Rule: SMART_QUOTES_NOT_SUPPORTED
 * Cochrane requires straight quotes.
 */
function checkSmartQuotes(token, dialect, violations) {
  if (!dialect.requiresStraightQuotes) return;
  if (token.type !== 'PHRASE') return;

  if (token.value.includes('\u201C') || token.value.includes('\u201D')) {
    violations.push({
      rule: 'SMART_QUOTES_NOT_SUPPORTED',
      message: 'Curly/smart quotes are not supported — use straight quotes (") instead',
      severity: 'error',
      databases: [],
      start: token.start,
      end: token.end,
      suggestion: 'Replace \u201C and \u201D with "',
    });
  }
}

// ---------------------------------------------------------------------------
// Query-level rules
// ---------------------------------------------------------------------------

/**
 * Rule: QUERY_TOO_LONG
 * Google Scholar has a 256-character limit.
 */
function checkQueryLength(query, dialect, violations) {
  if (dialect.maxQueryLength === 0) return;
  if (query.length <= dialect.maxQueryLength) return;

  violations.push({
    rule: 'QUERY_TOO_LONG',
    message: `Query exceeds ${dialect.maxQueryLength} character limit (currently ${query.length} characters)`,
    severity: 'error',
    databases: [],
    start: 0,
    end: query.length,
    suggestion: `Shorten the query to ${dialect.maxQueryLength} characters or fewer`,
  });
}

/**
 * Rule: MIXED_BOOLEANS_NO_PARENS
 * When both AND and OR are used without parentheses, behavior differs across databases.
 * PubMed = left-to-right, Cochrane/CT.gov = NOT > AND > OR.
 */
function checkMixedBooleansWithoutParens(tokens, dialect, violations) {
  let hasAnd = false;
  let hasOr = false;
  let hasParens = false;
  let firstMixed = null;
  let lastMixed = null;

  for (const token of tokens) {
    if (token.type === 'OPERATOR_AND') {
      hasAnd = true;
      if (!firstMixed) firstMixed = token;
      lastMixed = token;
    }
    if (token.type === 'OPERATOR_OR') {
      hasOr = true;
      if (!firstMixed) firstMixed = token;
      lastMixed = token;
    }
    if (token.type === 'PAREN_OPEN' || token.type === 'PAREN_CLOSE') {
      hasParens = true;
    }
  }

  if (hasAnd && hasOr && !hasParens) {
    violations.push({
      rule: 'MIXED_BOOLEANS_NO_PARENS',
      message: 'Mixed AND/OR operators without parentheses — different databases process these in different order, which may produce different results',
      severity: 'warning',
      databases: [],
      start: firstMixed ? firstMixed.start : 0,
      end: lastMixed ? lastMixed.end : 0,
      suggestion: 'Add parentheses to make the grouping explicit',
    });
  }
}

export default validatePhase2;
