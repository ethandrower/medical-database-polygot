/**
 * Parser — converts a token stream into an Abstract Syntax Tree (AST).
 *
 * Handles structural validation (Phase 1):
 *   - Matching parentheses
 *   - Matching quotation marks
 *   - Operators must have operands on both sides (binary) or right side (NOT)
 *   - No adjacent boolean operators
 *   - No empty parenthetical groups
 *   - No trailing/leading boolean operators
 *
 * The AST produced is used by the validator for Phase 2 (database-specific) checks.
 *
 * Grammar (informal):
 *   Expression  = OrExpr
 *   OrExpr      = AndExpr ( 'OR' AndExpr )*
 *   AndExpr     = NotExpr ( 'AND' NotExpr )*
 *   NotExpr     = 'NOT' NotExpr | Primary
 *   Primary     = '(' Expression ')' FieldTag?
 *               | Phrase FieldTag?
 *               | Term FieldTag?
 *               | HistoryRef
 *               | CochraneMesh
 *               | ProximityExpr
 *               | PrefixFieldTag Term
 *               | AreaFieldTag Term
 *               | MinusPrefix Primary
 *
 * Note: This parser uses recursive descent. Operator precedence in the parser
 * is standard (NOT > AND > OR), but the validator will warn when queries rely
 * on precedence that differs across databases.
 *
 * @module parser
 */

/** @typedef {import('../types/index.d.ts').Token} Token */
/** @typedef {import('../types/index.d.ts').ASTNode} ASTNode */
/** @typedef {import('../types/index.d.ts').Violation} Violation */

/**
 * @typedef {Object} ParseResult
 * @property {ASTNode | null} ast - The parsed AST, or null if the query is empty.
 * @property {Violation[]} errors - Phase 1 structural violations.
 * @property {boolean} structurallyComplete - True if no structural errors found.
 */

/**
 * Parse a token stream into an AST, performing Phase 1 structural validation.
 *
 * @param {Token[]} tokens - Token stream from the tokenizer.
 * @param {string} query - Original query string (for error position reporting).
 * @returns {ParseResult}
 */
export function parse(tokens, query) {
  /** @type {Violation[]} */
  const errors = [];

  // Phase 1a: Check for unmatched quotes in the raw query
  checkUnmatchedQuotes(query, errors);

  // Phase 1b: Check for unmatched parentheses / brackets in the token stream
  checkUnmatchedParens(tokens, errors);

  // Phase 1c: Check for adjacent operators, trailing/leading operators, empty groups
  checkOperatorPlacement(tokens, errors);

  // If there are structural errors (severity=error), still attempt a best-effort
  // parse but mark as structurally incomplete. Warnings don't block Phase 2.
  const structurallyComplete = errors.filter(e => e.severity === 'error').length === 0;

  // Build AST from token stream
  const state = { tokens, pos: 0 };
  let ast = null;

  if (tokens.length > 0) {
    try {
      ast = parseExpression(state);
    } catch (_e) {
      // Parse failed — structural issues already captured in errors
      ast = null;
    }
  }

  return { ast, errors, structurallyComplete };
}

// ---------------------------------------------------------------------------
// Phase 1 structural checks
// ---------------------------------------------------------------------------

/**
 * Check for unmatched quotation marks in the raw query.
 * Counts straight quotes (") and flags if odd number found.
 * Also flags curly/smart quotes as a separate check.
 *
 * @param {string} query
 * @param {Violation[]} errors
 */
