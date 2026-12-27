const { getPhase, getStandings } = require('tourney-engine');
const dbconn = require('../database/connector');
const eventPlayerQueries = require('../queries/eventPlayer');
const importQueries = require('../queries/tourneyImport');
const playerQueries = require('../queries/player');
const songQueries = require('../queries/song');
const { writeImportedMatch } = require('./matchWriter');

const SOURCE = 'tournament-runner';
const MAX_PLAYER_NAME = 50;
const MAX_ROUND_NAME = 100;

/** Matches that were really played, in order. Walkovers and disqualifications never affect ratings. */
function playedMatches(state) {
  return state.phases.flatMap(({ id }) => {
    const phase = getPhase(state, id);
    return phase.matches
      .filter((match) => match.outcome?.kind === 'played')
      .map((match) => ({ ...match, phaseName: phase.name }));
  });
}

/** Songs that were finished; a match can end before its last song. */
function finishedSongs(match) {
  return match.songs.filter((song) => match.players.every((id) => song.scores[id] !== undefined));
}

async function existingIds(query, ids, connection) {
  if (!ids.length) return new Set();
  const rows = await dbconn.executeMysqlQuery(query, [ids], connection);
  return new Set(rows.map((row) => row.id));
}

/**
 * Everything that stops a tournament from being published, as sentences for the organizer.
 * @returns {Promise<string[]>}
 */
async function findProblems(state, connection) {
  const standings = getStandings(state);
  if (!standings) return ['Every phase has to be finished first.'];

  const problems = [];
  // Ratings go through events by date, so one without a date would always count as the newest.
  if (!state.details.date) problems.push('Set the tournament date in Setup.');
  const players = standings.map((s) => state.entrants[s.entrantId]);
  const linkedIds = await existingIds(playerQueries.GET_PLAYER_IDS, players.map((e) => e.playerId).filter(Boolean), connection);
  for (const entrant of players) {
    if (entrant.playerId) {
      if (!linkedIds.has(entrant.playerId)) problems.push(`${entrant.name} is linked to a player who no longer exists. Link them again.`);
    } else if (!entrant.isNewPlayer) {
      problems.push(`${entrant.name} is not linked to a player.`);
    } else if (entrant.name.length > MAX_PLAYER_NAME) {
      problems.push(`${entrant.name} is too long for a new player. The limit is ${MAX_PLAYER_NAME} characters.`);
    }
  }

  const newNames = players.filter((e) => !e.playerId && e.isNewPlayer).map((e) => e.name);
  if (newNames.length) {
    const taken = await dbconn.executeMysqlQuery(playerQueries.GET_PLAYER_NAMES_IN, [newNames], connection);
    for (const { username } of taken) {
      problems.push(`The site already has a player named ${username}. Link them, or change the entrant's name if this is someone else.`);
    }
  }

  const newAccounts = players.filter((e) => !e.playerId && e.smxAccountId);
  if (newAccounts.length) {
    const owners = await dbconn.executeMysqlQuery(
      playerQueries.GET_PLAYERS_BY_SMX_ACCOUNTS, [newAccounts.map((e) => e.smxAccountId)], connection
    );
    for (const owner of owners) {
      const entrant = newAccounts.find((e) => e.smxAccountId === owner.smx_account_id);
      problems.push(`${entrant.name} is marked as new, but their SMX account belongs to ${owner.username}. Link them to that player.`);
    }
  }

  const songs = playedMatches(state).flatMap((match) => finishedSongs(match).map((song) => song.chart));
  const songIds = await existingIds(songQueries.GET_SONG_IDS, [...new Set(songs.map((c) => c.songId))], connection);
  const missing = new Set(songs.filter((c) => !songIds.has(c.songId)).map((c) => c.title));
  for (const title of missing) problems.push(`The song ${title} no longer exists on this site.`);
  return problems;
}

/** Creates players for entrants marked as new. @returns {Promise<Map<string, number>>} by entrant id */
async function createPlayers(entrants, createdBy, connection) {
  const created = new Map();
  for (const entrant of entrants.filter((e) => !e.playerId)) {
    const { insertId } = await dbconn.executeMysqlQuery(
      playerQueries.CREATE_PLAYER, [entrant.name, null, createdBy], connection
    );
    if (entrant.smxAccountId) {
      await dbconn.executeMysqlQuery(
        playerQueries.UPDATE_PLAYER_SMX_ACCOUNT, [entrant.smxAccountId, insertId], connection
      );
    }
    created.set(entrant.id, insertId);
  }
  return created;
}

/**
 * Writes a finished tournament to the permanent results. Call `findProblems` first, on the same
 * connection. The event's external id keeps the database from holding the same tournament twice.
 *
 * @returns {Promise<{ eventId: number, createdPlayers: Map<string, number> }>}
 */
async function publish(tournamentId, state, createdBy, connection) {
  const { details } = state;
  const standings = getStandings(state);
  const entrants = standings.map((s) => state.entrants[s.entrantId]);
  const createdPlayers = await createPlayers(entrants, createdBy, connection);
  const playerIdOf = (entrantId) => state.entrants[entrantId].playerId ?? createdPlayers.get(entrantId);

  const { insertId: eventId } = await dbconn.executeMysqlQuery(
    importQueries.CREATE_EVENT_WITH_EXTERNAL_SOURCE,
    [details.name, details.date, details.description || null, details.location || null, null, createdBy, SOURCE, String(tournamentId)],
    connection
  );

  // The bracket's own seeds, which leave out anyone disqualified before it started.
  const seeds = getPhase(state, state.phases[0].id).seeds;
  for (const { entrantId, place } of standings) {
    await dbconn.executeMysqlQuery(
      eventPlayerQueries.ADD_PLAYER_TO_EVENT,
      [eventId, playerIdOf(entrantId), seeds.indexOf(entrantId) + 1, place, createdBy],
      connection
    );
  }

  const matches = playedMatches(state);
  const chartIds = [...new Set(matches.flatMap((m) => m.songs.map((s) => s.chart.chartId)))];
  const charts = chartIds.length
    ? await dbconn.executeMysqlQuery(songQueries.GET_CHART_SONGS, [chartIds], connection)
    : [];
  const songOfChart = new Map(charts.map((c) => [c.id, c.song_id]));

  for (const match of matches) {
    const round = state.phases.length > 1 ? `${match.phaseName} — ${match.label}` : match.label;
    await writeImportedMatch({
      eventId,
      round: round.slice(-MAX_ROUND_NAME),
      winnerId: playerIdOf(match.outcome.winnerId),
      playerIds: match.players.map(playerIdOf),
      charts: finishedSongs(match).map(({ chart, scores }) => ({
        songId: chart.songId,
        // A chart removed from the catalog since is left blank, as deleting one does elsewhere.
        chartId: songOfChart.get(chart.chartId) === chart.songId ? chart.chartId : null,
        scores: match.players.map((id) => scores[id]),
      })),
      source: SOURCE,
      sourceKey: `${tournamentId}:${match.phaseId}:${match.key}`,
      createdBy,
    }, connection);
  }
  return { eventId, createdPlayers };
}

module.exports = { findProblems, publish };
