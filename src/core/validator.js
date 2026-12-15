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
    // A dialect may bring its own rule set (Ovid, Embase.com); the rest use the shared rules.
    const dbViolations = typeof dialect.check === 'function'
      ? dialect.check(tokens, query, dialect)
      : checkDialect(tokens, query, dialect);
    for (const v of dbViolations) {
      // Severity and message are part of the key: when two databases react
      // differently to the same token (e.g. PMC warns where Europe PMC
      // errors), each gets its own card with the right databases on it.
      const key = `${v.rule}::${v.start}::${v.end}::${v.severity}::${v.message}`;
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
    checkUndocumentedTruncation(token, dialect, violations);
    checkWildcardsPerWord(token, dialect, violations);

    // --- Field tag checks ---
    checkBracketFieldTag(token, tokens, i, dialect, violations);
    checkBracketTagAllowed(token, dialect, violations);
    checkCochraneMesh(token, dialect, violations);
    checkColonFieldTag(token, dialect, violations);
    checkColonTagAllowed(token, dialect, violations);
    checkAreaFieldTag(token, dialect, violations);
    checkAreaTagAllowed(token, dialect, violations);
    checkPrefixFieldTag(token, dialect, violations);
    checkFlagValue(token, tokens, i, dialect, violations);
    checkLuceneRange(token, dialect, violations);
    checkMeshTag(token, dialect, violations);

    // --- Proximity checks ---
    checkPubmedProximity(token, dialect, violations);
    checkTildeProximity(token, dialect, violations);
    checkProximityField(token, dialect, violations);
    checkProximityWildcard(token, dialect, violations);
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
 * Resolve a rule's message, severity and suggestion: the dialect's own entry
 * in `dialect.rules` (when it has one) overrides the defaults. Used by the
 * truncation, wildcard and proximity rules, whose wording and severity
 * genuinely differ per database.
 */
function ruleText(dialect, id, defaults) {
  const own = dialect.rules?.[id] ?? {};
  const suggestion = own.suggestion ?? defaults.suggestion;
  return {
    message: own.message ?? defaults.message,
    severity: own.severity ?? defaults.severity,
    ...(suggestion ? { suggestion } : {}),
  };
}

const WORD_TOKEN_TYPES = new Set([
  'TERM', 'WILDCARD_RIGHT', 'WILDCARD_LEFT', 'WILDCARD_INTERNAL', 'WILDCARD_SINGLE',
]);

/**
 * Describe where the wildcards sit in a single word. Works from the token's
 * value rather than its type, because a word can carry more than one kind of
 * wildcard (leuk*mia*, *glycemi*, wom?n*) and the tokenizer assigns one type.
 *
 * @returns {{ left: boolean, right: boolean, internal: boolean, single: boolean, stars: number } | null}
 */
function wildcardShape(token) {
  if (!WORD_TOKEN_TYPES.has(token.type)) return null;
  const v = token.value;
  if (!/[*?]/.test(v)) return null;
  return {
    left: v.length > 1 && v.startsWith('*'),
    right: v.length > 1 && v.endsWith('*'),
    internal: v.length > 2 && v.slice(1, -1).includes('*'),
    single: v.includes('?'),
    stars: (v.match(/\*/g) || []).length,
  };
}

/**
 * Rule: TRUNCATION_NOT_SUPPORTED
 * Google Scholar does not support character-level truncation.
 */
function checkRightTruncation(token, dialect, violations) {
  if (dialect.supportsRightTruncation) return;
  if (!wildcardShape(token)?.right) return;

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
 * Rule: TRUNCATION_UNDOCUMENTED
 * The database accepts * but documents nothing about it, and it does not
 * reliably expand (ClinicalTrials.gov: stent* = stent, sten* = 106 studies).
 */
function checkUndocumentedTruncation(token, dialect, violations) {
  if (!dialect.rightTruncationUndocumented) return;
  if (!wildcardShape(token)?.right) return;

  violations.push({
    rule: 'TRUNCATION_UNDOCUMENTED',
    ...ruleText(dialect, 'TRUNCATION_UNDOCUMENTED', {
      message: 'Truncation (*) behaviour is undocumented and may not expand as expected',
      severity: 'warning',
      suggestion: 'List the word variants explicitly with OR',
    }),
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
  if (!wildcardShape(token)?.left) return;

  violations.push({
    rule: 'LEFT_TRUNCATION_NOT_SUPPORTED',
    ...ruleText(dialect, 'LEFT_TRUNCATION_NOT_SUPPORTED', {
      message: 'Left truncation (*term) is only supported in Cochrane',
      severity: 'error',
    }),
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
  if (!wildcardShape(token)?.internal) return;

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
  if (!wildcardShape(token)?.single) return;

  violations.push({
    rule: 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED',
    ...ruleText(dialect, 'SINGLE_CHAR_WILDCARD_NOT_SUPPORTED', {
      message: 'Single character wildcard (?) is only supported in Cochrane',
      severity: 'error',
    }),
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: MIN_TRUNCATION_LENGTH
 * PubMed and PMC require 4 characters before the first *, Cochrane 3.
 */
function checkMinTruncationLength(token, dialect, violations) {
  if (!dialect.minTruncationLength) return;
  const shape = wildcardShape(token);
  if (!shape?.right || shape.left) return;

  const stem = token.value.slice(0, token.value.indexOf('*'));
  if (stem.length < dialect.minTruncationLength) {
    const text = ruleText(dialect, 'MIN_TRUNCATION_LENGTH', {
      message: `Requires at least ${dialect.minTruncationLength} characters before the * wildcard`,
      severity: 'error',
      suggestion: `Add more characters before * — need at least ${dialect.minTruncationLength}`,
    });
    violations.push({
      rule: 'MIN_TRUNCATION_LENGTH',
      ...text,
      message: `${text.message} (found ${stem.length})`,
      databases: [],
      start: token.start,
      end: token.end,
    });
  }
}

/**
 * Rule: MULTIPLE_WILDCARDS_IN_WORD
 * Cochrane allows at most one * per word (leuk*mia* is rejected); ? may be
 * combined with a single *.
 */
function checkWildcardsPerWord(token, dialect, violations) {
  if (!dialect.maxWildcardsPerWord) return;
  const shape = wildcardShape(token);
  if (!shape || shape.stars <= dialect.maxWildcardsPerWord) return;

  violations.push({
    rule: 'MULTIPLE_WILDCARDS_IN_WORD',
    ...ruleText(dialect, 'MULTIPLE_WILDCARDS_IN_WORD', {
      message: `Only ${dialect.maxWildcardsPerWord} * wildcard is allowed per word (found ${shape.stars} in ${token.value})`,
      severity: 'error',
      suggestion: 'Use one * per word, or combine variants with OR',
    }),
    databases: [],
    start: token.start,
    end: token.end,
  });
}

/**
 * Rule: TRUNCATION_IN_PHRASE
 * Europe PMC, Cochrane and others cannot combine truncation with a quoted
 * phrase. PubMed can ("colo* cancer*"); PMC documents it but it is
 * unreliable, so PMC downgrades this to a warning via its dialect rules.
 */
function checkTruncationInPhrase(token, tokens, index, dialect, violations) {
  if (dialect.supportsTruncationInPhrases) return;
  if (token.type !== 'PHRASE') return;

  // Check if the phrase content contains a *
  const content = token.value.slice(1, -1); // strip quotes
  if (content.includes('*')) {
    violations.push({
      rule: 'TRUNCATION_IN_PHRASE',
      ...ruleText(dialect, 'TRUNCATION_IN_PHRASE', {
        message: 'Cannot combine truncation (*) with phrase searching (quotes)',
        severity: 'error',
        suggestion: 'Remove the wildcard from inside the quoted phrase, or remove the quotes',
      }),
      databases: [],
      start: token.start,
      end: token.end,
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
    let descriptor = adjacent ? prev.value.replace(/^["\u201C\u201D]|["\u201C\u201D]$/g, '') : 'Term';
    // PubMed reads every unquoted word before the tag as one heading:
    // hip arthroplasty[mh] is the heading "hip arthroplasty".
    if (adjacent && prev.type === 'TERM') {
      for (let i = index - 2; i >= 0 && tokens[i].type === 'TERM'; i--) {
        descriptor = `${tokens[i].value} ${descriptor}`;
      }
    }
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

// ---------------------------------------------------------------------------
// Field tag allow-lists (rule UNKNOWN_FIELD_TAG)
//
// Each dialect lists the tags the real database recognises. What happens to
// an unknown tag depends on the database (dialect.unknownTagBehaviour):
//   'all-fields' (PubMed, PMC): silently ignored, term searched in All Fields
//   'rejected'   (ClinicalTrials.gov): the whole query fails
//   'unverified' (Cochrane): our list is not confirmed yet, so only warn
//
// The check is opt-in: it runs only for dialects that declare
// unknownTagBehaviour, so a dialect with its own field-code rules (e.g. an
// Embase.com dialect) is not double-reported with the wrong consequence.
// ---------------------------------------------------------------------------

const UNKNOWN_TAG_CONSEQUENCE = {
  'all-fields': 'the database ignores unknown tags and searches the term in All Fields, so the search silently loses its focus',
  rejected: 'the database rejects the whole query',
  unverified: 'it is not in the documented list of field labels; check it in the database before running the search',
  'zero-results': 'the database silently returns no results for an unknown field',
};

/** Normalise a tag for comparison: lowercase, single spaces, trimmed. */
function normaliseTag(tag) {
  return tag.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Levenshtein distance, small inputs only. */
function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** Closest allowed tag within 1 edit (short tags) or 2 edits, or null. */
function nearestTag(tag, allowed) {
  // Short tags are all within 2 edits of each other, so demand a closer match.
  const maxDist = tag.length <= 3 ? 1 : 2;
  let best = null;
  let bestDist = maxDist + 1;
  for (const candidate of allowed) {
    const d = editDistance(tag.toLowerCase(), candidate.toLowerCase());
    if (d < bestDist) {
      best = candidate;
      bestDist = d;
    }
  }
  return best;
}

function unknownTagViolation(token, dialect, shown, suggestion) {
  const behaviour = dialect.unknownTagBehaviour ?? 'all-fields';
  return {
    rule: 'UNKNOWN_FIELD_TAG',
    message: `${shown} is not a recognised field tag: ${UNKNOWN_TAG_CONSEQUENCE[behaviour]}`,
    severity: behaviour === 'unverified' ? 'warning' : 'error',
    databases: [],
    start: token.start,
    end: token.end,
    ...(suggestion ? { suggestion } : {}),
  };
}

/**
 * Bracket tags ([tiab], [MeSH Terms], [mh:noexp]) must be in the dialect's
 * allow-list; the only modifier allowed is :noexp, on the tags that take it.
 */
function checkBracketTagAllowed(token, dialect, violations) {
  if (token.type !== 'BRACKET_FIELD_TAG') return;
  if (!dialect.fieldTagStyle.includes('bracket')) return; // style rule already fired
  const allowed = dialect.allowedBracketTags ?? [];
  if (allowed.length === 0 || !dialect.unknownTagBehaviour) return; // opt-in per dialect

  const inner = normaliseTag(token.value.slice(1, -1));
  const colon = inner.indexOf(':');
  const base = colon === -1 ? inner : inner.slice(0, colon).trim();
  const modifier = colon === -1 ? null : inner.slice(colon + 1).trim();

  if (!allowed.includes(base)) {
    const hint = dialect.tagHints?.[base];
    const near = hint ? null : nearestTag(base, allowed);
    const suggestion = hint ? `Use ${hint}` : near ? `Did you mean [${near}]?` : undefined;
    violations.push(unknownTagViolation(token, dialect, token.value, suggestion));
    return;
  }

  const scopeNote = dialect.tagScopeNotes?.[base];
  if (scopeNote) {
    violations.push({
      rule: 'TAG_SCOPE_DIFFERS',
      message: scopeNote,
      severity: 'warning',
      databases: [],
      start: token.start,
      end: token.end,
    });
  }

  if (modifier !== null) {
    const noexp = dialect.noexpTags ?? [];
    if (modifier !== 'noexp' || !noexp.includes(base)) {
      violations.push({
        rule: 'UNKNOWN_TAG_MODIFIER',
        message: modifier === 'noexp'
          ? `[${base}] does not take :noexp; only MeSH and publication type tags can be searched without explosion`
          : `":${modifier}" is not a valid modifier for [${base}]; the only tag modifier is :noexp`,
        severity: 'error',
        databases: [],
        start: token.start,
        end: token.end,
        suggestion: `Use [${base}]`,
      });
    }
  }
}

/** Cochrane colon labels (:ti,ab,kw): every comma-separated label must be known. */
function checkColonTagAllowed(token, dialect, violations) {
  if (token.type !== 'COLON_FIELD_TAG') return;
  if (!dialect.fieldTagStyle.includes('colon')) return;
  const allowed = dialect.allowedColonTags ?? [];
  if (allowed.length === 0 || !dialect.unknownTagBehaviour) return; // opt-in per dialect

  const labels = token.value.slice(1).toLowerCase().split(',');
  const unknown = labels.filter((l) => !allowed.includes(l));
  if (unknown.length === 0) return;
  const near = unknown.map((u) => nearestTag(u, allowed)).filter(Boolean);
  violations.push(unknownTagViolation(
    token,
    dialect,
    `:${unknown.join(',')}`,
    near.length ? `Did you mean :${near.join(',')}?` : `Known labels: ${allowed.map((a) => `:${a}`).join(' ')}`,
  ));
}

/** ClinicalTrials.gov AREA[Name]: the name must be a real search area or field (case-sensitive). */
function checkAreaTagAllowed(token, dialect, violations) {
  if (token.type !== 'AREA_FIELD_TAG') return;
  if (!dialect.fieldTagStyle.includes('area')) return;
  const allowed = dialect.allowedAreaTags ?? [];
  if (allowed.length === 0 || !dialect.unknownTagBehaviour) return; // opt-in per dialect

  const name = token.value.slice(5, -1); // strip "AREA[" and "]"
  if (allowed.includes(name)) return;
  const caseMatch = allowed.find((a) => a.toLowerCase() === name.toLowerCase());
  const near = caseMatch ?? nearestTag(name, allowed);
  violations.push(unknownTagViolation(
    token,
    dialect,
    token.value,
    near ? `Did you mean AREA[${near}]?` : undefined,
  ));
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
  // Matching is case-insensitive (Europe PMC, live: body:stent == BODY:stent).
  const tagName = token.value.replace(/:$/, '');
  const isKnown = dialect.allowedPrefixTags.some(
    allowed => allowed.toLowerCase() === tagName.toLowerCase()
  );
  if (isKnown) return;

  const isScholar = SCHOLAR_OPERATORS.includes(tagName);

  // Europe PMC itself: an unknown NAME: silently returns no results.
  if (!isScholar && dialect.unknownTagBehaviour === 'zero-results') {
    const near = nearestTag(tagName.toUpperCase(), dialect.allowedPrefixTags);
    violations.push(unknownTagViolation(token, dialect, token.value, near ? `Did you mean ${near}:?` : undefined));
    return;
  }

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
    const section = EPMC_FULL_TEXT_EQUIVALENTS[tagName.toUpperCase()];
    violations.push({
      rule: 'EPMC_PREFIX_NOT_SUPPORTED',
      message: `Europe PMC field syntax ${token.value} is not recognized`,
      severity: 'error',
      databases: [],
      start: token.start,
      end: token.end,
      ...(section ? { suggestion: `This is a Europe PMC full-text section field. ${section}` } : {}),
    });
  }
}

const SCHOLAR_OPERATORS = ['intitle', 'allintitle', 'intext', 'allintext', 'author', 'source'];

/** Where to search the same article section outside Europe PMC. */
const EPMC_FULL_TEXT_EQUIVALENTS = {
  BODY: 'In PMC use [body]; in Google Scholar use intext:. PubMed has no full text.',
  METHODS: 'In PMC use [meth]. PubMed has no full text.',
  FIG: 'In PMC use [capt] (figure and table captions). PubMed has no full text.',
  TABLE: 'In PMC use [capt] (figure and table captions). PubMed has no full text.',
  REF: 'In PMC use [refr]. PubMed has no full text.',
  ACK_FUND: 'In PMC use [ack]. PubMed has no full text.',
  DATA_AVAILABILITY: 'In PMC use [das]. PubMed has no full text.',
  COMP_INT: 'In PubMed and PMC use [cois].',
  INTRO: 'PMC has no introduction-only field; use [body]. PubMed has no full text.',
  RESULTS: 'PMC has no results-only field; use [body]. PubMed has no full text.',
  DISCUSS: 'PMC has no discussion-only field; use [body]. PubMed has no full text.',
  CONCL: 'PMC has no conclusion-only field; use [body]. PubMed has no full text.',
  CASE: 'PMC has no case-report field; use [body]. PubMed has no full text.',
  SUPPL: 'PMC has no supplementary-material field. PubMed has no full text.',
};

/**
 * Rule: INVALID_FLAG_VALUE
 * Europe PMC yes/no fields (HAS_FT, OPEN_ACCESS, IN_EPMC, ...) take only Y
 * or N. Live: HAS_FT:yes and OPEN_ACCESS:true silently return 0 results.
 */
function checkFlagValue(token, tokens, index, dialect, violations) {
  if (token.type !== 'PREFIX_FIELD_TAG') return;
  if (dialect.unknownTagBehaviour !== 'zero-results') return;
  const name = token.value.replace(/:$/, '').toUpperCase();
  if (!/^(HAS_|IN_)|^OPEN_ACCESS$/.test(name)) return;
  const next = tokens[index + 1];
  if (!next || next.start !== token.end) return;
  if (/^[YN]$/i.test(next.value)) return;
  violations.push({
    rule: 'INVALID_FLAG_VALUE',
    message: `${token.value} takes Y or N; "${next.value}" matches nothing, so the search returns no results`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: next.end,
    suggestion: `Use ${token.value}Y`,
  });
}

/**
 * Rule: RANGE_NOT_SUPPORTED
 * [from TO to] ranges are Europe PMC (Lucene) syntax.
 */
function checkLuceneRange(token, dialect, violations) {
  if (token.type !== 'RANGE' || !token.value.startsWith('[')) return;
  if (dialect.supportsLuceneRanges) return;
  let suggestion;
  if (dialect.fieldTagStyle.includes('bracket')) suggestion = 'Use 2020:2024[dp] for a publication date range';
  if (dialect.fieldTagStyle.includes('area')) suggestion = 'Use AREA[StartDate]RANGE[2020-01-01, 2024-12-31]';
  violations.push({
    rule: 'RANGE_NOT_SUPPORTED',
    message: `Range syntax ${token.value} is Europe PMC syntax and is not recognized`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
    ...(suggestion ? { suggestion } : {}),
  });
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
  if (token.proximity?.style === 'tilde') return;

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
 * Rule: TILDE_PROXIMITY_NOT_SUPPORTED
 * Europe PMC (Lucene) proximity "t1 t2"~N. PubMed and PMC read ~N as a
 * separate term (N[UID]) and return nothing; they use "t1 t2"[field:~N].
 */
function checkTildeProximity(token, dialect, violations) {
  if (dialect.supportsTildeProximity) return;
  if (token.type !== 'PROXIMITY' || token.proximity?.style !== 'tilde') return;

  violations.push({
    rule: 'TILDE_PROXIMITY_NOT_SUPPORTED',
    message: 'Europe PMC proximity syntax "t1 t2"~N is not recognized',
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
    suggestion: `"t1 t2"~N is Europe PMC only; in PubMed/PMC write ${token.proximity.phrase}[tiab:~${token.proximity.distance}]`,
  });
}

/**
 * Rule: PROXIMITY_FIELD_NOT_SUPPORTED
 * "t1 t2"[field:~N] only works in some fields. Elsewhere PubMed and PMC drop
 * the distance silently (e.g. [ab:~3] becomes an All Fields search).
 */
function checkProximityField(token, dialect, violations) {
  if (!dialect.supportsPubmedProximity || !dialect.proximityFields) return;
  if (token.type !== 'PROXIMITY' || token.proximity?.style !== 'field') return;

  const allowed = dialect.proximityFields.map((f) => f.toLowerCase());
  const bad = token.proximity.fields.filter((f) => !allowed.includes(f.toLowerCase()));
  if (bad.length === 0) return;

  violations.push({
    rule: 'PROXIMITY_FIELD_NOT_SUPPORTED',
    message: `${dialect.name} does not support proximity searching in [${bad.join(', ')}] — the distance is silently ignored. Proximity works only in: ${dialect.proximityFields.map((f) => `[${f}]`).join(', ')}`,
    severity: 'error',
    databases: [],
    start: token.start,
    end: token.end,
    suggestion: `Use a supported field, e.g. ${token.proximity.phrase}[tiab:~${token.proximity.distance}]`,
  });
}

/**
 * Rule: PROXIMITY_WITH_WILDCARD
 * Proximity searching is not compatible with wildcards: PubMed drops the
 * proximity operator when the phrase contains *.
 */
function checkProximityWildcard(token, dialect, violations) {
  if (token.type !== 'PROXIMITY' || !token.proximity) return;
  const supported = token.proximity.style === 'tilde'
    ? dialect.supportsTildeProximity
    : dialect.supportsPubmedProximity;
  if (!supported) return; // the syntax itself is already flagged
  if (!token.proximity.phrase.includes('*')) return;

  violations.push({
    rule: 'PROXIMITY_WITH_WILDCARD',
    ...ruleText(dialect, 'PROXIMITY_WITH_WILDCARD', {
      message: 'Proximity searching is not compatible with wildcards (*) — the proximity operator will be ignored',
      severity: 'warning',
      suggestion: 'Remove the * from the proximity phrase, or OR together the full word variants',
    }),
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
 * PubMed = left-to-right, Cochrane/CT.gov = NOT > AND > OR, Europe PMC = Lucene
 * (neither: stent OR thrombosis AND restenosis matches neither grouping).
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
      message: dialect.operatorPrecedence === 'lucene'
        ? `Mixed AND/OR operators without parentheses give unpredictable results in ${dialect.name} — it applies neither left-to-right nor AND-before-OR grouping`
        : 'Mixed AND/OR operators without parentheses — different databases process these in different order, which may produce different results',
      severity: 'warning',
      databases: [],
      start: firstMixed ? firstMixed.start : 0,
      end: lastMixed ? lastMixed.end : 0,
      suggestion: 'Add parentheses to make the grouping explicit',
    });
  }
}

/** The shared rule set, for dialects whose own `check` builds on it. */
export const checkSharedRules = checkDialect;

export default validatePhase2;
