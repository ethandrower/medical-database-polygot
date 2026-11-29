/**
 * Embase on Ovid dialect configuration.
 *
 * Same Ovid grammar as Ovid MEDLINE; subject headings are Emtree terms with
 * the same syntax (`exp stent/`, `*stent/`). Users run the search themselves
 * and upload a RIS export.
 */

import { ovidBase, OVID_COMMON_FIELDS } from './ovid-common.js';

/** @type {import('../types/index.d.ts').DialectConfig} */
export const embaseOvid = {
  ...ovidBase,
  id: 'embase-ovid',
  name: 'Embase (Ovid)',
  platform: 'ovid',
  allowedOvidFields: [
    ...OVID_COMMON_FIELDS,
    'kw', // author keywords [MBS: "search author supplied keywords with kw"]; UNVERIFIED that it still works after .kf. replaced it on 15-09-2021 [RU]
    'dq', // UNVERIFIED: candidate term
    'tn', // drug trade name [RU]
    'dv', // device trade name [RU]
  ],
  ovidFieldsElsewhere: {
    nm: 'Ovid MEDLINE (substance name)', // UNVERIFIED
  },
};

export default embaseOvid;
