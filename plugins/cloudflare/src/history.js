// The last clears, for the panel.

import { readJson } from './accounts.js';

/** @typedef {{ zone: string, what: string, at: string, via: string }} Clear */

export async function remember(/** @type {Zone} */ zone, /** @type {string} */ what, /** @type {string} */ via) {
  /** @type {Clear[]} */
  const list = await readJson('history', []);
  list.unshift({ zone: zone.name, what, at: new Date().toISOString(), via });
  await FilePilotAPI.saveSetting('history', JSON.stringify(list.slice(0, 60)));
}

export const ago = (/** @type {string} */ iso) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!(mins >= 1)) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return new Date(iso).toLocaleDateString();
};
