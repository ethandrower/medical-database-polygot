/**
 * Offline half of the live conformance cases: every case's validator
 * expectation must hold without touching the network. The probes that back
 * each case with real database behaviour run via `npm run test:live`.
 */

import { describe, it, expect } from 'vitest';
import { validate } from '../index.js';
import { cases } from '../../live/cases/index.js';
import { checkExpectation } from '../../live/expect.js';

describe('Live conformance cases (validator side, offline)', () => {
  it('case ids are unique', () => {
    const ids = cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every case cites a source', () => {
    for (const c of cases) expect(c.source, c.id).toBeTruthy();
  });

  for (const c of cases) {
    it(`${c.id}: [${c.db}] ${c.query}`, () => {
      const verdict = checkExpectation(validate(c.query, [c.db]), c.expect);
      expect(verdict.ok, verdict.detail).toBe(true);
    });
  }
});
