#!/usr/bin/env node
/**
 * Live conformance run: checks every case's real-world probe against the
 * public APIs, then checks the validator's verdict for the same query.
 *
 *   npm run test:live              all cases
 *   npm run test:live -- epmc      only cases whose id contains "epmc"
 *
 * Exit code 1 if any probe or expectation fails.
 */

import { validate } from '../src/index.js';
import { api } from './clients.js';
import { cases } from './cases/index.js';
import { checkExpectation } from './expect.js';

const filter = process.argv[2];
const selected = filter ? cases.filter((c) => c.id.includes(filter)) : cases;

let failures = 0;
let probed = 0;
let docOnly = 0;

for (const c of selected) {
  const verdict = checkExpectation(validate(c.query, [c.db]), c.expect);
  let probeLine = 'doc-only';
  if (c.probe) {
    probed++;
    let result;
    try {
      result = await c.probe(api);
    } catch (e) {
      result = { ok: false, evidence: `probe threw: ${e.message}` };
    }
    probeLine = `${result.ok ? 'PASS' : 'FAIL'} ${result.evidence}`;
    if (!result.ok) failures++;
  } else {
    docOnly++;
  }
  if (!verdict.ok) failures++;
  const status = verdict.ok && !probeLine.startsWith('FAIL') ? 'ok  ' : 'FAIL';
  console.log(`${status} ${c.id}\n     db:        ${probeLine}\n     validator: ${verdict.ok ? 'PASS' : 'FAIL'} ${verdict.detail}`);
}

console.log(`\n${selected.length} cases (${probed} probed live, ${docOnly} documentation-only), ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
