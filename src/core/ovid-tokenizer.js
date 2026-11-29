/**
 * Ovid tokenizer mode — used for Ovid MEDLINE and Embase on Ovid.
 *
 * Reached through `tokenize(query, { mode: 'ovid' })`. Ovid's grammar
 * conflicts with every other dialect, so it has its own scanner:
 *   - lowercase `and` / `or` / `not` are operators, not terms
 *   - `.` and `/` are syntax: `stent.ti,ab.`, `exp Stents/`, `Stents/ae,co`
 *   - bare numbers are set (line) references: `1 or 2`, `or/1-5`
 *   - adjacent words are a phrase, quotes are optional
 *
 * Multi-line input: each non-empty line is one Ovid set, numbered 1..N in
 * order (blank lines are skipped and do not count). Every token carries
 * `line`, the set number it belongs to. A line may start with its own number
 * as a label (`3 exp Stents/` or `3. exp Stents/`, as published strategy
 * appendices print them): a leading integer equal to the line's set number is
 * a LINE_LABEL, never a set reference.
 *
 * @module ovid-tokenizer
 */

/** @typedef {import('../types/index.d.ts').Token} Token */

const LETTER = 'A-Za-z0-9\\u00C0-\\u024F';
/** One word of an unquoted subject heading: `Drug-Eluting`, `Bypass,`, `Alzheimer's`. */
const HEADING_WORD = `[${LETTER}][${LETTER}_,'\u2019&+\\-]*`;
const HEADING_RE = new RegExp(
  `^(exp[ \\t]+)?(\\*)?(?:"([^"\\n]+)"|'([^'\\n]+)'|\u2018([^\u2019\\n]+)\u2019|(${HEADING_WORD}(?:[ \\t]+${HEADING_WORD})*))\\/` +
  `(?:([A-Za-z]{2}(?:,[A-Za-z]{2})*)(?![A-Za-z]))?`,
  'i',
);
const OPERATOR_WORDS = /^(and|or|not|adj\d*|exp)$/i;

/** Embase.com subject heading syntax, recognised so Ovid can flag it: `'stent'/exp`, `stent/mj`. */
const EMBASE_COM_HEADING_RE = /^(?:'[^'\n]+'|\u2018[^\u2019\n]+\u2019|[A-Za-z0-9][\w-]*)\/(exp|de|mj)(?![A-Za-z])/i;

/** Ovid term: letters/digits plus wildcard characters. `.` is never part of a term. */
const TERM_RE = new RegExp(`^[*$]?[${LETTER}][${LETTER}_\\-'\u2019#?*$]*`);

/**
 * Split a query into Ovid lines (sets).
 *
 * @param {string} query
 * @returns {{ setNumber: number, start: number, end: number, text: string }[]}
 */
export function splitOvidLines(query) {
  const lines = [];
  let setNumber = 0;
  let start = 0;
  for (let i = 0; i <= query.length; i++) {
    if (i === query.length || query[i] === '\n') {
      let end = i;
      if (end > start && query[end - 1] === '\r') end--;
      const text = query.slice(start, end);
      if (text.trim().length > 0) {
        setNumber++;
        lines.push({ setNumber, start, end, text });
      }
      start = i + 1;
    }
  }
  return lines;
}

/**
 * Tokenize a query using Ovid grammar.
 *
 * @param {string} query
 * @returns {Token[]}
 */
export function tokenizeOvid(query) {
  /** @type {Token[]} */
  const tokens = [];
  for (const line of splitOvidLines(query)) {
    tokenizeLine(line, tokens);
  }
  return tokens;
}

/**
 * @param {{ setNumber: number, start: number, end: number, text: string }} line
 * @param {Token[]} out
 */
