const { describeDraft } = require('./draft');
const { tallyMatch } = require('./match');
const { roundLabel } = require('./rounds');

/** Stands in for a player in a slot that is known to stay empty. */
const BYE = 'BYE';

function getOwn(object, key) {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

/** Result of a match whose two slots are known, or null while it still has to be played. */
function decide(players, record) {
  const outcome = (winner, kind) => ({
    winnerId: players[winner],
    loserId: players[1 - winner],
    kind,
  });
  if (players[1] === BYE) return outcome(0, 'bye');
  if (players[0] === BYE) return outcome(1, 'bye');

  const result = record?.result;
  return result ? outcome(players.indexOf(result.winnerId), result.kind) : null;
}

function statusOf(outcome, players, record, tally) {
  if (outcome) return 'complete';
  if (players.includes(null)) return 'pending';
  if (tally?.winnerId) return 'awaitingConfirmation';
  return record?.songs.length || record?.draft ? 'inProgress' : 'ready';
}

/**
 * Works out every match of a started phase from the seeds and recorded results.
 * Nothing about advancement is stored, so it can't disagree with the results.
 * @returns {Map<string, object>} by match key, in playing order
 */
function resolveMatches(phase) {
  const resolved = new Map();
  if (!phase.bracket) return resolved;

  const occupant = (source) => {
    if (source.type === 'seed') return phase.seeds[source.seed - 1] ?? BYE;
    const outcome = resolved.get(source.matchKey).outcome;
    if (!outcome) return null;
    return source.type === 'winner' ? outcome.winnerId : outcome.loserId;
  };

  const lastRounds = {};
  for (const m of phase.bracket.matches) lastRounds[m.bracket] = Math.max(lastRounds[m.bracket] || 0, m.round);

  for (const match of phase.bracket.matches) {
    const base = {
      key: match.key,
      phaseId: phase.id,
      bracket: match.bracket,
      round: match.round,
      label: roundLabel(phase.format, match.bracket, match.round, lastRounds[match.bracket]),
      rules: match.rules,
      sources: match.sources,
    };
    const record = getOwn(phase.records, match.key);

    if (match.onlyIfSecondSlotWins) {
      const decider = resolved.get(match.onlyIfSecondSlotWins);
      if (decider.outcome && decider.outcome.winnerId !== decider.players[1]) {
        resolved.set(match.key, {
          ...base, players: [null, null], draft: null, songs: [], tally: null, outcome: null, status: 'notNeeded',
        });
        continue;
      }
    }

    const players = match.sources.map(occupant);
    const known = !players.includes(null);
    const playable = known && !players.includes(BYE);
    const tally = playable ? tallyMatch(record?.songs || [], players, match.rules.bestOf) : null;
    const outcome = known ? decide(players, record) : null;
    resolved.set(match.key, {
      ...base,
      players,
      draft: playable && record?.draft ? describeDraft(record.draft, players, match.rules) : null,
      songs: record?.songs || [],
      tally,
      outcome,
      status: statusOf(outcome, players, record, tally),
    });
  }
  return resolved;
}

function isComplete(resolved) {
  return resolved.size > 0 && [...resolved.values()].every((m) => m.outcome || m.status === 'notNeeded');
}

/**
 * Final places, best first, or null until the phase is complete. Players knocked out in the same
 * round share a place.
 * @returns {Array<{ entrantId: string, place: number }>|null}
 */
function placements(phase, resolved) {
  if (!isComplete(resolved)) return null;

  const played = [...resolved.values()].filter((m) => m.status !== 'notNeeded');
  const continues = new Set(
    played.flatMap((m) => m.sources.filter((s) => s.type === 'loser').map((s) => s.matchKey))
  );
  const final = played.at(-1);
  // Later groups finish higher. Matches are in playing order, except that a losers round and the
  // winners round feeding it are interleaved, which doesn't matter: only one of them eliminates.
  const groups = new Map();
  for (const match of played) {
    if (continues.has(match.key) || match.outcome.loserId === BYE) continue;
    const group = `${match.bracket}:${match.round}`;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(match.outcome.loserId);
  }

  const best = [];
  const third = played.find((m) => m.bracket === 'third');
  if (final.outcome.kind === 'doubleDisqualification') {
    // Nobody won the final, so first place stays empty.
    best.push({ place: 2, ids: [final.outcome.winnerId, final.outcome.loserId] });
  } else {
    best.push({ place: 1, ids: [final.outcome.winnerId] });
    if (final.outcome.loserId !== BYE) best.push({ place: 2, ids: [final.outcome.loserId] });
  }
  if (third && third.outcome.winnerId !== BYE) {
    best.push({ place: 3, ids: [third.outcome.winnerId] });
    if (third.outcome.loserId !== BYE) best.push({ place: 4, ids: [third.outcome.loserId] });
  }

  const result = best.flatMap(({ place, ids }) => ids.map((entrantId) => ({ entrantId, place })));
  groups.delete(`${final.bracket}:${final.round}`);
  groups.delete('third:1');
  for (const ids of [...groups.values()].reverse()) {
    const place = result.length + 1;
    const bySeed = [...ids].sort((a, b) => phase.seeds.indexOf(a) - phase.seeds.indexOf(b));
    result.push(...bySeed.map((entrantId) => ({ entrantId, place })));
  }
  return result;
}

module.exports = { BYE, getOwn, resolveMatches, isComplete, placements };
