const { randomUUID } = require('node:crypto');
const { createTournament, applyCommand } = require('tourney-engine');
const dbconn = require('../database/connector');
const queries = require('../queries/tournament');
const eventQueries = require('../queries/event');
const { HttpError } = require('./httpError');
const { rebuildRatingsAfterMatchImport } = require('./ratingService');
const { findProblems, publish } = require('./tournamentPublisher');

/** One pasted entrant list plus its links fits comfortably; anything larger is a mistake. */
const MAX_COMMANDS = 2000;
const MAX_NOTE = 500;
/** Recorded as the device of changes the server makes when publishing. */
const SERVER_DEVICE = 'server-publish';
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

/** Reads a tournament and keeps others from changing it until the transaction ends. */
async function lockTournament(id, user, connection) {
  const [row] = await dbconn.executeMysqlQuery(queries.LOCK_TOURNAMENT, [id], connection);
  return requireAccess(row, user);
}

function requireStatus(row, status, message) {
  if (row.status !== status) throw new HttpError(409, message, { code: 'WRONG_STATUS', status: row.status });
}

function requireAdmin(user) {
  if (!user.isAdmin) throw new HttpError(403, 'Only admins can do this.');
}

function toSummary(row) {
  return {
    id: row.id,
    name: row.name,
    date: row.date,
    status: row.status,
    owner: row.owner,
    updatedAt: row.updated_at,
    submittedAt: row.submitted_at,
    reviewNote: row.review_note,
    eventId: row.event_id,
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
    const row = await lockTournament(id, user, connection);
    if (row.status === 'published') {
      throw new HttpError(409, 'A published tournament cannot be deleted. An admin has to reopen it first.');
    }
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

/** Adds applied commands to the log and saves the state they led to. @returns the new revision */
async function saveCommands(row, state, status, commands, deviceId, user, connection) {
  const revision = row.revision + commands.length;
  await dbconn.executeMysqlQuery(
    queries.CREATE_COMMANDS,
    [commands.map((c, i) => [row.id, row.revision + i + 1, c.id, deviceId, user.userId, JSON.stringify(c.command)])],
    connection
  );
  await dbconn.executeMysqlQuery(
    queries.UPDATE_TOURNAMENT,
    [state.details.name, state.details.date, status, JSON.stringify(state), revision, row.id],
    connection
  );
  return revision;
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
    const row = await lockTournament(id, user, connection);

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

    if (['submitted', 'published'].includes(row.status)) {
      throw new HttpError(409, 'The results were submitted, so nothing can be changed.', { code: 'LOCKED' });
    }

    let state = JSON.parse(row.state);
    for (const { id: commandId, command } of pending) {
      const result = applyCommand(state, command);
      if (!result.ok) {
        const { code, message, details } = result.error;
        throw new HttpError(422, message, { code, details, commandId });
      }
      state = result.state;
    }

    const status = state.phases.some((p) => p.bracket) ? 'running' : 'draft';
    const revision = await saveCommands(row, state, status, pending, deviceId, user, connection);
    return { revision };
  });
}

async function requireNoProblems(state, connection) {
  const problems = await findProblems(state, connection);
  if (problems.length) throw new HttpError(422, 'These results cannot be published yet.', { code: 'NOT_PUBLISHABLE', problems });
}

/** Refuses to act on a version other than the one the person looked at. */
function requireRevision(row, revision) {
  if (row.revision !== revision) {
    throw new HttpError(409, 'These results changed since you opened them. Check them again.', { code: 'STALE_REVISION' });
  }
}

/**
 * Sends the results to the admins and locks the tournament. `revision` is the version the organizer
 * looked at, so that nothing they have not seen is submitted.
 */
async function submitTournament(id, revision, user) {
  await dbconn.withTransaction(async (connection) => {
    const row = await lockTournament(id, user, connection);
    requireStatus(row, 'running', 'Only a running tournament can be submitted.');
    requireRevision(row, revision);
    await requireNoProblems(JSON.parse(row.state), connection);
    await dbconn.executeMysqlQuery(queries.SUBMIT_TOURNAMENT, [id], connection);
  });
}

