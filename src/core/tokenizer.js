/**
 * Tokenizer (Lexer) for medical database search queries.
 *
 * Single-pass regex-based scanner that identifies token types in the query
 * string. Produces a flat token stream with position info for UI highlighting.
 *
 * Handles all syntax patterns from the Confluence "Search Term Syntax And Errors" doc:
 *   - PubMed bracket tags:  cancer[ti], cancer[tiab], "gene therapy"[mesh]
 *   - Cochrane colon tags:  (cancer):ti,ab,kw
 *   - Cochrane MeSH:        [mh Stents], [mh ^"Drug-Eluting Stents"/AE]
 *   - ClinicalTrials.gov:  AREA[TitleSearch]cancer, RANGE[01/01/2022, MAX]
 *   - Europe PMC prefix:   TITLE:"gene therapy", ABSTRACT:cancer
 *   - Google Scholar ops:   intitle:cancer, author:"Smith", source:"Nature"
 *   - Boolean operators:    AND, OR, NOT (case-sensitive detection)
 *   - Proximity operators:  NEAR, NEAR/N, NEXT, "t1 t2"[field:~N], "t1 t2"~N
 *   - Wildcards:            term*, *term, te*rm, wom?n
 *   - Phrases:              "exact phrase"
 *   - History references:   #1, #2, #0
 *   - Grouping:             ( )
 *   - Minus prefix:         -term (Google Scholar NOT alternative)
 *
 * @module tokenizer
 */

import { EPMC_FIELDS } from '../dialects/data/epmc-fields.js';

/** @typedef {import('../types/index.d.ts').Token} Token */
/** @typedef {import('../types/index.d.ts').TokenType} TokenType */

import { tokenizeOvid } from './ovid-tokenizer.js';

/**
 * Europe PMC searchable fields (generated from its /fields endpoint).
 * Used to distinguish FIELD:value from a plain term containing a colon.
 */
const EPMC_FIELD_SET = new Set(EPMC_FIELDS);

/**
 * Cochrane field labels, used to keep term:ti,ab from being read as a
 * Europe PMC FIELD: prefix.
 */
const COCHRANE_LABELS = new Set(['ti', 'ab', 'kw', 'au', 'so', 'pt', 'doi', 'an', 'crg']);

/**
 * Google Scholar prefix operators.
 */
const SCHOLAR_PREFIX_OPS = new Set(['intitle', 'allintitle', 'intext', 'allintext', 'author', 'source']);

/**
 * Known ClinicalTrials.gov AREA field names (case-sensitive).
 */
const CTGOV_AREA_FIELDS = new Set([
  'BasicSearch', 'ConditionSearch', 'InterventionSearch', 'OutcomeSearch',
  'TitleSearch', 'LocationSearch', 'OverallStatus', 'StudyType', 'Phase',
  'DesignAllocation', 'StartDate', 'CompletionDate', 'LastUpdatePostDate',
  'ResultsFirstPostDate', 'LeadSponsorName', 'CollaboratorSearch',
  'AgeRange', 'Sex', 'HealthyVolunteers', 'NCTId',
]);

/**
 * Tokenize a search query string into a flat array of tokens.
 *
 * Modes (`options.mode`):
 *   'default'     every dialect except the two below (unchanged behaviour)
 *   'ovid'        Ovid MEDLINE and Embase on Ovid (see ovid-tokenizer.js)
 *   'embase-com'  Embase.com: the default grammar plus 'quoted'/exp headings,
 *                 [..]/lim limits, NEXT/n and the $ wildcard
 *
 * @param {string} query - The raw search query string.
 * @param {{ mode?: import('../types/index.d.ts').TokenizerMode }} [options]
 * @returns {Token[]} Ordered array of tokens with position info.
 */
