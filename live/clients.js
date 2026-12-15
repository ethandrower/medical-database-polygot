/**
 * Thin clients for the public search APIs the dialects describe.
 *
 * Used only by the opt-in live conformance run (`npm run test:live`).
 * Every client returns plain data and never throws on an HTTP error, so a
 * probe can assert on "the database rejected this" as easily as on hits.
 *
 * Etiquette: NCBI allows 3 requests/second without an API key; Europe PMC
 * and ClinicalTrials.gov ask for similar restraint. Requests are serialised
 * through one queue with a minimum gap between them.
 */

const MIN_GAP_MS = 400;
const USER_AGENT = 'search-syntax-validator-live-conformance';

let last = 0;
async function throttle() {
  const wait = last + MIN_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
}

async function getJson(url, params) {
  await throttle();
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(u, { headers: { 'User-Agent': USER_AGENT } });
      const text = await res.text();
      // 5xx = transient server error; 429 = rate limited (NCBI does this
      // when a long run bursts past 3 requests/second).
      if (res.status >= 500 || res.status === 429) {
        lastError = { status: res.status, body: text.slice(0, 300) };
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      let json = null;
      try { json = JSON.parse(text); } catch { /* non-JSON error body */ }
      return { status: res.status, json, text };
    } catch (e) {
      lastError = { status: 0, body: String(e) };
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  return { status: lastError.status, json: null, text: lastError.body };
}

/**
 * NCBI E-utilities esearch (db = 'pubmed' | 'pmc').
 * `translation` is how NCBI actually interpreted the query, which is the
 * ground truth for "was this field tag recognised?".
 */
export async function ncbi(db, term) {
  const { status, json, text } = await getJson(
    'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi',
    { db, term, retmax: '0', retmode: 'json' },
  );
  const r = json?.esearchresult ?? {};
  return {
    status,
    count: r.count !== undefined ? Number(r.count) : null,
    translation: r.querytranslation ?? '',
    errors: r.errorlist ?? null,
    warnings: r.warninglist ?? null,
    raw: json ? undefined : text.slice(0, 300),
  };
}

/** Every field name and code NCBI publishes for a database, lowercased (einfo). */
export async function ncbiFieldNames(db) {
  const { json } = await getJson(
    'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/einfo.fcgi',
    { db, retmode: 'json' },
  );
  const fields = json?.einforesult?.dbinfo?.[0]?.fieldlist;
  if (!fields?.length) throw new Error(`einfo returned no fields for ${db}`);
  return [...new Set(fields.flatMap((f) => [f.name, f.fullname]).map((n) => n.toLowerCase().trim()))];
}

/** True when NCBI ignored the tag and fell back to an All Fields search. */
export function ncbiFellBackToAllFields(result) {
  return /\[All Fields\]/.test(result.translation);
}

/** Europe PMC REST search. */
export async function europePmc(query) {
  const { status, json, text } = await getJson(
    'https://www.ebi.ac.uk/europepmc/webservices/rest/search',
    { query, format: 'json', pageSize: '1' },
  );
  return {
    status,
    count: json?.hitCount ?? null,
    error: json ? (json.errMsg ?? null) : text.slice(0, 300),
  };
}

/** ClinicalTrials.gov API v2 (query.term is the same syntax as the site). */
export async function ctgov(term) {
  const { status, json, text } = await getJson(
    'https://clinicaltrials.gov/api/v2/studies',
    { 'query.term': term, countTotal: 'true', pageSize: '1', fields: 'NCTId' },
  );
  return {
    status,
    count: json?.totalCount ?? null,
    error: status === 200 ? null : text.slice(0, 300),
  };
}

export const api = { ncbi, ncbiFellBackToAllFields, europePmc, ctgov };