function tokenizeLine(line, out) {
  const { text, setNumber } = line;
  const base = line.start;
  const lineTokens = [];
  const push = (type, s, e, meta) => {
    const tok = { type, value: text.slice(s, e), start: base + s, end: base + e, line: setNumber };
    if (meta) tok.meta = meta;
    lineTokens.push(tok);
  };

  let pos = 0;
  while (pos < text.length && /\s/.test(text[pos])) pos++;

  // Optional label: the line's own number, as appendices print it.
  // `1 or 2` on line 1 is a self-reference, not label + "or 2", so a number
  // followed by an operator is never a label.
  const label = text.slice(pos).match(/^(\d+)[.)]?[ \t]+(?=\S)(?!(?:and|or|not|adj\d*)(?![\w$*#?]))/i);
  if (label && Number(label[1]) === setNumber) {
    const labelLen = label[0].trimEnd().length;
    push('LINE_LABEL', pos, pos + labelLen, { setNumber });
    pos += label[0].length;
  }

  // Whole-line commands: `limit 5 to english language`, `remove duplicates from 6`.
  const rest = text.slice(pos);
  const limit = rest.match(/^(limit)([ \t]+)(\d+)([ \t]+)(to\b.*?)\s*$/i);
  if (limit) {
    const kw = pos;
    push('OVID_COMMAND', kw, kw + limit[1].length, { command: 'limit' });
    const n = kw + limit[1].length + limit[2].length;
    push('SET_REF', n, n + limit[3].length, { ref: Number(limit[3]) });
    const spec = n + limit[3].length + limit[4].length;
    push('OVID_LIMIT_SPEC', spec, spec + limit[5].length);
    out.push(...lineTokens);
    return;
  }
  const dedupe = rest.match(/^(remove[ \t]+duplicates[ \t]+from)([ \t]+)(\d+)(.*?)\s*$/i);
  if (dedupe) {
    push('OVID_COMMAND', pos, pos + dedupe[1].length, { command: 'remove duplicates' });
    const n = pos + dedupe[1].length + dedupe[2].length;
    push('SET_REF', n, n + dedupe[3].length, { ref: Number(dedupe[3]) });
    if (dedupe[4].trim()) {
      const s = n + dedupe[3].length + (dedupe[4].length - dedupe[4].trimStart().length);
      push('OVID_LIMIT_SPEC', s, n + dedupe[3].length + dedupe[4].length);
    }
    out.push(...lineTokens);
    return;
  }

  while (pos < text.length) {
    if (/\s/.test(text[pos])) { pos++; continue; }
    const r = text.slice(pos);
    const prevChar = pos > 0 ? text[pos - 1] : ' ';
    const atWordStart = /[\s(]/.test(prevChar);
    let m;

    // `or/1-5`, `and/3,4` — combine a list or range of sets.
    if ((m = r.match(/^(or|and)\/(\d+(?:[ \t]*-[ \t]*\d+)?(?:[ \t]*,[ \t]*\d+(?:[ \t]*-[ \t]*\d+)?)*)/i)) && atWordStart) {
      const ranges = m[2].split(',').map((part) => {
        const [a, b] = part.split('-').map((x) => Number(x.trim()));
        return b === undefined ? [a, a] : [a, b];
      });
      push('COMBINE', pos, pos + m[0].length, { operator: m[1].toUpperCase(), ranges });
      pos += m[0].length;
      continue;
    }

    // Embase.com heading syntax pasted into Ovid: 'stent'/exp
    if (atWordStart && (m = r.match(EMBASE_COM_HEADING_RE))) {
      push('SUBJECT_HEADING', pos, pos + m[0].length, { platform: 'embase-com', suffix: m[1].toLowerCase() });
      pos += m[0].length;
      continue;
    }

    // Subject heading: exp *Drug-Eluting Stents/ae,co
    if (atWordStart && (m = r.match(HEADING_RE)) && !r.slice(m[0].length).match(/^[\w$*#?]/)) {
      const unquoted = m[6];
      const words = unquoted ? unquoted.split(/[ \t]+/).map((w) => w.replace(/,$/, '')) : [];
      if (!words.some((w) => OPERATOR_WORDS.test(w))) {
        const heading = m[3] ?? m[4] ?? m[5] ?? unquoted;
        push('SUBJECT_HEADING', pos, pos + m[0].length, {
          heading,
          exploded: Boolean(m[1]),
          focus: Boolean(m[2]),
          subheadings: m[7] ? m[7].toLowerCase().split(',') : [],
          quote: m[3] ? '"' : m[4] ? "'" : m[5] ? 'curly' : null,
        });
        pos += m[0].length;
        continue;
      }
    }

    // Double-quoted phrase (straight or curly).
    if (r[0] === '"' || r[0] === '\u201C' || r[0] === '\u201D') {
      let e = 1;
      while (e < r.length && r[e] !== '"' && r[e] !== '\u201D' && r[e] !== '\u201C') e++;
      if (e < r.length) e++;
      push('PHRASE', pos, pos + e);
      pos += e;
      continue;
    }

    // Frequency qualifier: /freq=3
    if ((m = r.match(/^\/freq=(\d+)/i))) {
      push('FREQUENCY', pos, pos + m[0].length, { freq: Number(m[1]) });
      pos += m[0].length;
      continue;
    }

    // Field suffix: .ti. .ti,ab,kf. (the closing dot is optional: `.tw`).
    // `detached` marks one written after a space, which attaches to nothing.
    if ((m = r.match(/^\.([A-Za-z]{2,3}(?:,[A-Za-z]{2,3})*)\.?(?![A-Za-z0-9])/))) {
      const meta = { fields: m[1].toLowerCase().split(',') };
      if (pos === 0 || /\s/.test(prevChar)) meta.detached = true;
      push('DOT_FIELD_TAG', pos, pos + m[0].length, meta);
      pos += m[0].length;
      continue;
    }

    // Proximity: adj, adjN (case-insensitive)
    if ((m = r.match(/^adj(\d*)(?![A-Za-z0-9_])/i))) {
      push('OPERATOR_ADJ', pos, pos + m[0].length, { distance: m[1] ? Number(m[1]) : 1 });
      pos += m[0].length;
      continue;
    }

    // Other platforms' proximity operators, recognised so they can be flagged.
    if ((m = r.match(/^(NEAR|NEXT)\/\d+(?![A-Za-z0-9_])/i)) || (m = r.match(/^(NEAR|NEXT)(?![A-Za-z0-9_\/])/))) {
      push(m[1].toUpperCase() === 'NEAR' ? 'OPERATOR_NEAR' : 'OPERATOR_NEXT', pos, pos + m[0].length);
      pos += m[0].length;
      continue;
    }

    // Booleans — case-insensitive in Ovid.
    if ((m = r.match(/^(and|or|not)(?![A-Za-z0-9_$*#?'\-])/i))) {
      const up = m[1].toUpperCase();
      push(up === 'AND' ? 'OPERATOR_AND' : up === 'OR' ? 'OPERATOR_OR' : 'OPERATOR_NOT', pos, pos + m[0].length);
      pos += m[0].length;
      continue;
    }

    // #N — not Ovid syntax, recognised so it can be flagged.
    if ((m = r.match(/^#\d+/))) {
      push('HISTORY_REF', pos, pos + m[0].length);
      pos += m[0].length;
      continue;
    }

    if (r[0] === '(') { push('PAREN_OPEN', pos, pos + 1); pos++; continue; }
    if (r[0] === ')') { push('PAREN_CLOSE', pos, pos + 1); pos++; continue; }

    // `[mp=title, abstract, ...]` is the annotation Ovid prints in its search
    // history; it comes along when a strategy is copied from the history.
    if ((m = r.match(/^\[mp=[^\]\n]*\]/i))) {
      push('OVID_ANNOTATION', pos, pos + m[0].length);
      pos += m[0].length;
      continue;
    }

    // PubMed [tag] — recognised so it can be flagged.
    if ((m = r.match(/^\[[^\]\n]*\]/))) {
      push('BRACKET_FIELD_TAG', pos, pos + m[0].length);
      pos += m[0].length;
      continue;
    }

    // Cochrane / Embase.com :ti,ab — recognised so it can be flagged.
    if ((prevChar === ')' || /\w/.test(prevChar)) && (m = r.match(/^:([A-Za-z]+(?:,[A-Za-z]+)*)/))) {
      push('COLON_FIELD_TAG', pos, pos + m[0].length);
      pos += m[0].length;
      continue;
    }

    // Bare integer: a set reference (reclassified below when it sits inside a phrase).
    if ((m = r.match(/^\d+(?![A-Za-z0-9_.$*#?'\-])/))) {
      push('SET_REF', pos, pos + m[0].length, { ref: Number(m[0]) });
      pos += m[0].length;
      continue;
    }

    if ((m = r.match(TERM_RE))) {
      push(classifyTerm(m[0]), pos, pos + m[0].length);
      pos += m[0].length;
      continue;
    }

    push('UNKNOWN', pos, pos + 1);
    pos++;
  }

  // A number next to a word is part of a phrase (`covid 19`, `type 2 diabetes`),
  // not a set reference. Left to right, so `type 2 3` settles as one phrase.
  // UNVERIFIED: Ovid's exact rule for numbers inside phrases.
  const wordTypes = new Set(['TERM', 'WILDCARD_RIGHT', 'WILDCARD_LEFT', 'WILDCARD_INTERNAL', 'WILDCARD_SINGLE']);
  for (let i = 0; i < lineTokens.length; i++) {
    const t = lineTokens[i];
    if (t.type !== 'SET_REF') continue;
    const prev = lineTokens[i - 1];
    const next = lineTokens[i + 1];
    if ((prev && wordTypes.has(prev.type)) || (next && wordTypes.has(next.type))) {
      t.type = 'TERM';
      t.meta = { numeric: true };
    }
  }

  out.push(...lineTokens);
}

/**
 * Classify an Ovid term by its wildcard characters.
 *   *  $       unlimited right truncation (`stent*`, `stent$`)
 *   *N $N     truncation limited to N extra characters (`stent$2`)
 *   #         exactly one character (`wom#n`)
 *   ?         zero or one character (`p?ediatric`)
 *
 * @param {string} value
 * @returns {import('../types/index.d.ts').TokenType}
 */
export function classifyTerm(value) {
  if (/^[*$]/.test(value)) return 'WILDCARD_LEFT';
  if (!/[*$#?]/.test(value)) return 'TERM';
  const truncAtEnd = /[*$]\d*$/.test(value);
  const body = truncAtEnd ? value.replace(/[*$]\d*$/, '') : value;
  if (/[*$]/.test(body)) return 'WILDCARD_INTERNAL';
  if (/[#?]/.test(body)) return truncAtEnd ? 'WILDCARD_INTERNAL' : 'WILDCARD_SINGLE';
  return 'WILDCARD_RIGHT';
}

export default tokenizeOvid;
