/**
 * Embase.com rules — the shared rule set plus Embase.com-only checks.
 * Works on tokens from `tokenize(query, { mode: 'embase-com' })`.
 *
 * Sources (fetched 29 Nov 2026):
 *   [ELS] https://www.elsevier.support/embase/answer/can-i-use-boolean-operators-wildcards-and-proximity-operators-in-embase
 *         AND/OR/NOT, no precedence (left to right after parentheses), NEAR/n,
 *         NEXT/n, * (one or more), ? (exactly one), $ (zero or one),
 *         at least 3 characters before *, no leading wildcard, wildcards work
 *         inside phrases and with field limits.
 *   [UW]  https://guides.lib.uw.edu/embase/search
 *         'term'/exp, 'term'/de, /mj, :ti :ab :kw :ti,ab,kw :de, single quotes
 *         for phrases, #2 AND #6 history combining.
 *   [EHJ] Koeckerling et al., Eur Heart J 2023, PMC10011342, Appendix 1:
 *         :ab,ti,kw (any order), [conference abstract]/lim, [english]/lim.
 *
 * @module embase-com-rules
 */

/** @typedef {import('../types/index.d.ts').Token} Token */
/** @typedef {import('../types/index.d.ts').Violation} Violation */
/** @typedef {import('../types/index.d.ts').DialectConfig} DialectConfig */

import { checkSharedRules } from './validator.js';

function violation(rule, message, severity, start, end, suggestion) {
  /** @type {Violation} */
  const v = { rule, message, severity, databases: [], start, end };
  if (suggestion) v.suggestion = suggestion;
  return v;
}

/**
 * @param {Token[]} tokens
 * @param {string} query
 * @param {DialectConfig} dialect
 * @returns {Violation[]}
 */
export function checkEmbaseCom(tokens, query, dialect) {
  const out = checkSharedRules(tokens, query, dialect);
  const colon = new Set(dialect.allowedColonTags);
  const suffixes = new Set(dialect.allowedEmtreeSuffixes || []);

  for (const t of tokens) {
    switch (t.type) {
      case 'PHRASE':
        if (t.meta?.unclosed) {
          out.push(violation('EMBASE_COM_UNMATCHED_QUOTE',
            'Unmatched single quote — close the phrase with \'', 'error', t.start, t.end));
        } else if (t.meta?.quote === 'curly-single') {
          // UNVERIFIED: whether Embase.com accepts curly single quotes.
          out.push(violation('EMBASE_COM_CURLY_QUOTES',
            `Curly quotes in ${t.value} usually come from a PDF or Word copy — use straight single quotes`,
            'warning', t.start, t.end, 'Replace ‘ and ’ with \''));
        }
        break;
      case 'EMTREE_SUFFIX':
        if (t.meta.suffix === '') {
          out.push(violation('EMBASE_COM_OVID_SYNTAX',
            'A bare trailing / is Ovid subject-heading syntax — Embase.com uses \'term\'/exp or \'term\'/de',
            'error', t.start, t.end, 'Write \'stent\'/exp (exploded) or \'stent\'/de (not exploded)'));
        } else if (!suffixes.has(t.meta.suffix)) {
          // UNVERIFIED: the full list of Embase.com /xx suffixes.
          out.push(violation('EMBASE_COM_UNKNOWN_SUFFIX',
            `${t.value} is not a recognised Embase.com suffix (expected /exp, /de or /mj)`,
            'warning', t.start, t.end));
        }
        break;
      case 'LIMIT_TAG':
        // UNVERIFIED: [..]/lim limit syntax beyond the EHJ appendix example.
        if (!['lim', 'py'].includes(t.meta.suffix)) {
          out.push(violation('EMBASE_COM_UNKNOWN_SUFFIX',
            `${t.value} is not a recognised Embase.com limit (expected [..]/lim)`,
            'warning', t.start, t.end));
        }
        break;
      case 'DOT_FIELD_TAG': {
        const codes = t.meta.fields.join(',');
        out.push(violation('EMBASE_COM_OVID_SYNTAX',
          `${t.value} is Ovid field syntax — Embase.com uses colon field codes`,
          'error', t.start, t.end, `Use :${codes} instead of ${t.value}`));
        break;
      }
      case 'OPERATOR_ADJ':
        out.push(violation('EMBASE_COM_OVID_SYNTAX',
          `${t.value} is Ovid proximity syntax — Embase.com uses NEAR/n (any order) or NEXT/n (in order)`,
          'error', t.start, t.end, 'Use NEAR/3 instead of adj3'));
        break;
      case 'COLON_FIELD_TAG':
        for (const code of t.value.slice(1).toLowerCase().split(',')) {
          if (code === 'ft' || code === 'tx') {
            out.push(violation('EMBASE_COM_NO_FULL_TEXT',
              `Embase.com has no full-text field (:${code}); it searches records, not article full text`,
              'error', t.start, t.end, 'Use :ti,ab,kw'));
          } else if (!colon.has(code)) {
            // UNVERIFIED: Embase.com has many more field codes than this list.
            out.push(violation('EMBASE_COM_UNKNOWN_FIELD',
              `:${code} is not a field code this validator knows for Embase.com`,
              'warning', t.start, t.end, 'Common codes: :ti :ab :kw :ti,ab,kw :de :au'));
          }
        }
        break;
      default:
        break;
    }
  }
  return out;
}

export default checkEmbaseCom;
