/**
 * Ovid rules — structural (Phase 1) and platform (Phase 2) checks for the
 * medline-ovid and embase-ovid dialects. Works on tokens from
 * `tokenize(query, { mode: 'ovid' })`.
 *
 * Multi-line strategies: each non-empty line is one Ovid set, numbered from 1.
 * Structural checks run per line. A set reference (`3`, `or/1-5`,
 * `limit 6 to ...`) must point at an EARLIER line; a reference to the current
 * line or a later one is OVID_SET_REF_UNDEFINED.
 *
 * Sources (fetched 29 Nov 2026):
 *   [MB]  https://libguides.lib.umanitoba.ca/ovid/fields  /subject  /proximity  /truncation
 *   [MBS] https://libguides.lib.umanitoba.ca/SRresourcesForLibrarians/SearchSyntax
 *   [RU]  https://libguides.ru.nl/EmbaseEN/SearchbyWord  /CombineSearches  /Emtree
 *   [SYD] https://library.sydney.edu.au/content/dam/library/documents/support/embase_searchingguide.pdf
 *   [SDU] https://www.sdu.dk/-/media/files/bibliotek/pdf/ovid-eng.pdf
 *   [ABDN] https://www.abdn.ac.uk/library/documents/guides/qgmed008.pdf
 *   [CD013508] Ski et al., Cochrane Database Syst Rev 2024, PMC10996021, Appendix 1
 *   [EHJ] Koeckerling et al., Eur Heart J 2023, PMC10011342, Appendix 1
 * SGUL, McGill and Monash guides could not be fetched (TLS error, 404, no syntax
 * on the page). Ovid's own field guides return HTTP 402 to automated fetches.
 *
 * @module ovid-rules
 */

/** @typedef {import('../types/index.d.ts').Token} Token */
/** @typedef {import('../types/index.d.ts').Violation} Violation */
/** @typedef {import('../types/index.d.ts').DialectConfig} DialectConfig */

import { splitOvidLines } from './ovid-tokenizer.js';

const BOOL = new Set(['OPERATOR_AND', 'OPERATOR_OR', 'OPERATOR_NOT']);
const BINARY = new Set(['OPERATOR_AND', 'OPERATOR_OR', 'OPERATOR_NOT', 'OPERATOR_ADJ', 'OPERATOR_NEAR', 'OPERATOR_NEXT']);
const WORD = new Set(['TERM', 'WILDCARD_RIGHT', 'WILDCARD_LEFT', 'WILDCARD_INTERNAL', 'WILDCARD_SINGLE', 'PHRASE']);
/** Self-contained operands that cannot sit next to another operand without an operator. */
const UNIT = new Set(['SUBJECT_HEADING', 'SET_REF', 'COMBINE', 'HISTORY_REF']);
/** Tokens that attach to the operand before them and don't count for placement. */
const ATTACHED = new Set(['DOT_FIELD_TAG', 'FREQUENCY', 'COLON_FIELD_TAG', 'BRACKET_FIELD_TAG', 'OVID_ANNOTATION', 'LINE_LABEL']);

function violation(rule, message, severity, start, end, suggestion) {
  /** @type {Violation} */
  const v = { rule, message, severity, databases: [], start, end };
  if (suggestion) v.suggestion = suggestion;
  return v;
}

// ---------------------------------------------------------------------------
// Phase 1 — structure, per line
// ---------------------------------------------------------------------------

/**
 * Structural validation for Ovid input.
 *
 * @param {Token[]} tokens - Ovid-mode tokens.
 * @param {string} query
 * @returns {{ errors: Violation[], structurallyComplete: boolean }}
 */
export function parseOvid(tokens, query) {
  /** @type {Violation[]} */
  const errors = [];
  const byLine = groupByLine(tokens);

  for (const line of splitOvidLines(query)) {
    checkQuotes(line, errors);
    const lineTokens = byLine.get(line.setNumber) || [];
    if (lineTokens.some((t) => t.type === 'OVID_COMMAND')) continue; // commands are fixed-shape
    checkParens(lineTokens, errors);
    checkPlacement(lineTokens, errors);
  }

  const structurallyComplete = errors.every((e) => e.severity !== 'error');
  return { errors, structurallyComplete };
}

function groupByLine(tokens) {
  const map = new Map();
  for (const t of tokens) {
    if (!map.has(t.line)) map.set(t.line, []);
    map.get(t.line).push(t);
  }
  return map;
}