export function tokenize(query, options) {
  const mode = (options && options.mode) || 'default';
  if (mode === 'ovid') return tokenizeOvid(query);
  if (mode !== 'default' && mode !== 'embase-com') {
    throw new Error(`Unknown tokenizer mode: ${mode}`);
  }
  const matchers = mode === 'embase-com' ? EMBASE_COM_MATCHERS : MATCHERS;

  /** @type {Token[]} */
  const tokens = [];
  let pos = 0;

  while (pos < query.length) {
    // Skip whitespace
    if (/\s/.test(query[pos])) {
      pos++;
      continue;
    }

    let matched = false;

    // Try each pattern in priority order
    for (const matcher of matchers) {
      const result = matcher(query, pos);
      if (result) {
        tokens.push(result);
        pos = result.end;
        matched = true;
        break;
      }
    }

    // If nothing matched, consume one character as UNKNOWN
    if (!matched) {
      tokens.push({ type: 'UNKNOWN', value: query[pos], start: pos, end: pos + 1 });
      pos++;
    }
  }

  return tokens;
}

// ---------------------------------------------------------------------------
// Matchers — each returns a Token or null
// ---------------------------------------------------------------------------

/**
 * Match a double-quoted phrase, including proximity syntax.
 * Handles: "exact phrase", "gene therapy"[mesh], "t1 t2"[tiab:~3] (PubMed/PMC),
 * "t1 t2"~3 (Europe PMC). Proximity tokens carry a `proximity` object:
 * { style: 'field' | 'tilde', phrase, fields, distance }.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchPhrase(q, pos) {
  if (q[pos] !== '"' && q[pos] !== '\u201C' && q[pos] !== '\u201D') return null;

  const openChar = q[pos];
  // Find matching close quote (same char, or any double-quote variant)
  let end = pos + 1;
  while (end < q.length) {
    const ch = q[end];
    if (ch === '"' || ch === '\u201D' || (openChar !== '"' && ch === openChar)) {
      end++; // include the closing quote
      break;
    }
    end++;
  }

  // Check if followed by PubMed/PMC proximity syntax: [field:~N].
  // Field names may be long forms such as [Title/Abstract:~3].
  const afterPhrase = q.slice(end);
  const phrase = q.slice(pos, end);
  const proximityMatch = afterPhrase.match(/^\[([a-zA-Z][a-zA-Z/ ,-]*):~(\d+)\]/);
  if (proximityMatch) {
    const fullEnd = end + proximityMatch[0].length;
    return {
      type: 'PROXIMITY',
      value: q.slice(pos, fullEnd),
      start: pos,
      end: fullEnd,
      proximity: {
        style: 'field',
        phrase,
        fields: proximityMatch[1].split(',').map((f) => f.trim()),
        distance: Number(proximityMatch[2]),
      },
    };
  }

  // Check if followed by Europe PMC (Lucene) proximity syntax: "t1 t2"~N
  const tildeMatch = afterPhrase.match(/^~(\d+)(?![\w.])/);
  if (tildeMatch) {
    const fullEnd = end + tildeMatch[0].length;
    return {
      type: 'PROXIMITY',
      value: q.slice(pos, fullEnd),
      start: pos,
      end: fullEnd,
      proximity: { style: 'tilde', phrase, fields: [], distance: Number(tildeMatch[1]) },
    };
  }

  // Check if followed by a bracket field tag: [ti], [tiab], [mesh], etc.
  const bracketTagMatch = afterPhrase.match(/^\[([a-zA-Z0-9:]+)\]/);
  if (bracketTagMatch) {
    // Return the phrase as PHRASE and let the bracket tag be picked up next pass?
    // No — we return just the phrase. The bracket tag will be matched next iteration.
  }

  // Detect curly/smart quotes for Cochrane warning
  const value = q.slice(pos, end);
  return { type: 'PHRASE', value, start: pos, end };
}

/**
 * Match AREA[FieldName] — ClinicalTrials.gov syntax.
 * E.g. AREA[TitleSearch]cancer, AREA[StartDate]RANGE[01/01/2022, MAX]
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchAreaTag(q, pos) {
  const match = q.slice(pos).match(/^AREA\[([A-Za-z]+)\]/);
  if (!match) return null;
  return {
    type: 'AREA_FIELD_TAG',
    value: match[0],
    start: pos,
    end: pos + match[0].length,
  };
}

/**
 * Match RANGE[...] — ClinicalTrials.gov date range syntax.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchRange(q, pos) {
  const match = q.slice(pos).match(/^RANGE\[[^\]]*\]/);
  if (!match) return null;
  return {
    type: 'RANGE',
    value: match[0],
    start: pos,
    end: pos + match[0].length,
  };
}

/**
 * Match prefix-style field tags:
 *   - Europe PMC: TITLE:value, ABSTRACT:value, etc.
 *   - Google Scholar: intitle:value, author:value, source:value
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchPrefixFieldTag(q, pos) {
  const m = q.slice(pos).match(/^([A-Za-z][A-Za-z0-9_]*):/);
  if (!m) return null;
  const name = m[1];
  const token = { type: 'PREFIX_FIELD_TAG', value: m[0], start: pos, end: pos + m[0].length };

  // Google Scholar operators are lowercase and exact.
  if (SCHOLAR_PREFIX_OPS.has(name)) return token;

  // term:ti,ab is a Cochrane label after a term, not a FIELD: prefix.
  // Checked first so a lowercase word that happens to be a Europe PMC field
  // name (case:ti, body:ab) still reads as Cochrane.
  const after = q.slice(pos + m[0].length);
  const labels = after.match(/^([a-z]+(?:,[a-z]+)*)(?=$|[\s)])/);
  const isUpper = /^[A-Z][A-Z0-9_]+$/.test(name);
  if (labels && labels[1].split(',').every((l) => COCHRANE_LABELS.has(l))) {
    if (!(isUpper && EPMC_FIELD_SET.has(name))) return null;
  }

  // Europe PMC: field names are case-insensitive (live: body:stent ==
  // BODY:stent). Any all-caps NAME: is treated as a field so the validator
  // can report unknown ones; lowercase only when it is a real field.
  if (isUpper || EPMC_FIELD_SET.has(name.toUpperCase())) return token;

  return null;
}

/**
 * Match a Lucene range value: [2020-01-01 TO 2024-12-31], [2018 TO 2020].
 * Europe PMC uses these after a date field (FIRST_PDATE:[... TO ...]).
 * Must run before the bracket field tag matcher.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchLuceneRange(q, pos) {
  const m = q.slice(pos).match(/^\[[^\[\]]*\sTO\s[^\[\]]*\]/);
  if (!m) return null;
  return { type: 'RANGE', value: m[0], start: pos, end: pos + m[0].length };
}

/**
 * Cochrane Search Manager MeSH: `[mh` + whitespace + optional `^` (do not
 * explode) + a single-word or double-quoted descriptor + optional
 * `/QUALIFIER` or `/Q1,Q2` + `]`. The mandatory whitespace and descriptor keep
 * PubMed tags such as [mh], [mh:noexp] and [MeSH Terms] out of this matcher.
 */
