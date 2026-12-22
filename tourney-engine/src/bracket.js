/**
 * Builds the fixed structure of an elimination bracket: which matches exist and where each
 * player slot comes from. Who is in a slot is never stored; see resolve.js.
 *
 * Slot sources: { type: 'seed', seed }, { type: 'winner', matchKey } or { type: 'loser', matchKey }.
 */

/** Seed numbers in bracket order, so that the top seeds meet as late as possible. */
function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const next = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, next - seed]);
  }
  return order;
}

function bracketSize(entrantCount) {
  let size = 2;
  while (size < entrantCount) size *= 2;
  return size;
}

/**
 * Orders in which players drop into successive losers rounds. In simulated brackets of 16, 32
 * and 64 this cycle gave close to the fewest rematches of all combinations tried.
 */
const DROP_ORDERS = [
  (i, n) => n - 1 - i,
  (i, n) => (i < n / 2 ? n / 2 - 1 - i : n + n / 2 - 1 - i),
  (i, n) => (i + n / 2) % n,
  (i) => i,
];

function dropIndex(dropRound, i, count) {
  return count < 2 ? i : DROP_ORDERS[dropRound % DROP_ORDERS.length](i, count);
}

const winnerOf = (matchKey) => ({ type: 'winner', matchKey });
const loserOf = (matchKey) => ({ type: 'loser', matchKey });

function winnersMatches(size) {
  const matches = [];
  const seeds = seedOrder(size);
  const rounds = Math.log2(size);
  for (let round = 1; round <= rounds; round++) {
    for (let i = 0; i < size / 2 ** round; i++) {
      const sources = [2 * i, 2 * i + 1].map((slot) =>
        round === 1 ? { type: 'seed', seed: seeds[slot] } : winnerOf(`W${round - 1}-${slot + 1}`)
      );
      matches.push({ key: `W${round}-${i + 1}`, bracket: 'winners', round, sources });
    }
  }
  return matches;
}

/**
 * Losers rounds alternate: odd rounds pair the survivors, even rounds match each survivor with a
 * player dropping from the next winners round.
 */
function losersMatches(size) {
  const matches = [];
  const winnersRounds = Math.log2(size);
  for (let round = 1; round <= 2 * (winnersRounds - 1); round++) {
    const count = size / 2 ** (Math.ceil(round / 2) + 1);
    const winnersRound = round / 2 + 1;
    for (let i = 0; i < count; i++) {
      let sources;
      if (round === 1) {
        sources = [loserOf(`W1-${2 * i + 1}`), loserOf(`W1-${2 * i + 2}`)];
      } else if (round % 2 === 1) {
        sources = [winnerOf(`L${round - 1}-${2 * i + 1}`), winnerOf(`L${round - 1}-${2 * i + 2}`)];
      } else {
        const dropped = dropIndex(winnersRound - 2, i, count);
        sources = [loserOf(`W${winnersRound}-${dropped + 1}`), winnerOf(`L${round - 1}-${i + 1}`)];
      }
      matches.push({ key: `L${round}-${i + 1}`, bracket: 'losers', round, sources });
    }
  }
  return matches;
}

function singleElimination(entrantCount, { thirdPlaceMatch }) {
  const size = bracketSize(entrantCount);
  const matches = winnersMatches(size);
  if (thirdPlaceMatch && size >= 4) {
    const semifinal = Math.log2(size) - 1;
    const third = {
      key: 'T1-1',
      bracket: 'third',
      round: 1,
      sources: [loserOf(`W${semifinal}-1`), loserOf(`W${semifinal}-2`)],
    };
    matches.splice(-1, 0, third);
  }
  return { size, matches };
}

function doubleElimination(entrantCount, { grandFinalReset }) {
  const size = bracketSize(entrantCount);
  const rounds = Math.log2(size);
  const losersChampion = rounds === 1 ? loserOf('W1-1') : winnerOf(`L${2 * (rounds - 1)}-1`);
  const matches = [
    ...winnersMatches(size),
    ...losersMatches(size),
    { key: 'F1-1', bracket: 'final', round: 1, sources: [winnerOf(`W${rounds}-1`), losersChampion] },
  ];
  if (grandFinalReset) {
    matches.push({
      key: 'F2-1',
      bracket: 'final',
      round: 2,
      sources: [winnerOf('F1-1'), loserOf('F1-1')],
      // Played only if the player from the losers bracket wins the first set.
      onlyIfSecondSlotWins: 'F1-1',
    });
  }
  return { size, matches };
}

function buildBracket(format, entrantCount, settings) {
  return format === 'singleElimination'
    ? singleElimination(entrantCount, settings)
    : doubleElimination(entrantCount, settings);
}

module.exports = { buildBracket, seedOrder };