function checkQuotes(line, errors) {
  const straight = [...line.text].filter((c) => c === '"').length;
  if (straight % 2 !== 0) {
    const at = line.start + line.text.lastIndexOf('"');
    errors.push(violation('UNMATCHED_QUOTES',
      `Unmatched quotation mark on line ${line.setNumber} — every opening quote needs a closing quote`,
      'error', at, at + 1));
  }
  const curly = line.text.search(/[“”]/);
  if (curly !== -1) {
    errors.push(violation('SMART_QUOTES_DETECTED',
      'Smart/curly quotes detected — use straight quotes (") instead',
      'warning', line.start + curly, line.start + curly + 1,
      'Replace “ and ” with "'));
  }
}

function checkParens(lineTokens, errors) {
  const stack = [];
  for (const t of lineTokens) {
    if (t.type === 'PAREN_OPEN') stack.push(t);
    else if (t.type === 'PAREN_CLOSE') {
      if (stack.length === 0) {
        errors.push(violation('UNMATCHED_PAREN', 'Unmatched closing parenthesis', 'error', t.start, t.end));
      } else stack.pop();
    }
  }
  for (const t of stack) {
    errors.push(violation('UNMATCHED_PAREN', 'Unmatched opening parenthesis', 'error', t.start, t.end));
  }
}

function checkPlacement(lineTokens, errors) {
  const sig = lineTokens.filter((t) => !ATTACHED.has(t.type));

  // Attached tokens need something to attach to.
  for (let i = 0; i < lineTokens.length; i++) {
    const t = lineTokens[i];
    const prev = lineTokens[i - 1];
    if (t.type === 'DOT_FIELD_TAG') {
      if (t.meta.detached || !prev || !(WORD.has(prev.type) || prev.type === 'PAREN_CLOSE')) {
        errors.push(violation('OVID_FIELD_SUFFIX_NO_TERM',
          `Field suffix ${t.value} must directly follow a term, a phrase or a closing parenthesis`,
          'error', t.start, t.end, 'Attach it with no space: stent.ti,ab. or (stent or graft).ti,ab.'));
      }
    }
    if (t.type === 'FREQUENCY' && (!prev || prev.type !== 'DOT_FIELD_TAG')) {
      // UNVERIFIED: whether Ovid accepts /freq=N without a field suffix.
      errors.push(violation('OVID_FREQ_NEEDS_FIELD',
        `${t.value} applies to a fielded search; put it after a field suffix, e.g. stent.ti,ab. /freq=3`,
        'warning', t.start, t.end));
    }
  }

  for (let i = 0; i < sig.length; i++) {
    const t = sig[i];
    const prev = sig[i - 1] || null;
    const next = sig[i + 1] || null;
    const isAdj = t.type === 'OPERATOR_ADJ';

    if (BINARY.has(t.type)) {
      const missingLeft = !prev || prev.type === 'PAREN_OPEN';
      const missingRight = !next || next.type === 'PAREN_CLOSE';
      if (isAdj && (missingLeft || missingRight || BINARY.has(prev?.type) || BINARY.has(next?.type))) {
        errors.push(violation('OVID_ADJ_MISSING_OPERAND',
          `${t.value} needs a term on both sides, e.g. stent adj3 thromb*`,
          'error', t.start, t.end));
        continue;
      }
      if (!prev && BOOL.has(t.type)) {
        // UNVERIFIED for NOT: Ovid's not is binary ("77 not 78"); a leading not is treated as an error.
        errors.push(violation('LEADING_OPERATOR', `Line cannot start with ${t.value}`, 'error', t.start, t.end));
      } else if (prev && prev.type === 'PAREN_OPEN' && BOOL.has(t.type)) {
        errors.push(violation('OPERATOR_AFTER_OPEN_PAREN',
          `${t.value} cannot appear immediately after an opening parenthesis`, 'error', t.start, t.end));
      }
      if (!next && BOOL.has(t.type)) {
        errors.push(violation('TRAILING_OPERATOR',
          `Line cannot end with ${t.value} — add a search term after it`, 'error', t.start, t.end));
      } else if (next && next.type === 'PAREN_CLOSE' && BOOL.has(t.type)) {
        errors.push(violation('OPERATOR_BEFORE_CLOSE_PAREN',
          `${t.value} cannot appear immediately before a closing parenthesis`, 'error', t.start, t.end));
      }
      if (prev && BINARY.has(prev.type) && prev.type !== 'OPERATOR_ADJ') {
        errors.push(violation('ADJACENT_OPERATORS',
          `Adjacent operators "${prev.value} ${t.value}" — a search term is required between them`,
          'error', prev.start, t.end));
      }
      continue;
    }

    if (t.type === 'PAREN_OPEN' && next && next.type === 'PAREN_CLOSE') {
      errors.push(violation('EMPTY_GROUP', 'Empty parenthetical group — add search terms between ( )',
        'error', t.start, next.end));
    }

    // Two operands side by side with no operator. Words next to words are a
    // phrase in Ovid, so only self-contained units and groups count here.
    // UNVERIFIED: the exact Ovid error for e.g. `exp Stents/ stent*.tw.`.
    if (prev && startsOperand(t) && endsOperand(prev) &&
        (UNIT.has(t.type) || UNIT.has(prev.type) || prev.type === 'PAREN_CLOSE' || t.type === 'PAREN_OPEN')) {
      errors.push(violation('OVID_MISSING_OPERATOR',
        `Missing operator between "${prev.value}" and "${t.value}" — join them with and, or, not or adjN`,
        'error', prev.start, t.end));
    }
  }
}