const COCHRANE_MESH_RE =
  /^\[mh\s+\^?(?:"[^"\]]+"|[^\s"\]\/^]+)(?:\/[a-z]+(?:\s*,\s*[a-z]+)*)?\s*\]/i;

/**
 * Match Cochrane Search Manager MeSH syntax:
 *   [mh Stents], [mh ^Stents], [mh "Drug-Eluting Stents"],
 *   [mh ^"Drug-Eluting Stents"], [mh Stents/AE], [mh Stents/AE,CO]
 * Must run before matchBracketFieldTag.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchCochraneMesh(q, pos) {
  if (q[pos] !== '[') return null;
  const match = q.slice(pos).match(COCHRANE_MESH_RE);
  if (!match) return null;
  return {
    type: 'COCHRANE_MESH',
    value: match[0],
    start: pos,
    end: pos + match[0].length,
  };
}

/**
 * Match bracket-style field tags: [ti], [tiab], [mesh], [MeSH Terms], etc.
 * PubMed/PMC syntax.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchBracketFieldTag(q, pos) {
  if (q[pos] !== '[') return null;
  // Long-form tags contain '/', '-' and '_': [Title/Abstract],
  // [Body - All Words], [article_property].
  const match = q.slice(pos).match(/^\[([a-zA-Z0-9:/ _-]+)\]/);
  if (!match) return null;

  return {
    type: 'BRACKET_FIELD_TAG',
    value: match[0],
    start: pos,
    end: pos + match[0].length,
  };
}

/**
 * Match Cochrane colon-style field codes: :ti, :ab, :kw, :ti,ab, :ti,ab,kw, :crg
 * These typically appear after a closing parenthesis or a term.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchColonFieldTag(q, pos) {
  if (q[pos] !== ':') return null;
  // Must be preceded by ) or a word character (not start of string with nothing before)
  // Also after a wildcard or closing quote: stent*:ti,ab and "heart attack":ti
  if (pos > 0 && !/[\w)*?"\u201D]/.test(q[pos - 1])) return null;

  const match = q.slice(pos).match(/^:([a-zA-Z]+(?:,[a-zA-Z]+)*)/);
  if (!match) return null;

  return {
    type: 'COLON_FIELD_TAG',
    value: match[0],
    start: pos,
    end: pos + match[0].length,
  };
}

/**
 * Match Boolean and proximity operators:
 *   AND, OR, NOT (case-sensitive check done in validator)
 *   NEAR, NEAR/N, NEXT
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchOperator(q, pos) {
  const remaining = q.slice(pos);

  // NEAR/N operator (Cochrane)
  const nearN = remaining.match(/^NEAR\/(\d+)\b/);
  if (nearN) {
    return { type: 'OPERATOR_NEAR', value: nearN[0], start: pos, end: pos + nearN[0].length };
  }

  // NEAR operator (Cochrane)
  const near = remaining.match(/^NEAR\b/);
  if (near) {
    return { type: 'OPERATOR_NEAR', value: 'NEAR', start: pos, end: pos + 4 };
  }

  // NEXT operator (Cochrane)
  const next = remaining.match(/^NEXT\b/);
  if (next) {
    return { type: 'OPERATOR_NEXT', value: 'NEXT', start: pos, end: pos + 4 };
  }

  // Boolean operators — match both uppercase and lowercase for later validation
  const boolMatch = remaining.match(/^(AND|OR|NOT|and|or|not)\b/);
  if (boolMatch) {
    const raw = boolMatch[1];
    const upper = raw.toUpperCase();
    /** @type {TokenType} */
    let type;
    if (upper === 'AND') type = 'OPERATOR_AND';
    else if (upper === 'OR') type = 'OPERATOR_OR';
    else type = 'OPERATOR_NOT';
    return { type, value: raw, start: pos, end: pos + raw.length };
  }

  return null;
}