function checkUnmatchedQuotes(query, errors) {
  let straightCount = 0;
  for (const ch of query) {
    if (ch === '"') straightCount++;
  }

  if (straightCount % 2 !== 0) {
    errors.push({
      rule: 'UNMATCHED_QUOTES',
      message: 'Unmatched quotation mark — every opening quote needs a closing quote',
      severity: 'error',
      databases: [],
      start: query.lastIndexOf('"'),
      end: query.lastIndexOf('"') + 1,
    });
  }

  // Check for curly/smart quotes
  const curlyOpen = query.indexOf('\u201C');
  const curlyClose = query.indexOf('\u201D');
  if (curlyOpen !== -1 || curlyClose !== -1) {
    const pos = curlyOpen !== -1 ? curlyOpen : curlyClose;
    errors.push({
      rule: 'SMART_QUOTES_DETECTED',
      message: 'Smart/curly quotes detected — use straight quotes (") instead',
      severity: 'warning',
      databases: [],
      start: pos,
      end: pos + 1,
      suggestion: 'Replace \u201C and \u201D with "',
    });
  }
}

/**
 * Check for unmatched parentheses and brackets.
 *
 * @param {Token[]} tokens
 * @param {Violation[]} errors
 */
function checkUnmatchedParens(tokens, errors) {
  /** @type {{ type: string, token: Token }[]} */
  const stack = [];

  for (const token of tokens) {
    if (token.type === 'PAREN_OPEN') {
      stack.push({ type: 'paren', token });
    } else if (token.type === 'PAREN_CLOSE') {
      if (stack.length === 0 || stack[stack.length - 1].type !== 'paren') {
        errors.push({
          rule: 'UNMATCHED_PAREN',
          message: 'Unmatched closing parenthesis',
          severity: 'error',
          databases: [],
          start: token.start,
          end: token.end,
        });
      } else {
        stack.pop();
      }
    }
  }

  // Any remaining items on the stack are unmatched openers
  for (const item of stack) {
    errors.push({
      rule: 'UNMATCHED_PAREN',
      message: 'Unmatched opening parenthesis',
      severity: 'error',
      databases: [],
      start: item.token.start,
      end: item.token.end,
    });
  }
}

/**
 * Check for operator placement issues:
 *   - Leading boolean operator (query starts with AND/OR)
 *   - Trailing boolean operator (query ends with AND/OR/NOT)
 *   - Adjacent boolean operators (AND OR, NOT NOT, etc.)
 *   - Empty parenthetical groups: ()
 *   - Missing operand between operator and paren/field tag
 *
 * @param {Token[]} tokens
 * @param {Violation[]} errors
 */
