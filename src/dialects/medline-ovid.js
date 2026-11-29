/**
 * Ovid MEDLINE dialect configuration.
 *
 * Users paste the strategy into Ovid themselves; the validator checks the
 * string they will paste. Grammar and rules: src/core/ovid-tokenizer.js and
 * src/core/ovid-rules.js. Subject headings are MeSH: `exp Stents/`.
 */

import { ovidBase, OVID_COMMON_FIELDS } from './ovid-common.js';

/** @type {import('../types/index.d.ts').DialectConfig} */
export const medlineOvid = {
  ...ovidBase,
  id: 'medline-ovid',
  name: 'Ovid MEDLINE',
  platform: 'ovid',
  allowedOvidFields: [
    ...OVID_COMMON_FIELDS,
    'nm', // UNVERIFIED: substance name (MEDLINE only)
  ],
  /** Codes that exist on the other Ovid database: flagged as wrong-database, not unknown. */
  ovidFieldsElsewhere: {
    kw: 'Embase on Ovid (author keywords; MEDLINE uses .kf.)', // UNVERIFIED that MEDLINE rejects .kw. [MBS: "search author supplied keywords with kf"]
    dq: 'Embase on Ovid (candidate term)', // UNVERIFIED
    tn: 'Embase on Ovid (drug trade name)', // [RU]
    dv: 'Embase on Ovid (device trade name)', // [RU]
  },
};

export default medlineOvid;
