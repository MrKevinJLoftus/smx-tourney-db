const dbconn = require('../database/connector');
const playerQueries = require('../queries/player');
const { cleanGamertag, normalizeGamertag } = require('./playerResolver');
const { parseEventSlugFromUrl } = require('./startGgEvent');
const { isConfigured } = require('./startGgClient');
const { fetchEventForImport, fetchAllEntrants, startAtToSqlDate } = require('./startGgImportQueries');
const { HttpError } = require('./httpError');

const MAX_NAMES = 512;

/**
 * Finds the players whose name is the same as each given name, ignoring case and clan tags.
 * More than one candidate means a person has to choose.
 * @param {string[]} names
 * @returns {Promise<Array<{ name: string, players: Array<{ id: number, username: string, smxAccountId: number|null }> }>>}
 */
async function matchNames(names) {
  if (!Array.isArray(names) || names.length > MAX_NAMES || !names.every((n) => typeof n === 'string')) {
    throw new HttpError(400, `names must be a list of at most ${MAX_NAMES} names.`);
  }
  const key = (name) => normalizeGamertag(cleanGamertag(name));
  const byKey = new Map();
  for (const row of await dbconn.executeMysqlQuery(playerQueries.GET_PLAYER_NAMES)) {
    const player = { id: row.id, username: row.username, smxAccountId: row.smx_account_id };
    byKey.set(key(row.username), [...(byKey.get(key(row.username)) || []), player]);
  }
  return names.map((name) => ({ name, players: byKey.get(key(name)) || [] }));
}

/** @param {string} url start.gg event URL */
async function fetchStartGgEntrants(url) {
  if (!isConfigured()) throw new HttpError(503, 'start.gg is not set up on the server.');
  let slug;
  try {
    slug = parseEventSlugFromUrl(String(url || '').trim());
  } catch (error) {
    throw new HttpError(400, error.message || 'That is not a start.gg event link.');
  }
  const { event } = (await fetchEventForImport(slug)) || {};
  if (!event) throw new HttpError(404, 'No event found on start.gg for this link.');

  const entrants = await fetchAllEntrants(event.id);
  return {
    eventName: event.name,
    tournamentName: event.tournament?.name ?? null,
    date: startAtToSqlDate(event.startAt ?? event.tournament?.startAt),
    entrants: entrants
      .map((e) => ({
        id: Number(e.id),
        name: (e.participants || []).map((p) => cleanGamertag(p.gamerTag)).filter(Boolean).join(' / '),
      }))
      .filter((e) => Number.isSafeInteger(e.id) && e.name),
  };
}

/**
 * Saves a player's SMX account. Organizers can fill in a missing link; only admins can change one.
 * @param {{ isAdmin: boolean }} user
 */
async function linkSmxAccount(playerId, smxAccountId, user) {
  if (!Number.isSafeInteger(smxAccountId) || smxAccountId < 1) {
    throw new HttpError(400, 'smxAccountId must be a positive whole number.');
  }
  const [player] = await dbconn.executeMysqlQuery(playerQueries.GET_PLAYER_BASIC_BY_ID, [playerId]);
  if (!player) throw new HttpError(404, 'Player not found.');
  if (player.smx_account_id === smxAccountId) return;
  if (player.smx_account_id && !user.isAdmin) {
    throw new HttpError(409, `${player.username} is already linked to another SMX account. Ask an admin to change it.`);
  }
  try {
    await dbconn.executeMysqlQuery(playerQueries.UPDATE_PLAYER_SMX_ACCOUNT, [smxAccountId, playerId]);
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    throw new HttpError(409, 'That SMX account is already linked to another player.');
  }
}

module.exports = { matchNames, fetchStartGgEntrants, linkSmxAccount };
