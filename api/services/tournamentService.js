const { createTournament, applyCommand } = require('tourney-engine');
const dbconn = require('../database/connector');
const queries = require('../queries/tournament');
const { HttpError } = require('./httpError');

/** One pasted entrant list plus its links fits comfortably; anything larger is a mistake. */
const MAX_COMMANDS = 2000;
const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

const isClientId = (value) => typeof value === 'string' && CLIENT_ID_PATTERN.test(value);

/** @typedef {{ userId: number, isAdmin: boolean }} User */

function requireAccess(row, user) {
  // Someone else's tournament looks the same as a missing one.
  if (!row || (!user.isAdmin && row.owner_id !== user.userId)) {
    throw new HttpError(404, 'Tournament not found.');
  }
  return row;
}

function toSummary(row) {
  return {
    id: row.id,
    name: row.name,
    date: row.date,
    status: row.status,
    owner: row.owner,
    updatedAt: row.updated_at,
  };
}

/** @param {User} user */
async function listTournaments(user) {
  const rows = user.isAdmin
    ? await dbconn.executeMysqlQuery(queries.GET_ALL_TOURNAMENTS)
    : await dbconn.executeMysqlQuery(queries.GET_TOURNAMENTS_BY_OWNER, [user.userId]);
  return rows.map(toSummary);
}

/** @param {User} user */
async function getTournament(id, user) {
  const [row] = await dbconn.executeMysqlQuery(queries.GET_TOURNAMENT, [id]);
  requireAccess(row, user);
  return { ...toSummary(row), revision: row.revision, state: JSON.parse(row.state) };
}

/** @param {User} user */
async function createNewTournament(details, user) {
  const result = applyCommand(createTournament(), { type: 'setDetails', details });
  if (!result.ok) throw new HttpError(422, result.error.message, { code: result.error.code });
  const { name, date } = result.state.details;
  const { insertId } = await dbconn.executeMysqlQuery(queries.CREATE_TOURNAMENT, [
    user.userId, name, date, JSON.stringify(result.state),
  ]);
  return getTournament(insertId, user);
}

/** @param {User} user */
async function deleteTournament(id, user) {
  await dbconn.withTransaction(async (connection) => {
    const [row] = await dbconn.executeMysqlQuery(queries.LOCK_TOURNAMENT, [id], connection);
    requireAccess(row, user);
    await dbconn.executeMysqlQuery(queries.DELETE_TOURNAMENT, [id], connection);
  });
}

function parseBatch(body) {
  const { baseRevision, deviceId, commands } = body || {};
  if (!Number.isInteger(baseRevision) || baseRevision < 0) throw new HttpError(400, 'baseRevision is required.');
  if (!isClientId(deviceId)) throw new HttpError(400, 'deviceId is required.');
  if (!Array.isArray(commands) || !commands.length || commands.length > MAX_COMMANDS) {
    throw new HttpError(400, `Send between 1 and ${MAX_COMMANDS} commands.`);
  }
  const ids = commands.map((c) => c?.id);
  if (!ids.every(isClientId) || new Set(ids).size !== ids.length) {
    throw new HttpError(400, 'Every command needs its own id.');
  }
  return { baseRevision, deviceId, commands };
}

/**
 * Applies a batch of commands, all or nothing.
 *
 * Commands that were already applied are skipped, so a device can safely send a batch again. If
 * anything else changed since `baseRevision`, the batch is refused with the changes it missed.
 *
 * @param {User} user
 * @returns {Promise<{ revision: number }>}
 */
async function applyCommands(id, body, user) {
  const { baseRevision, deviceId, commands } = parseBatch(body);

  return dbconn.withTransaction(async (connection) => {
    const [row] = await dbconn.executeMysqlQuery(queries.LOCK_TOURNAMENT, [id], connection);
    requireAccess(row, user);

    const sentIds = new Set(commands.map((c) => c.id));
    const since = await dbconn.executeMysqlQuery(queries.GET_COMMANDS_AFTER, [id, baseRevision], connection);
    const missed = since.filter((c) => !sentIds.has(c.client_command_id));
    if (missed.length || baseRevision > row.revision) {
      throw new HttpError(409, 'This tournament was changed somewhere else.', {
        code: 'STALE_REVISION',
        revision: row.revision,
        missed: missed.map((c) => ({
          revision: c.revision,
          id: c.client_command_id,
          deviceId: c.device_id,
          command: JSON.parse(c.command),
        })),
      });
    }

    const applied = await dbconn.executeMysqlQuery(
      queries.GET_COMMANDS_BY_CLIENT_IDS, [id, [...sentIds]], connection
    );
    const appliedIds = new Set(applied.map((c) => c.client_command_id));
    const pending = commands.filter((c) => !appliedIds.has(c.id));
    if (!pending.length) return { revision: row.revision };

    let state = JSON.parse(row.state);
    for (const { id: commandId, command } of pending) {
      const result = applyCommand(state, command);
      if (!result.ok) {
        const { code, message, details } = result.error;
        throw new HttpError(422, message, { code, details, commandId });
      }
      state = result.state;
    }

    const revision = row.revision + pending.length;
    const status = state.phases.some((p) => p.bracket) ? 'running' : 'draft';
    await dbconn.executeMysqlQuery(
      queries.CREATE_COMMANDS,
      [pending.map((c, i) => [id, row.revision + i + 1, c.id, deviceId, user.userId, JSON.stringify(c.command)])],
      connection
    );
    await dbconn.executeMysqlQuery(
      queries.UPDATE_TOURNAMENT,
      [state.details.name, state.details.date, status, JSON.stringify(state), revision, id],
      connection
    );
    return { revision };
  });
}

module.exports = { listTournaments, getTournament, createNewTournament, deleteTournament, applyCommands };
