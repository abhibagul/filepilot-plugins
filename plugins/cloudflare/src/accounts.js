// Cloudflare accounts: the API tokens FilePilot keeps, one per account.

import { MAIN, forgetZones } from './api.js';

/** @typedef {{ id: string, label: string }} Account */
/** @typedef {{ id: string, name: string, status: string, plan: string, paused: boolean, cfAccount: string, accountId: string }} Zone */

export async function setting(/** @type {string} */ key) {
  return ((await FilePilotAPI.getSetting(key)) || '').trim();
}

export async function readJson(/** @type {string} */ key, /** @type {any} */ fallback) {
  try {
    const v = await FilePilotAPI.getSetting(key);
    return v ? JSON.parse(v) : fallback;
  } catch (_) {
    return fallback;
  }
}

export async function tokenOf(/** @type {string} */ accountId) {
  return accountId === MAIN ? await setting('token') : ((await FilePilotAPI.getSecret(`token.${accountId}`)) || '').trim();
}

/** The accounts with a token: the main one (the setting) first. */
export async function accounts() {
  /** @type {Account[]} */
  const saved = (await readJson('accounts', [])).filter((/** @type {any} */ a) => a && typeof a.id === 'string');
  /** @type {Account[]} */
  const list = [];
  if (await setting('token')) list.push(saved.find((a) => a.id === MAIN) || { id: MAIN, label: 'Main' });
  for (const a of saved) if (a.id !== MAIN && (await tokenOf(a.id))) list.push(a);
  return list;
}

export async function addAccount(/** @type {string} */ label, /** @type {string} */ token) {
  const list = await accounts();
  const id = list.some((a) => a.id === MAIN) ? `a${Date.now().toString(36)}` : MAIN;
  const name = label.trim() || (id === MAIN ? 'Main' : `Account ${list.length + 1}`);
  if (id === MAIN) await FilePilotAPI.saveSetting('token', token);
  else await FilePilotAPI.saveSecret(`token.${id}`, token);
  /** @type {Account[]} */
  const saved = await readJson('accounts', []);
  await FilePilotAPI.saveSetting('accounts', JSON.stringify([...saved.filter((a) => a.id !== id), { id, label: name }]));
  forgetZones();
  return { id, label: name };
}

export async function removeAccount(/** @type {string} */ id) {
  if (id === MAIN) await FilePilotAPI.saveSetting('token', '');
  else await FilePilotAPI.saveSecret(`token.${id}`, '');
  /** @type {Account[]} */
  const saved = await readJson('accounts', []);
  await FilePilotAPI.saveSetting('accounts', JSON.stringify(saved.filter((a) => a.id !== id)));
  forgetZones();
}
