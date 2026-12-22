/** 1v1 match scoring: most songs won, stopping once decided, then tiebreaker songs. */

/**
 * @returns {string|null|undefined} the winner's id, null for a tie, undefined until both scores are in
 */
function songWinner(song, players) {
  const [a, b] = players.map((id) => song.scores[id]);
  if (a === undefined || b === undefined) return undefined;
  if (a === b) return null;
  return a > b ? players[0] : players[1];
}

/**
 * @param {Array<object>} songs
 * @param {string[]} players the two entrant ids
 * @param {number} bestOf
 */
function tallyMatch(songs, players, bestOf) {
  const regular = songs.filter((s) => !s.tiebreaker).map((s) => songWinner(s, players));
  const tiebreakers = songs.filter((s) => s.tiebreaker).map((s) => songWinner(s, players));
  const wins = players.map((id) => regular.filter((w) => w === id).length);
  const ties = regular.filter((w) => w === null).length;
  const remaining = bestOf - wins[0] - wins[1] - ties;
  const lead = wins[0] - wins[1];

  let winnerId = null;
  let needsTiebreaker = false;
  if (Math.abs(lead) > remaining) {
    winnerId = lead > 0 ? players[0] : players[1];
  } else if (remaining === 0) {
    winnerId = tiebreakers.find((w) => w) || null;
    needsTiebreaker = !winnerId && tiebreakers.every((w) => w === null);
  }
  return {
    wins: { [players[0]]: wins[0], [players[1]]: wins[1] },
    ties,
    remaining,
    winnerId,
    needsTiebreaker,
  };
}

module.exports = { songWinner, tallyMatch };
