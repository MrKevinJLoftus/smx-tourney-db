const dbconn = require('../database/connector');
const matchQueries = require('../queries/match');
const importQueries = require('../queries/tourneyImport');
const { determineSongWinner, calculateWLDFromSongs } = require('./matchScoring');

/**
 * Saves a finished match with its songs, scores and win/loss stats. `source` and `sourceKey`
 * identify where it came from, and the database refuses the same pair twice.
 *
 * @param {object} match
 * @param {number} match.eventId
 * @param {string} match.round
 * @param {number|null} match.winnerId
 * @param {number[]} match.playerIds
 * @param {Array<{ songId: number, chartId: number|null, scores: Array<number|null|undefined> }>} match.charts
 *   in playing order; `scores` lines up with `playerIds`
 * @param {string} match.source
 * @param {string} match.sourceKey
 * @param {number|null} match.createdBy
 * @param {import('mysql').Connection} connection
 */
async function writeImportedMatch(match, connection) {
  const { eventId, round, winnerId, playerIds, charts, source, sourceKey, createdBy } = match;
  const run = (query, params) => dbconn.executeMysqlQuery(query, params, connection);

  const { insertId: matchId } = await run(matchQueries.CREATE_MATCH, [eventId, winnerId || null, round, createdBy]);

  const songs = charts.map((chart) => ({
    player_scores: playerIds.map((playerId, i) => ({ player_id: playerId, score: chart.scores[i] })),
  }));
  const songParams = charts.flatMap((chart, index) => {
    const winners = determineSongWinner(songs[index].player_scores);
    return songs[index].player_scores.flatMap((ps) => [
      matchId, ps.player_id, chart.songId, index + 1, chart.chartId, ps.score ?? null, winners.has(ps.player_id) ? 1 : 0, createdBy,
    ]);
  });
  if (songParams.length) {
    await run(matchQueries.CREATE_MATCH_PLAYER_SONGS_BATCH(charts.length * playerIds.length), songParams);
  }

  const uniqueIds = [...new Set(playerIds)];
  const stats = calculateWLDFromSongs(songs, new Set(uniqueIds));
  const statParams = uniqueIds.flatMap((playerId) => {
    const { wins, losses, draws } = stats.get(playerId);
    return [matchId, playerId, wins, losses, draws, createdBy];
  });
  await run(matchQueries.CREATE_MATCH_PLAYER_STATS_BATCH(uniqueIds.length), statParams);

  await run(importQueries.CREATE_MATCH_EXTERNAL_SOURCE, [matchId, source, sourceKey]);
}

module.exports = { writeImportedMatch };
