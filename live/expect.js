/**
 * Shared expectation checker for live cases, used by the live runner and by
 * the offline vitest suite so both judge the validator the same way.
 */

export function checkExpectation(result, expect) {
  const vs = result.violations;
  const summary = vs.length
    ? vs.map((v) => `${v.severity}:${v.rule}`).join(', ')
    : 'no violations';

  if (expect.clean) {
    return { ok: vs.length === 0, detail: `expected clean, got ${summary}` };
  }
  if (expect.rule) {
    const hit = vs.find((v) => v.rule === expect.rule && (!expect.severity || v.severity === expect.severity));
    return { ok: Boolean(hit), detail: `expected ${expect.severity ?? 'any'}:${expect.rule}, got ${summary}` };
  }
  if (expect.notRule) {
    return { ok: !vs.some((v) => v.rule === expect.notRule), detail: `expected no ${expect.notRule}, got ${summary}` };
  }
  return { ok: false, detail: 'case has no expectation' };
}