function startsOperand(t) {
  return WORD.has(t.type) || UNIT.has(t.type) || t.type === 'PAREN_OPEN';
}

function endsOperand(t) {
  return WORD.has(t.type) || UNIT.has(t.type) || t.type === 'PAREN_CLOSE';
}

// ---------------------------------------------------------------------------
// Phase 2 — platform rules
// ---------------------------------------------------------------------------

/**
 * Ovid platform rules for one Ovid dialect.
 *
 * @param {Token[]} tokens
 * @param {string} _query
 * @param {DialectConfig} dialect
 * @returns {Violation[]}
 */
export function checkOvid(tokens, _query, dialect) {
  /** @type {Violation[]} */
  const out = [];
  const allowed = new Set(dialect.allowedOvidFields || []);
  const elsewhere = dialect.ovidFieldsElsewhere || {};

  for (const t of tokens) {
    switch (t.type) {
      case 'SET_REF':
        checkRef(t, t.meta.ref, t.meta.ref, out);
        break;
      case 'COMBINE':
        for (const [a, b] of t.meta.ranges) {
          if (a > b || a < 1) {
            out.push(violation('OVID_COMBINE_RANGE_INVALID',
              `Range ${a}-${b} in ${t.value} is invalid — write the lower line number first`,
              'error', t.start, t.end));
          } else {
            checkRef(t, a, b, out);
          }
        }
        break;
      case 'HISTORY_REF':
        out.push(violation('OVID_HASH_SET_REF',
          `${t.value} is not Ovid syntax — Ovid refers to earlier lines by bare number`,
          'error', t.start, t.end, `Use ${t.value.slice(1)} instead of ${t.value}, e.g. 1 or 2`));
        break;
      case 'DOT_FIELD_TAG':
        for (const f of t.meta.fields) checkField(t, f, allowed, elsewhere, dialect, out);
        break;
      case 'SUBJECT_HEADING':
        if (t.meta.platform === 'embase-com') {
          out.push(violation('OVID_EMBASE_COM_SYNTAX',
            `${t.value} is Embase.com syntax — on Ovid, write the heading with a trailing slash`,
            'error', t.start, t.end,
            t.meta.suffix === 'exp' ? 'Use exp Heading/ (e.g. exp stent/)' : 'Use Heading/ (e.g. stent/); focus is *Heading/'));
        } else if (t.meta.quote === 'curly') {
          // UNVERIFIED: whether Ovid tolerates curly quotes around a heading.
          out.push(violation('OVID_CURLY_QUOTES',
            `Curly quotes around ${t.value} usually come from a PDF or Word copy — use straight quotes or none`,
            'warning', t.start, t.end));
        }
        break;
      case 'COLON_FIELD_TAG': {
        const fields = t.value.slice(1);
        out.push(violation('OVID_COLON_FIELD_NOT_SUPPORTED',
          `${t.value} is Cochrane/Embase.com field syntax — Ovid uses dot suffixes`,
          'error', t.start, t.end, `Use .${fields}. instead of ${t.value}`));
        break;
      }
      case 'BRACKET_FIELD_TAG':
        out.push(violation('OVID_BRACKET_FIELD_NOT_SUPPORTED',
          `${t.value} is PubMed field syntax — Ovid uses dot suffixes such as .ti,ab.`,
          'error', t.start, t.end));
        break;
      case 'OVID_ANNOTATION':
        // UNVERIFIED: what Ovid does when the [mp=...] display note is pasted back in.
        out.push(violation('OVID_HISTORY_ANNOTATION',
          `${t.value} is the note Ovid prints in its search history, not search syntax`,
          'warning', t.start, t.end, 'Delete the [mp=...] note before pasting the strategy into Ovid'));
        break;
      case 'OPERATOR_NEAR':
      case 'OPERATOR_NEXT':
        out.push(violation('OVID_NEAR_NOT_SUPPORTED',
          `${t.value} is not an Ovid operator — Ovid proximity is adjN`,
          'error', t.start, t.end, 'Use adjN, e.g. stent adj3 thromb*'));
        break;
      case 'WILDCARD_LEFT':
        // [RU] "* ... can only be used at the end of a word"; Ovid Tools portal: no front truncation.
        out.push(violation('LEFT_TRUNCATION_NOT_SUPPORTED',
          `Ovid does not support left truncation (${t.value})`,
          'error', t.start, t.end));
        break;
      case 'WILDCARD_INTERNAL':
        checkInternal(t, out);
        break;
      case 'UNKNOWN':
        out.push(violation('OVID_UNRECOGNIZED_CHARACTER',
          `"${t.value}" is not part of Ovid search syntax`,
          'warning', t.start, t.end,
          t.value === '‐' || t.value === '–' ? 'Replace the typographic dash with a plain hyphen (-)' : undefined));
        break;
      default:
        break;
    }
  }
  return out;
}

