/**
 * Search Syntax Validator — UI Application
 *
 * Handles the interactive UI for the validator demo:
 * - Debounced real-time validation
 * - Syntax highlighting overlay
 * - Database multi-select dropdown
 * - Violation cards with expand/collapse
 */

const { validate, tokenize } = window.SearchValidator;

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------
const queryInput = document.getElementById('query-input');
const highlightLayer = document.getElementById('highlight-layer');
const dbToggle = document.getElementById('db-toggle');
const dbToggleText = document.getElementById('db-toggle-text');
const dbDropdown = document.getElementById('db-dropdown');
const violationsList = document.getElementById('violations-list');
const violationCount = document.getElementById('violation-count');
const validationStatus = document.getElementById('validation-status');
const emptyState = document.getElementById('empty-state');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let debounceTimer = null;
const DEBOUNCE_MS = 300;

// Database display names and abbreviations
const DB_META = {
  'pubmed':         { abbr: 'PM',  name: 'PubMed' },
  'pmc':            { abbr: 'PMC', name: 'PMC' },
  'cochrane':       { abbr: 'CL',  name: 'Cochrane' },
  'clinicaltrials': { abbr: 'CT',  name: 'ClinicalTrials.gov' },
  'google-scholar': { abbr: 'GS',  name: 'Google Scholar' },
  'europe-pmc':     { abbr: 'EP',  name: 'Europe PMC' },
  'embase':         { abbr: 'EM',  name: 'Embase' },
};

const SEVERITY_ICONS = {
  error:   '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="1.5"/><line x1="5" y1="5" x2="11" y2="11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="11" y1="5" x2="5" y2="11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  warning: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 1.5L14.5 13.5H1.5L8 1.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><line x1="8" y1="6" x2="8" y2="9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.5" r="0.75" fill="currentColor"/></svg>',
  info:    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="1.5"/><line x1="8" y1="7" x2="8" y2="11.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="5" r="0.75" fill="currentColor"/></svg>',
};

// ---------------------------------------------------------------------------
// Token type → CSS class mapping for syntax highlighting
// ---------------------------------------------------------------------------
const TOKEN_CLASS_MAP = {
  'TERM':              'token-term',
  'PHRASE':            'token-phrase',
  'OPERATOR_AND':      'token-operator',
  'OPERATOR_OR':       'token-operator',
  'OPERATOR_NOT':      'token-operator',
  'OPERATOR_NEAR':     'token-operator',
  'OPERATOR_NEXT':     'token-operator',
  'PAREN_OPEN':        'token-paren',
  'PAREN_CLOSE':       'token-paren',
  'BRACKET_FIELD_TAG': 'token-field-tag',
  'COLON_FIELD_TAG':   'token-field-tag',
  'AREA_FIELD_TAG':    'token-field-tag',
  'PREFIX_FIELD_TAG':  'token-field-tag',
  'WILDCARD_RIGHT':    'token-wildcard',
  'WILDCARD_LEFT':     'token-wildcard',
  'WILDCARD_INTERNAL': 'token-wildcard',
  'WILDCARD_SINGLE':   'token-wildcard',
  'PROXIMITY':         'token-proximity',
  'HISTORY_REF':       'token-history-ref',
  'MINUS_PREFIX':      'token-minus',
  'RANGE':             'token-range',
  'UNKNOWN':           'token-unknown',
};

// ---------------------------------------------------------------------------
// Get selected databases
// ---------------------------------------------------------------------------
function getSelectedDatabases() {
  const checkboxes = dbDropdown.querySelectorAll('input[type="checkbox"]:checked');
  return Array.from(checkboxes).map(cb => cb.value);
}

function updateToggleText() {
  const selected = getSelectedDatabases();
  if (selected.length === 0) {
    dbToggleText.textContent = 'Select databases...';
  } else if (selected.length === 1) {
    dbToggleText.textContent = DB_META[selected[0]]?.name || selected[0];
  } else {
    dbToggleText.textContent = `${selected.length} databases selected`;
  }
}

// ---------------------------------------------------------------------------
// Syntax highlighting
// ---------------------------------------------------------------------------
function buildHighlightHTML(query, tokens, violations) {
  if (!query) return '';

  // Build a set of character positions that have violations, keyed by severity
  const charSeverity = new Array(query.length).fill(null);
  for (const v of violations) {
    for (let i = v.start; i < v.end && i < query.length; i++) {
      // Errors take priority over warnings, warnings over info
      const current = charSeverity[i];
      if (!current || severityRank(v.severity) > severityRank(current)) {
        charSeverity[i] = v.severity;
      }
    }
  }

  // Build spans for each token, filling gaps with plain text
  let html = '';
  let pos = 0;

  for (const token of tokens) {
    // Fill whitespace gap before this token
    if (token.start > pos) {
      html += escapeHTML(query.slice(pos, token.start));
    }

    const tokenClass = TOKEN_CLASS_MAP[token.type] || 'token-term';
    const underlineClass = getUnderlineClass(token.start, token.end, charSeverity);
    const classes = [tokenClass, underlineClass].filter(Boolean).join(' ');

    html += `<span class="${classes}">${escapeHTML(token.value)}</span>`;
    pos = token.end;
  }

  // Trailing text
  if (pos < query.length) {
    html += escapeHTML(query.slice(pos));
  }

  return html;
}

function severityRank(severity) {
  if (severity === 'error') return 3;
  if (severity === 'warning') return 2;
  if (severity === 'info') return 1;
  return 0;
}