/**
 * Match parentheses.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchParen(q, pos) {
  if (q[pos] === '(') return { type: 'PAREN_OPEN', value: '(', start: pos, end: pos + 1 };
  if (q[pos] === ')') return { type: 'PAREN_CLOSE', value: ')', start: pos, end: pos + 1 };
  return null;
}

/**
 * Match search history references: #1, #2, #0 (clipboard), etc.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchHistoryRef(q, pos) {
  if (q[pos] !== '#') return null;
  const match = q.slice(pos).match(/^#(\d+)/);
  if (!match) return null;
  return { type: 'HISTORY_REF', value: match[0], start: pos, end: pos + match[0].length };
}

/**
 * Match minus prefix for Google Scholar exclusion: -term
 * Only matches if preceded by whitespace or start-of-string and followed by a word char.
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchMinusPrefix(q, pos) {
  if (q[pos] !== '-') return null;
  // Must be at start or preceded by space/open-paren
  if (pos > 0 && !/[\s(]/.test(q[pos - 1])) return null;
  // Must be followed by a word character or quote
  if (pos + 1 >= q.length || !/[\w"]/.test(q[pos + 1])) return null;
  return { type: 'MINUS_PREFIX', value: '-', start: pos, end: pos + 1 };
}

/**
 * Match a search term (word), detecting wildcards within it.
 * Handles: term, term*, *term, te*rm, wom?n
 *
 * @param {string} q
 * @param {number} pos
 * @returns {Token | null}
 */
