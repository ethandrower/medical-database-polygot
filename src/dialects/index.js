/**
 * Dialect registry — exports all database dialect configurations.
 *
 * To add a new database, create a new dialect file and add it here.
 *
 * @module dialects
 */

export { pubmed } from './pubmed.js';
export { pmc } from './pmc.js';
export { cochrane } from './cochrane.js';
export { clinicaltrials } from './clinicaltrials.js';
export { googleScholar } from './google-scholar.js';
export { europePmc } from './europe-pmc.js';
export { embase } from './embase.js';

import { pubmed } from './pubmed.js';
import { pmc } from './pmc.js';
import { cochrane } from './cochrane.js';
import { clinicaltrials } from './clinicaltrials.js';
import { googleScholar } from './google-scholar.js';
import { europePmc } from './europe-pmc.js';
import { embase } from './embase.js';

/**
 * Lookup map: dialect ID -> DialectConfig.
 * Used by the main validate() function to resolve database names.
 *
 * @type {Record<string, import('../types/index.d.ts').DialectConfig>}
 */
export const dialects = {
  'pubmed': pubmed,
  'pmc': pmc,
  'cochrane': cochrane,
  'clinicaltrials': clinicaltrials,
  'google-scholar': googleScholar,
  'europe-pmc': europePmc,
  'embase': embase,
};

/**
 * Get a dialect config by ID.
 *
 * @param {string} id - Database identifier (e.g. 'pubmed', 'cochrane').
 * @returns {import('../types/index.d.ts').DialectConfig | undefined}
 */
export function getDialect(id) {
  return dialects[id];
}

/**
 * Get all available dialect IDs.
 *
 * @returns {string[]}
 */
export function getAvailableDialects() {
  return Object.keys(dialects);
}