async function withdrawTournament(id, user) {
  await dbconn.withTransaction(async (connection) => {
    const row = await lockTournament(id, user, connection);
    requireStatus(row, 'submitted', 'This tournament is not waiting for approval.');
    await dbconn.executeMysqlQuery(queries.UNLOCK_TOURNAMENT, [null, id], connection);
  });
}

/** Returns submitted results to the organizer with a reason. `revision` is the version reviewed. */
async function sendBackTournament(id, revision, note, user) {
  requireAdmin(user);
  const text = typeof note === 'string' ? note.trim() : '';
  if (!text || text.length > MAX_NOTE) throw new HttpError(400, `Write a note of at most ${MAX_NOTE} characters.`);
  await dbconn.withTransaction(async (connection) => {
    const row = await lockTournament(id, user, connection);
    requireStatus(row, 'submitted', 'This tournament is not waiting for approval.');
    requireRevision(row, revision);
    await dbconn.executeMysqlQuery(queries.UNLOCK_TOURNAMENT, [text, id], connection);
  });
}

/**
 * Publishes submitted results as an event, in one transaction, then rebuilds ratings. `revision` is
 * the version the admin reviewed. Approving again returns the same event and rebuilds ratings again,
 * in case the first attempt was cut off before that.
 * @returns {Promise<{ eventId: number|null, ratingsRebuilt: boolean }>}
 */
async function approveTournament(id, revision, user) {
  requireAdmin(user);
  const eventId = await dbconn.withTransaction(async (connection) => {
    const row = await lockTournament(id, user, connection);
    if (row.status === 'published') return row.event_id;
    requireStatus(row, 'submitted', 'This tournament is not waiting for approval.');
    requireRevision(row, revision);

    let state = JSON.parse(row.state);
    await requireNoProblems(state, connection);
    const { eventId: newEventId, createdPlayers } = await publish(id, state, row.owner_id, connection);

    // Link the new players, so that reopening and publishing again does not create them twice.
    const links = [...createdPlayers].map(([entrantId, playerId]) => ({
      id: randomUUID(),
      command: { type: 'updateEntrant', entrantId, playerId },
    }));
    for (const { command } of links) {
      const linked = applyCommand(state, command);
      if (!linked.ok) throw new Error(linked.error.message);
      state = linked.state;
    }
    if (links.length) await saveCommands(row, state, 'submitted', links, SERVER_DEVICE, user, connection);
    await dbconn.executeMysqlQuery(queries.PUBLISH_TOURNAMENT, [newEventId, id], connection);
    return newEventId;
  });
  const ratings = await rebuildRatingsAfterMatchImport('tournamentApproval');
  return { eventId, ratingsRebuilt: !!ratings };
}

/** Removes the published event and lets the organizer edit the tournament again. */
async function reopenTournament(id, user) {
  requireAdmin(user);
  await dbconn.withTransaction(async (connection) => {
    const row = await lockTournament(id, user, connection);
    requireStatus(row, 'published', 'This tournament is not published.');
    // Its matches and scores go with it.
    if (row.event_id) await dbconn.executeMysqlQuery(eventQueries.DELETE_EVENT, [row.event_id], connection);
    await dbconn.executeMysqlQuery(queries.UNLOCK_TOURNAMENT, [null, id], connection);
  });
  const ratings = await rebuildRatingsAfterMatchImport('tournamentReopen');
  return { ratingsRebuilt: !!ratings };
}

async function countSubmitted(user) {
  requireAdmin(user);
  const [{ count }] = await dbconn.executeMysqlQuery(queries.COUNT_SUBMITTED);
  return count;
}

module.exports = {
  listTournaments,
  getTournament,
  createNewTournament,
  deleteTournament,
  applyCommands,
  submitTournament,
  withdrawTournament,
  sendBackTournament,
  approveTournament,
  reopenTournament,
  countSubmitted,
};