function checkOperatorPlacement(tokens, errors) {
  const boolTypes = new Set(['OPERATOR_AND', 'OPERATOR_OR', 'OPERATOR_NOT']);
  const termLike = new Set([
    'TERM', 'PHRASE', 'WILDCARD_RIGHT', 'WILDCARD_LEFT',
    'WILDCARD_INTERNAL', 'WILDCARD_SINGLE', 'HISTORY_REF', 'PROXIMITY',
    // A range is the value of a field (FIRST_PDATE:[a TO b],
    // AREA[StartDate]RANGE[a, b]), so it is an operand: "x AND <range>"
    // is complete.
    'RANGE',
    'COCHRANE_MESH',
  ]);

  // Filter out field tags for adjacency checking (they attach to a preceding term)
  const significant = tokens.filter(t =>
    t.type !== 'BRACKET_FIELD_TAG' &&
    t.type !== 'COLON_FIELD_TAG' &&
    t.type !== 'AREA_FIELD_TAG' &&
    t.type !== 'PREFIX_FIELD_TAG'
  );

  for (let i = 0; i < significant.length; i++) {
    const token = significant[i];
    const prev = i > 0 ? significant[i - 1] : null;
    const next = i < significant.length - 1 ? significant[i + 1] : null;

    // Leading binary operator (AND/OR at start — NOT is fine as unary)
    if (i === 0 && (token.type === 'OPERATOR_AND' || token.type === 'OPERATOR_OR')) {
      errors.push({
        rule: 'LEADING_OPERATOR',
        message: `Query cannot start with ${token.value}`,
        severity: 'error',
        databases: [],
        start: token.start,
        end: token.end,
      });
    }

    // Trailing operator
    if (i === significant.length - 1 && boolTypes.has(token.type)) {
      errors.push({
        rule: 'TRAILING_OPERATOR',
        message: `Query cannot end with ${token.value} — add a search term after it`,
        severity: 'error',
        databases: [],
        start: token.start,
        end: token.end,
      });
    }

    // Adjacent boolean operators
    if (boolTypes.has(token.type) && prev && boolTypes.has(prev.type)) {
      errors.push({
        rule: 'ADJACENT_OPERATORS',
        message: `Adjacent operators "${prev.value} ${token.value}" — a search term is required between them`,
        severity: 'error',
        databases: [],
        start: prev.start,
        end: token.end,
      });
    }

    // Empty group: ( )
    if (token.type === 'PAREN_OPEN' && next && next.type === 'PAREN_CLOSE') {
      errors.push({
        rule: 'EMPTY_GROUP',
        message: 'Empty parenthetical group — add search terms between ( )',
        severity: 'error',
        databases: [],
        start: token.start,
        end: next.end,
      });
    }

    // Binary operator (AND/OR) right after open paren
    if ((token.type === 'OPERATOR_AND' || token.type === 'OPERATOR_OR') &&
        prev && prev.type === 'PAREN_OPEN') {
      errors.push({
        rule: 'OPERATOR_AFTER_OPEN_PAREN',
        message: `${token.value} cannot appear immediately after an opening parenthesis`,
        severity: 'error',
        databases: [],
        start: token.start,
        end: token.end,
      });
    }

    // Operator right before close paren
    if (boolTypes.has(token.type) && next && next.type === 'PAREN_CLOSE') {
      errors.push({
        rule: 'OPERATOR_BEFORE_CLOSE_PAREN',
        message: `${token.value} cannot appear immediately before a closing parenthesis`,
        severity: 'error',
        databases: [],
        start: token.start,
        end: token.end,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Recursive descent parser
// ---------------------------------------------------------------------------

/**
 * @typedef {{ tokens: Token[], pos: number }} ParserState
 */

/**
 * Peek at the current token without consuming it.
 * @param {ParserState} state
 * @returns {Token | null}
 */
function peek(state) {
  return state.pos < state.tokens.length ? state.tokens[state.pos] : null;
}

/**
 * Consume and return the current token.
 * @param {ParserState} state
 * @returns {Token}
 */
function advance(state) {
  return state.tokens[state.pos++];
}

/**
 * Parse a full expression (entry point for recursive descent).
 * Expression = OrExpr
 *
 * @param {ParserState} state
 * @returns {ASTNode}
 */
function parseExpression(state) {
  return parseOrExpr(state);
}

/**
 * OrExpr = AndExpr ( 'OR' AndExpr )*
 *
 * @param {ParserState} state
 * @returns {ASTNode}
 */
function parseOrExpr(state) {
  let left = parseAndExpr(state);

  while (peek(state) && peek(state).type === 'OPERATOR_OR') {
    const op = advance(state);
    const right = parseAndExpr(state);
    left = {
      type: 'BinaryExpression',
      operator: 'OR',
      left,
      right,
      tokens: [op, ...left.tokens, ...right.tokens],
    };
  }

  return left;
}

/**
 * AndExpr = NotExpr ( 'AND' NotExpr )*
 * Also handles implicit AND (two terms next to each other without operator).
 *
 * @param {ParserState} state
 * @returns {ASTNode}
 */
function parseAndExpr(state) {
  let left = parseNotExpr(state);

  while (peek(state)) {
    const next = peek(state);

    // Explicit AND
    if (next.type === 'OPERATOR_AND') {
      const op = advance(state);
      const right = parseNotExpr(state);
      left = {
        type: 'BinaryExpression',
        operator: 'AND',
        left,
        right,
        tokens: [op, ...left.tokens, ...right.tokens],
      };
      continue;
    }

    // Implicit AND: if the next token is a term-like, paren, prefix-field, minus, NOT, etc.
    // but NOT OR or close-paren (which belong to an outer expression)
    if (next.type !== 'OPERATOR_OR' &&
        next.type !== 'PAREN_CLOSE' &&
        next.type !== 'OPERATOR_NEAR' &&
        next.type !== 'OPERATOR_NEXT') {
      // Check it's something that can start a primary expression
      const startTypes = new Set([
        'TERM', 'PHRASE', 'WILDCARD_RIGHT', 'WILDCARD_LEFT',
        'WILDCARD_INTERNAL', 'WILDCARD_SINGLE', 'PAREN_OPEN',
        'HISTORY_REF', 'PROXIMITY', 'PREFIX_FIELD_TAG', 'AREA_FIELD_TAG',
        'MINUS_PREFIX', 'OPERATOR_NOT', 'COCHRANE_MESH',
      ]);
      if (startTypes.has(next.type)) {
        const right = parseNotExpr(state);
        left = {
          type: 'BinaryExpression',
          operator: 'AND',
          left,
          right,
          tokens: [...left.tokens, ...right.tokens],
        };
        continue;
      }
    }

    break;
  }

  return left;
}

/**
 * NotExpr = 'NOT' NotExpr | NearExpr
 *
 * @param {ParserState} state
 * @returns {ASTNode}
 */
function parseNotExpr(state) {
  if (peek(state) && peek(state).type === 'OPERATOR_NOT') {
    const op = advance(state);
    const operand = parseNotExpr(state);
    return {
      type: 'UnaryExpression',
      operator: 'NOT',
      operand,
      tokens: [op, ...operand.tokens],
    };
  }
  return parseNearExpr(state);
}

/**
 * NearExpr = Primary ( ('NEAR' | 'NEAR/N' | 'NEXT') Primary )*
 *
 * @param {ParserState} state
 * @returns {ASTNode}
 */
function parseNearExpr(state) {
  let left = parsePrimary(state);

  while (peek(state) &&
         (peek(state).type === 'OPERATOR_NEAR' || peek(state).type === 'OPERATOR_NEXT')) {
    const op = advance(state);
    const right = parsePrimary(state);
    left = {
      type: 'ProximitySearch',
      operator: op.value,
      left,
      right,
      tokens: [op, ...left.tokens, ...right.tokens],
    };
  }

  return left;
}

/**
 * Primary = '(' Expression ')' ColonFieldTag?
 *         | Phrase BracketFieldTag?
 *         | Proximity
 *         | HistoryRef
 *         | CochraneMesh
 *         | PrefixFieldTag Primary
 *         | AreaFieldTag Primary
 *         | MinusPrefix Primary
 *         | Term BracketFieldTag?
 *
 * @param {ParserState} state
 * @returns {ASTNode}
 */
function parsePrimary(state) {
  const token = peek(state);
  if (!token) throw new Error('Unexpected end of input');

  // Grouped expression
  if (token.type === 'PAREN_OPEN') {
    const open = advance(state);
    const expr = parseExpression(state);
    const close = peek(state);
    if (close && close.type === 'PAREN_CLOSE') {
      advance(state);
    }
    const node = {
      type: /** @type {const} */ ('Group'),
      expression: expr,
      tokens: [open, ...(close ? [close] : []), ...expr.tokens],
    };

    // Check for Cochrane colon field tag after group: (terms):ti,ab
    if (peek(state) && peek(state).type === 'COLON_FIELD_TAG') {
      const fieldTag = advance(state);
      return {
        type: /** @type {const} */ ('FieldedTerm'),
        term: node,
        fieldTag,
        tokens: [...node.tokens, fieldTag],
      };
    }

    return node;
  }

  // Proximity search (PubMed "t1 t2"[field:~N])
  if (token.type === 'PROXIMITY') {
    const prox = advance(state);
    return { type: /** @type {const} */ ('ProximitySearch'), value: prox.value, tokens: [prox] };
  }

  // Phrase, possibly followed by bracket field tag
  if (token.type === 'PHRASE') {
    const phrase = advance(state);
    const node = { type: /** @type {const} */ ('Phrase'), value: phrase.value, tokens: [phrase] };

    if (peek(state) && peek(state).type === 'BRACKET_FIELD_TAG') {
      const fieldTag = advance(state);
      return {
        type: /** @type {const} */ ('FieldedTerm'),
        term: node,
        fieldTag,
        tokens: [...node.tokens, fieldTag],
      };
    }

    return node;
  }

  // Cochrane MeSH: [mh Term] is a complete operand on its own
  if (token.type === 'COCHRANE_MESH') {
    const mesh = advance(state);
    return { type: /** @type {const} */ ('SearchTerm'), value: mesh.value, tokens: [mesh] };
  }

  // History reference
  if (token.type === 'HISTORY_REF') {
    const ref = advance(state);
    return { type: /** @type {const} */ ('HistoryRef'), value: ref.value, tokens: [ref] };
  }

  // Prefix field tag (Europe PMC or Google Scholar): TITLE:term, intitle:term
  if (token.type === 'PREFIX_FIELD_TAG') {
    const fieldTag = advance(state);
    const term = parsePrimary(state);
    return {
      type: /** @type {const} */ ('FieldedTerm'),
      term,
      fieldTag,
      tokens: [fieldTag, ...term.tokens],
    };
  }

  // AREA field tag (ClinicalTrials.gov)
  if (token.type === 'AREA_FIELD_TAG') {
    const fieldTag = advance(state);
    const term = parsePrimary(state);
    return {
      type: /** @type {const} */ ('FieldedTerm'),
      term,
      fieldTag,
      tokens: [fieldTag, ...term.tokens],
    };
  }

  // Minus prefix (Google Scholar exclusion)
  if (token.type === 'MINUS_PREFIX') {
    const minus = advance(state);
    const operand = parsePrimary(state);
    return {
      type: /** @type {const} */ ('UnaryExpression'),
      operator: '-',
      operand,
      tokens: [minus, ...operand.tokens],
    };
  }

  // Term (including wildcards), possibly followed by bracket or colon field tag
  const termTypes = new Set([
    'TERM', 'WILDCARD_RIGHT', 'WILDCARD_LEFT',
    'WILDCARD_INTERNAL', 'WILDCARD_SINGLE',
  ]);
  if (termTypes.has(token.type)) {
    const term = advance(state);
    const node = { type: /** @type {const} */ ('SearchTerm'), value: term.value, tokens: [term] };

    // Check for PubMed bracket field tag
    if (peek(state) && peek(state).type === 'BRACKET_FIELD_TAG') {
      const fieldTag = advance(state);
      return {
        type: /** @type {const} */ ('FieldedTerm'),
        term: node,
        fieldTag,
        tokens: [...node.tokens, fieldTag],
      };
    }

    // Check for Cochrane colon field tag directly after a term (less common, but valid)
    if (peek(state) && peek(state).type === 'COLON_FIELD_TAG') {
      const fieldTag = advance(state);
      return {
        type: /** @type {const} */ ('FieldedTerm'),
        term: node,
        fieldTag,
        tokens: [...node.tokens, fieldTag],
      };
    }

    return node;
  }

  // RANGE token (ClinicalTrials.gov) — treat as a term
  if (token.type === 'RANGE') {
    const range = advance(state);
    return { type: /** @type {const} */ ('SearchTerm'), value: range.value, tokens: [range] };
  }

  // Fallback: consume as unknown term
  const unknown = advance(state);
  return { type: /** @type {const} */ ('SearchTerm'), value: unknown.value, tokens: [unknown] };
}

export default parse;