function matchTerm(q, pos) {
  // A term is a sequence of word chars, *, ?, and hyphens (but not starting with space)
  const match = q.slice(pos).match(/^[a-zA-Z0-9*?][\w*?-]*/);
  if (!match) return null;

  const value = match[0];
  const end = pos + value.length;

  // Classify wildcard type
  if (value.startsWith('*') && value.length > 1 && !value.endsWith('*')) {
    return { type: 'WILDCARD_LEFT', value, start: pos, end };
  }
  if (value.endsWith('*') && !value.startsWith('*') && !value.slice(1, -1).includes('*')) {
    return { type: 'WILDCARD_RIGHT', value, start: pos, end };
  }
  if (value.includes('?') && /^[a-zA-Z]/.test(value)) {
    return { type: 'WILDCARD_SINGLE', value, start: pos, end };
  }
  if (/^[a-zA-Z]/.test(value) && value.slice(1, -1).includes('*') && !value.endsWith('*')) {
    return { type: 'WILDCARD_INTERNAL', value, start: pos, end };
  }

  return { type: 'TERM', value, start: pos, end };
}

/**
 * Ordered list of matcher functions. Priority matters — more specific patterns
 * must be tried before general ones.
 */
const MATCHERS = [
  matchPhrase,         // "..." phrases (must be before term to capture quoted strings)
  matchAreaTag,        // AREA[Field] (must be before term to not consume "AREA" as term)
  matchRange,          // RANGE[...] (must be before bracket tag)
  matchLuceneRange,    // [x TO y] Europe PMC ranges (must be before bracket tag)
  matchPrefixFieldTag, // FIELD: or intitle: (must be before term)
  matchOperator,       // AND, OR, NOT, NEAR, NEAR/N, NEXT (must be before term)
  matchHistoryRef,     // #1, #2
  matchMinusPrefix,    // -term
  matchParen,          // ( )
  matchCochraneMesh,   // [mh Term] Cochrane MeSH (must be before bracket tag)
  matchBracketFieldTag, // [tag] (after paren so we don't confuse [ with ()
  matchColonFieldTag,  // :ti, :ab (after other matchers)
  matchTerm,           // Plain terms and wildcards (catch-all for word-like things)
];

// ---------------------------------------------------------------------------
// Embase.com mode — extra matchers tried before the default ones
// ---------------------------------------------------------------------------

/** 'single-quoted phrase' (straight or curly). Embase.com's phrase syntax. */
function matchSingleQuotedPhrase(q, pos) {
  const open = q[pos];
  if (open !== "'" && open !== '‘') return null;
  if (pos > 0 && !/[\s(]/.test(q[pos - 1])) return null; // an apostrophe, not a quote
  let end = pos + 1;
  while (end < q.length && q[end] !== "'" && q[end] !== '’' && q[end] !== '\n') end++;
  const closed = end < q.length && q[end] !== '\n';
  if (closed) end++;
  const token = { type: 'PHRASE', value: q.slice(pos, end), start: pos, end };
  token.meta = { quote: open === "'" ? 'single' : 'curly-single', unclosed: !closed };
  return token;
}

/** [english]/lim, [conference abstract]/lim, [2010-2020]/py */
function matchLimitTag(q, pos) {
  if (q[pos] !== '[') return null;
  const m = q.slice(pos).match(/^\[[^\]\n]+\]\/([a-z]+)/i);
  if (!m) return null;
  return { type: 'LIMIT_TAG', value: m[0], start: pos, end: pos + m[0].length, meta: { suffix: m[1].toLowerCase() } };
}