function getUnderlineClass(start, end, charSeverity) {
  // Find the highest severity within this token's range
  let maxSev = null;
  for (let i = start; i < end; i++) {
    if (charSeverity[i] && (!maxSev || severityRank(charSeverity[i]) > severityRank(maxSev))) {
      maxSev = charSeverity[i];
    }
  }
  if (maxSev === 'error') return 'token-error-underline';
  if (maxSev === 'warning') return 'token-warning-underline';
  if (maxSev === 'info') return 'token-info-underline';
  return '';
}

function escapeHTML(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Violation cards
// ---------------------------------------------------------------------------
function renderViolations(violations, query) {
  violationsList.innerHTML = '';

  if (violations.length === 0 && query.trim().length > 0) {
    const selectedDbs = getSelectedDatabases();
    violationsList.innerHTML = `
      <div class="all-clear">
        <div class="all-clear-icon">
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
            <circle cx="24" cy="24" r="20" stroke="currentColor" stroke-width="2"/>
            <path d="M16 24L22 30L32 18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <p>All checks passed</p>
        <p class="all-clear-sub">Valid for ${selectedDbs.map(db => DB_META[db]?.name || db).join(', ')}</p>
      </div>
    `;
    return;
  }

  if (violations.length === 0) {
    violationsList.appendChild(emptyState);
    emptyState.style.display = 'flex';
    return;
  }

  emptyState.style.display = 'none';

  for (const v of violations) {
    const card = document.createElement('div');
    card.className = `violation-card severity-${v.severity}`;

    // Snippet: the problematic text
    const snippet = query.slice(v.start, v.end);

    // Database badges
    const badges = v.databases.length > 0
      ? v.databases.map(db => `<span class="db-badge" data-db="${db}">${DB_META[db]?.abbr || db}</span>`).join('')
      : '<span class="db-badge" data-db="structural">ALL</span>';

    card.innerHTML = `
      <div class="violation-summary">
        <div class="violation-icon">${SEVERITY_ICONS[v.severity] || ''}</div>
        <div class="violation-content">
          <div class="violation-message">${escapeHTML(v.message)}</div>
          <div class="violation-badges">${badges}</div>
        </div>
      </div>
      <div class="violation-detail">
        ${snippet ? `<div class="violation-snippet">${escapeHTML(snippet)}</div>` : ''}
        ${v.suggestion ? `<div class="violation-suggestion"><strong>Suggestion:</strong> ${escapeHTML(v.suggestion)}</div>` : ''}
      </div>
    `;

    // Toggle expand/collapse on click
    const summary = card.querySelector('.violation-summary');
    summary.addEventListener('click', () => {
      card.classList.toggle('expanded');
    });

    violationsList.appendChild(card);
  }
}

function updateViolationCount(violations) {
  const errors = violations.filter(v => v.severity === 'error').length;
  const warnings = violations.filter(v => v.severity === 'warning').length;
  const infos = violations.filter(v => v.severity === 'info').length;

  const parts = [];
  if (errors > 0) parts.push(`${errors} error${errors > 1 ? 's' : ''}`);
  if (warnings > 0) parts.push(`${warnings} warning${warnings > 1 ? 's' : ''}`);
  if (infos > 0) parts.push(`${infos} info`);

  violationCount.textContent = parts.length > 0 ? parts.join(', ') : '';
}

function updateValidationStatus(query, violations) {
  if (!query.trim()) {
    validationStatus.textContent = '';
    validationStatus.className = 'validation-status';
    return;
  }

  const errors = violations.filter(v => v.severity === 'error').length;
  const warnings = violations.filter(v => v.severity === 'warning').length;

  if (errors > 0) {
    validationStatus.textContent = `${errors} issue${errors > 1 ? 's' : ''} found`;
    validationStatus.className = 'validation-status invalid';
  } else if (warnings > 0) {
    validationStatus.textContent = `${warnings} warning${warnings > 1 ? 's' : ''}`;
    validationStatus.className = 'validation-status warning-only';
  } else {
    validationStatus.textContent = 'Valid';
    validationStatus.className = 'validation-status valid';
  }
}

// ---------------------------------------------------------------------------
// Main validate + render loop
// ---------------------------------------------------------------------------
function runValidation() {
  const query = queryInput.value;
  const databases = getSelectedDatabases();

  if (!query.trim() || databases.length === 0) {
    highlightLayer.innerHTML = '';
    renderViolations([], '');
    updateViolationCount([]);
    updateValidationStatus('', []);
    return;
  }

  const result = validate(query, databases);

  // Update highlight layer
  highlightLayer.innerHTML = buildHighlightHTML(query, result.tokens, result.violations);

  // Update violations panel
  renderViolations(result.violations, query);
  updateViolationCount(result.violations);
  updateValidationStatus(query, result.violations);
}

function debouncedValidation() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runValidation, DEBOUNCE_MS);
}

// ---------------------------------------------------------------------------
// Sync scroll between textarea and highlight layer
// ---------------------------------------------------------------------------
function syncScroll() {
  highlightLayer.scrollTop = queryInput.scrollTop;
  highlightLayer.scrollLeft = queryInput.scrollLeft;
}

// ---------------------------------------------------------------------------
// Event listeners
// ---------------------------------------------------------------------------

// Query input
queryInput.addEventListener('input', debouncedValidation);
queryInput.addEventListener('scroll', syncScroll);

// Database selector dropdown
dbToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  dbDropdown.classList.toggle('open');
});

document.addEventListener('click', (e) => {
  if (!dbDropdown.contains(e.target) && e.target !== dbToggle) {
    dbDropdown.classList.remove('open');
  }
});

// Database checkbox changes
dbDropdown.addEventListener('change', () => {
  updateToggleText();
  runValidation(); // Re-validate immediately on db change
});

// Initialize
updateToggleText();