function checkRef(t, from, to, out) {
  const bad = [];
  if (from < 1) bad.push(from);
  else if (to >= t.line) bad.push(Math.max(from, t.line));
  if (bad.length) {
    out.push(violation('OVID_SET_REF_UNDEFINED',
      `Line ${t.line} refers to set ${bad[0]}, which does not exist yet — each line is a set and can only combine earlier lines`,
      'error', t.start, t.end));
  }
}

function checkField(t, field, allowed, elsewhere, dialect, out) {
  if (field === 'tx') {
    out.push(violation('OVID_FULL_TEXT_FIELD',
      'Ovid MEDLINE/Embase have no full-text field; .tx. only works in Ovid full-text journal collections',
      'error', t.start, t.end, 'Use .tw. (title and abstract text words) or .mp.'));
    return;
  }
  if (allowed.has(field)) return;
  if (elsewhere[field]) {
    out.push(violation('OVID_FIELD_NOT_IN_DATABASE',
      `.${field}. is not a ${dialect.name} field — it belongs to ${elsewhere[field]}`,
      'error', t.start, t.end));
    return;
  }
  out.push(violation('OVID_UNKNOWN_FIELD',
    `.${field}. is not a known ${dialect.name} field code`,
    'error', t.start, t.end,
    'Common codes: .ti. .ab. .ti,ab. .tw. .kf. .mp. .sh. .pt.'));
}

function checkInternal(t, out) {
  const v = t.value;
  const truncAtEnd = /[*$]\d*$/.test(v);
  const body = truncAtEnd ? v.replace(/[*$]\d*$/, '') : v;
  if (/[*$]/.test(body)) {
    // [RU] "* ... can only be used at the end of a word".
    out.push(violation('OVID_INTERNAL_TRUNCATION',
      `In ${v}, * and $ truncate only at the end of a word — use # (exactly one character) or ? (zero or one) inside a word`,
      'error', t.start, t.end));
    return;
  }
  if (truncAtEnd && /[#?]/.test(body)) {
    // [SDU] "you cannot use both truncation (*) and wild card (?) in one word,
    // thus searching for p?ediatric* is equal to searching p*".
    out.push(violation('OVID_MIXED_WILDCARDS',
      `${v} mixes a wildcard and truncation in one word; Ovid then truncates at the first wildcard (p?ediatric* searches as p*)`,
      'warning', t.start, t.end, 'Use either the wildcard or the truncation, or search two variants'));
  }
}

export default checkOvid;