/** /exp, /de, /mj after a quoted term or word; a bare trailing / is Ovid heading syntax. */
function matchEmtreeSuffix(q, pos) {
  if (q[pos] !== '/' || pos === 0) return null;
  if (!/['’"\w]/.test(q[pos - 1])) return null;
  const m = q.slice(pos).match(/^\/([a-z]*)(?![a-z0-9])/i);
  if (!m) return null;
  return { type: 'EMTREE_SUFFIX', value: m[0], start: pos, end: pos + m[0].length, meta: { suffix: m[1].toLowerCase() } };
}

/** NEXT/n, and near/n or next/n in any case. */
function matchProximityN(q, pos) {
  const m = q.slice(pos).match(/^(near|next)\/(\d+)\b/i);
  if (!m) return null;
  const type = m[1].toUpperCase() === 'NEAR' ? 'OPERATOR_NEAR' : 'OPERATOR_NEXT';
  return { type, value: m[0], start: pos, end: pos + m[0].length };
}

/** Ovid adjN, recognised so Embase.com can flag it. */
function matchAdj(q, pos) {
  if (pos > 0 && /\w/.test(q[pos - 1])) return null;
  const m = q.slice(pos).match(/^adj(\d*)(?![A-Za-z0-9_])/i);
  if (!m) return null;
  return { type: 'OPERATOR_ADJ', value: m[0], start: pos, end: pos + m[0].length };
}

/** Ovid .ti,ab. field suffix, recognised so Embase.com can flag it. */
function matchDotSuffix(q, pos) {
  if (q[pos] !== '.' || pos === 0 || /\s/.test(q[pos - 1])) return null;
  const m = q.slice(pos).match(/^\.([A-Za-z]{2,3}(?:,[A-Za-z]{2,3})*)\.?(?![A-Za-z0-9])/);
  if (!m) return null;
  return { type: 'DOT_FIELD_TAG', value: m[0], start: pos, end: pos + m[0].length, meta: { fields: m[1].toLowerCase().split(',') } };
}

/** :ti,ab,kw after a quote, word, wildcard or ) — Embase.com puts it after 'phrases'. */
function matchEmbaseColonTag(q, pos) {
  if (q[pos] !== ':' || pos === 0) return null;
  if (!/[)'’"\w*?$]/.test(q[pos - 1])) return null;
  const m = q.slice(pos).match(/^:([a-zA-Z]+(?:,[a-zA-Z]+)*)/);
  if (!m) return null;
  return { type: 'COLON_FIELD_TAG', value: m[0], start: pos, end: pos + m[0].length };
}

/** A term containing the $ wildcard (zero or one character on Embase.com). */
function matchDollarTerm(q, pos) {
  const m = q.slice(pos).match(/^[a-zA-Z0-9*?$][\w*?$-]*/);
  if (!m || !m[0].includes('$')) return null;
  const value = m[0];
  const type = /^[*$?]/.test(value) ? 'WILDCARD_LEFT' : 'WILDCARD_SINGLE';
  return { type, value, start: pos, end: pos + value.length };
}

const EMBASE_COM_MATCHERS = [
  matchSingleQuotedPhrase,
  matchLimitTag,
  matchEmtreeSuffix,
  matchProximityN,
  matchAdj,
  matchDotSuffix,
  matchEmbaseColonTag,
  matchDollarTerm,
  ...MATCHERS,
];

export default tokenize;
