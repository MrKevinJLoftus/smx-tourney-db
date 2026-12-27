const test = require('node:test');
const assert = require('node:assert/strict');
const { createTournament, applyCommand, getPhase, getStandings, getPhaseConfigs, drawCharts, BYE, DEFAULT_RULES } = require('../src');

// ---------- Helpers ----------

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

/** Applies to a frozen, JSON round-tripped state, so any mutation or non-JSON value fails. */
function run(state, command) {
  return applyCommand(freeze(JSON.parse(JSON.stringify(state))), freeze(command));
}

function ok(state, command) {
  const result = run(state, command);
  assert.ok(result.ok, `${command.type}: ${JSON.stringify(result.error)}`);
  return result.state;
}

function rejects(state, command, code) {
  const result = run(state, command);
  assert.equal(result.ok, false, `${command.type} should fail`);
  assert.equal(result.error.code, code);
  return result.error;
}

/** `bestOf` is shorthand for rules that draw exactly enough songs. */
const config = ({ bestOf = 3, ...extra } = {}) => ({
  id: 'main', name: 'Main', format: 'doubleElimination', rules: { bestOf, drawCount: bestOf, vetoes: 0 }, ...extra,
});

function begin(count, phases = [config()]) {
  let state = createTournament();
  for (let i = 1; i <= count; i++) state = ok(state, { type: 'addEntrant', entrantId: `p${i}`, name: `Player ${i}` });
  state = ok(state, { type: 'setPhases', phases });
  return ok(state, { type: 'startPhase', phaseId: phases[0].id });
}

const matchOf = (state, matchKey, phaseId = 'main') => getPhase(state, phaseId).matches.find((m) => m.key === matchKey);
const at = (matchKey, phaseId = 'main') => ({ phaseId, matchKey });
const song = (n, chart) => ({
  id: `s${n}`,
  chart: { songId: n, chartId: 100 + n, title: `Song ${n}`, artist: '', mode: 'Wild', level: 20, ...chart },
});
const songs = (n) => Array.from({ length: n }, (_, i) => song(i + 1));

/** Scores songs from a string: "1" and "2" for the slot that wins, "=" for a tie. */
function score(state, matchKey, pattern, phaseId = 'main') {
  const [a, b] = matchOf(state, matchKey, phaseId).players;
  [...pattern].forEach((c, i) => {
    const scores = { [a]: c === '1' ? 99000 : 98000, [b]: c === '2' ? 99000 : 98000 };
    state = ok(state, { type: 'setScores', ...at(matchKey, phaseId), songId: `s${i + 1}`, scores });
  });
  return state;
}

function win(state, matchKey, winnerId, phaseId = 'main') {
  const match = matchOf(state, matchKey, phaseId);
  const slot = match.players.indexOf(winnerId);
  assert.notEqual(slot, -1, `${winnerId} is not in ${matchKey}`);
  state = ok(state, { type: 'setSongs', ...at(matchKey, phaseId), songs: songs(match.rules.bestOf) });
  state = score(state, matchKey, String(slot + 1).repeat((match.rules.bestOf + 1) / 2), phaseId);
  return ok(state, { type: 'confirmResult', ...at(matchKey, phaseId) });
}

const seedNumber = (id) => Number(id.slice(1));
const betterSeed = (players) => [...players].sort((a, b) => seedNumber(a) - seedNumber(b))[0];

/** Plays every open match; `pick(match)` returns the winner's id. */
function playOut(state, pick = (m) => betterSeed(m.players), phaseId = 'main') {
  for (;;) {
    const open = getPhase(state, phaseId).matches.find((m) => m.status === 'ready');
    if (!open) return state;
    state = win(state, open.key, pick(open), phaseId);
  }
}

function placesOf(state, phaseId = 'main') {
  return Object.fromEntries(getPhase(state, phaseId).placements.map((p) => [p.entrantId, p.place]));
}

function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// ---------- Brackets ----------

test('single elimination seeds 8 players so the top seeds meet last', () => {
  const state = begin(8, [config({ format: 'singleElimination' })]);
  const pairs = getPhase(state, 'main').matches.filter((m) => m.round === 1).map((m) => m.players.join('-'));
  assert.deepEqual(pairs, ['p1-p8', 'p4-p5', 'p2-p7', 'p3-p6']);
  const done = playOut(state);
  assert.deepEqual(placesOf(done), { p1: 1, p2: 2, p3: 3, p4: 3, p5: 5, p6: 5, p7: 5, p8: 5 });
});

test('a third-place match separates 3rd and 4th', () => {
  const format = { format: 'singleElimination', thirdPlaceMatch: true };
  let state = begin(6, [config(format)]);
  state = playOut(state, (m) => (m.key === 'T1-1' ? 'p4' : betterSeed(m.players)));
  assert.deepEqual(placesOf(state), { p1: 1, p2: 2, p4: 3, p3: 4, p5: 5, p6: 5 });
  assert.deepEqual(placesOf(playOut(begin(3, [config(format)]))), { p1: 1, p2: 2, p3: 3 });
});

test('13-player double elimination with a grand final reset', () => {
  let state = begin(13);
  const byes = getPhase(state, 'main').matches.filter((m) => m.round === 1 && m.bracket === 'winners' && m.outcome?.kind === 'bye');
  assert.deepEqual(byes.map((m) => m.outcome.winnerId).sort(), ['p1', 'p2', 'p3']);

  state = playOut(state, (m) => (m.bracket === 'final' ? 'p2' : betterSeed(m.players)));
  assert.deepEqual(matchOf(state, 'F1-1').players, ['p1', 'p2']);
  assert.equal(matchOf(state, 'F2-1').status, 'complete');
  assert.equal(getPhase(state, 'main').status, 'complete');
  const { placements } = getPhase(state, 'main');
  assert.deepEqual(placements.map((p) => p.place), [1, 2, 3, 4, 5, 5, 7, 7, 9, 9, 9, 9, 13]);
  assert.deepEqual(placements.slice(0, 4).map((p) => p.entrantId), ['p2', 'p1', 'p3', 'p4']);
});

test('the grand final reset is skipped when not needed or turned off', () => {
  let state = playOut(begin(4));
  assert.equal(matchOf(state, 'F2-1').status, 'notNeeded');
  assert.equal(getPhase(state, 'main').status, 'complete');
  assert.equal(placesOf(state).p1, 1);

  state = begin(4, [config({ grandFinalReset: false })]);
  state = playOut(state, (m) => (m.bracket === 'final' ? 'p2' : betterSeed(m.players)));
  assert.equal(matchOf(state, 'F2-1'), undefined);
  assert.equal(placesOf(state).p2, 1);
});

test('every bracket size finishes correctly with random results, walkovers and disqualifications', () => {
  for (const format of ['singleElimination', 'doubleElimination']) {
    for (let count = 2; count <= 33; count++) {
      const random = randomFrom(count * 7 + format.length);
      let state = begin(count, [config({ format, bestOf: 1, thirdPlaceMatch: format === 'singleElimination' ? count % 2 === 0 : undefined })]);
      const disqualifyAllowed = count % 3 === 0;
      for (;;) {
        const open = getPhase(state, 'main').matches.filter((m) => m.status === 'ready');
        if (!open.length) break;
        const match = open[Math.floor(random() * open.length)];
        const [a, b] = match.players;
        const winner = random() < 0.5 ? a : b;
        const roll = random();
        if (disqualifyAllowed && roll < 0.05) state = ok(state, { type: 'disqualifyEntrant', entrantId: winner });
        else if (roll < 0.2) state = ok(state, { type: 'walkover', ...at(match.key), loserId: winner });
        else state = win(state, match.key, winner);
      }
      const phase = getPhase(state, 'main');
      const label = `${format} ${count}`;
      assert.equal(phase.status, 'complete', label);
      assert.deepEqual(phase.placements.map((p) => p.entrantId).sort(), Object.keys(state.entrants).sort(), label);

      const losses = {};
      for (const m of phase.matches) {
        assert.ok(!m.players.includes(null) || m.status === 'notNeeded', label);
        if (m.status !== 'notNeeded' && m.players[0] !== BYE) assert.notEqual(m.players[0], m.players[1], label);
        const loser = m.outcome?.loserId;
        if (loser && loser !== BYE) losses[loser] = (losses[loser] || 0) + 1;
      }
      const allowed = format === 'doubleElimination' ? 2 : 1;
      for (const { entrantId, place } of phase.placements) {
        const lost = losses[entrantId] || 0;
        if (place === 1) assert.ok(lost < allowed, label);
        else if (place > 4) assert.equal(lost, allowed, `${label} ${entrantId}`);
      }
      // Equal places share a number, and the next place skips past them.
      phase.placements.forEach((p, i) => {
        const tied = i > 0 && phase.placements[i - 1].place === p.place;
        if (phase.placements[0].place === 1) assert.equal(p.place, tied ? phase.placements[i - 1].place : i + 1, label);
      });
    }
  }
});

test('players from the first two winners rounds cannot meet again before the losers semifinal of 16', () => {
  const { matches } = getPhase(begin(16), 'main');
  const byKey = new Map(matches.map((m) => [m.key, m]));
  const everIn = (key) => byKey.get(key).sources.flatMap((s) => (s.type === 'seed' ? [s.seed] : everIn(s.matchKey)));
  for (const key of ['L2-1', 'L2-2', 'L2-3', 'L2-4']) {
    const [dropped, survivor] = byKey.get(key).sources.map((s) => new Set(everIn(s.matchKey)));
    assert.equal([...dropped].filter((s) => survivor.has(s)).length, 0, key);
  }
});

// ---------- Matches ----------

test('a match ends once decided and advances only when confirmed', () => {
  let state = begin(4);
  state = ok(state, { type: 'setSongs', ...at('W1-1'), songs: songs(3) });
  rejects(state, { type: 'confirmResult', ...at('W1-1') }, 'MATCH_NOT_DECIDED');
  state = score(state, 'W1-1', '11');
  assert.equal(matchOf(state, 'W1-1').status, 'awaitingConfirmation');
  assert.equal(matchOf(state, 'W2-1').players[0], null);
  rejects(state, { type: 'setScores', ...at('W1-1'), songId: 's3', scores: { p1: 1 } }, 'MATCH_DECIDED');

  state = ok(state, { type: 'confirmResult', ...at('W1-1') });
  assert.equal(matchOf(state, 'W2-1').players[0], 'p1');
  assert.equal(matchOf(state, 'L1-1').players[0], 'p4');
  rejects(state, { type: 'setScores', ...at('W1-1'), songId: 's1', scores: { p1: 1 } }, 'MATCH_COMPLETE');
});

test('tied songs count for nobody, and a level match needs tiebreakers', () => {
  const start = ok(begin(2), { type: 'setSongs', ...at('W1-1'), songs: songs(3) });
  assert.equal(matchOf(score(start, 'W1-1', '1='), 'W1-1').tally.winnerId, null);
  assert.equal(matchOf(score(start, 'W1-1', '1=='), 'W1-1').tally.winnerId, 'p1');

  let state = score(start, 'W1-1', '1=2');
  assert.equal(matchOf(state, 'W1-1').tally.needsTiebreaker, true);
  rejects(state, { type: 'confirmResult', ...at('W1-1') }, 'MATCH_NOT_DECIDED');

  const tiebreaker = (id) => ({ type: 'addTiebreaker', ...at('W1-1'), song: { ...song(id === 't1' ? 8 : 9), id } });
  const result = (songId, p1, p2) => ({ type: 'setScores', ...at('W1-1'), songId, scores: { p1, p2 } });
  state = ok(state, tiebreaker('t1'));
  rejects(state, tiebreaker('t2'), 'NO_TIEBREAKER_NEEDED');
  state = ok(state, result('t1', 90000, 90000));
  assert.equal(matchOf(state, 'W1-1').tally.winnerId, null);
  state = ok(state, tiebreaker('t2'));
  state = ok(state, result('t2', 90000, 90001));
  state = ok(state, { type: 'confirmResult', ...at('W1-1') });
  assert.equal(matchOf(state, 'W1-1').outcome.winnerId, 'p2');
});

test('a song counts only once both scores are in, and scores are validated', () => {
  let state = ok(begin(2), { type: 'setSongs', ...at('W1-1'), songs: songs(1) });
  const set = (scores) => ({ type: 'setScores', ...at('W1-1'), songId: 's1', scores });
  state = ok(state, set({ p1: 95000 }));
  assert.equal(matchOf(state, 'W1-1').tally.remaining, 3);
  for (const bad of [-1, 100001, 1.5, '95000', NaN]) rejects(state, set({ p2: bad }), 'INVALID_COMMAND');
  rejects(state, set({ p3: 1 }), 'INVALID_COMMAND');
  state = ok(state, set({ p1: null }));
  assert.deepEqual(matchOf(state, 'W1-1').songs[0].scores, {});
});

test('a redraw replaces only songs without scores', () => {
  let state = ok(begin(2), { type: 'setSongs', ...at('W1-1'), songs: songs(3) });
  state = score(state, 'W1-1', '1');
  const redraw = [songs(1)[0], song(20), song(30)];
  rejects(state, { type: 'setSongs', ...at('W1-1'), songs: redraw.slice(1) }, 'SONG_HAS_SCORES');
  rejects(state, { type: 'setSongs', ...at('W1-1'), songs: songs(4) }, 'TOO_MANY_SONGS');
  state = ok(state, { type: 'setSongs', ...at('W1-1'), songs: redraw });
  assert.deepEqual(matchOf(state, 'W1-1').songs.map((s) => [s.id, s.scores.p1]), [['s1', 99000], ['s20', undefined], ['s30', undefined]]);
});

test('rules can differ by round, counted from either end', () => {
  const state = begin(8, [config({
    roundRules: { W1: { bestOf: 1 }, 'W-1': { bestOf: 5, drawCount: 7, vetoes: 1 }, F1: { songPicking: 'free', bestOf: 7 }, 'L-1': { levelMin: 20 } },
  })]);
  const rules = (key) => matchOf(state, key).rules;
  assert.deepEqual(['W1-1', 'W2-1', 'W3-1', 'L4-1', 'F1-1', 'F2-1'].map((k) => rules(k).bestOf), [1, 3, 5, 3, 7, 3]);
  assert.deepEqual(['L3-1', 'L4-1'].map((k) => rules(k).levelMin), [1, 20]);
  assert.equal(rules('W3-1').vetoes, 1);
});

test('rules that cannot be played are rejected', () => {
  const set = (rules, roundRules) => ({ type: 'setPhases', phases: [{ id: 'a', name: 'A', format: 'singleElimination', rules, roundRules }] });
  const state = ok(createTournament(), set());
  assert.deepEqual(state.phases[0].rules, DEFAULT_RULES);
  for (const bad of [
    { bestOf: 2 }, { bestOf: 5 }, { drawCount: 6, protects: 2, vetoes: 2, bestOf: 1 }, { difficulties: [] }, { difficulties: ['Hard+'] },
    { levelMin: 20, levelMax: 10 }, { songPicking: 'vote' }, { actionOrder: ['veto'] }, { typo: 1 },
  ]) {
    rejects(state, set(bad), 'INVALID_COMMAND');
    rejects(state, set(undefined, { W1: bad }), 'INVALID_COMMAND');
  }
  ok(state, set({ bestOf: 5, songPicking: 'free' }));
});

// ---------- Forfeits ----------

test('a walkover advances the opponent, and the loser still drops to losers', () => {
  let state = ok(begin(4), { type: 'setSongs', ...at('W1-1'), songs: songs(3) });
  state = ok(state, { type: 'walkover', ...at('W1-1'), loserId: 'p1' });
  assert.deepEqual(matchOf(state, 'W1-1').outcome, { winnerId: 'p4', loserId: 'p1', kind: 'walkover' });
  assert.deepEqual(matchOf(state, 'W1-1').songs, []);
  assert.equal(matchOf(state, 'L1-1').players[0], 'p1');
});

test('a disqualified player forfeits every remaining match; confirmed results stand', () => {
  let state = win(begin(4), 'W1-1', 'p1');
  state = win(state, 'W1-2', 'p2');
  state = ok(state, { type: 'disqualifyEntrant', entrantId: 'p1' });
  assert.equal(matchOf(state, 'W1-1').outcome.winnerId, 'p1');
  assert.deepEqual(matchOf(state, 'W2-1').outcome, { winnerId: 'p2', loserId: 'p1', kind: 'disqualification' });
  state = playOut(state);
  assert.deepEqual(placesOf(state), { p2: 1, p3: 2, p1: 3, p4: 4 });
});

test('if both finalists are disqualified, nobody gets first place', () => {
  let state = begin(4, [config({ format: 'singleElimination' })]);
  state = win(state, 'W1-1', 'p1');
  state = win(state, 'W1-2', 'p2');
  state = win(state, 'W2-1', 'p1');
  state = ok(state, { type: 'disqualifyEntrant', entrantId: 'p1' });
  state = ok(state, { type: 'disqualifyEntrant', entrantId: 'p2' });
  assert.equal(placesOf(state).p1, 1);
  state = ok(state, { type: 'reopenMatch', ...at('W2-1') });
  assert.deepEqual(placesOf(state), { p1: 2, p2: 2, p3: 3, p4: 3 });
});

test('a player who won by forfeit keeps that win if disqualified later', () => {
  let state = ok(begin(4), { type: 'disqualifyEntrant', entrantId: 'p1' });
  state = win(state, 'W1-2', 'p2');
  state = win(state, 'W2-1', 'p4');
  state = ok(state, { type: 'disqualifyEntrant', entrantId: 'p4' });
  assert.equal(matchOf(state, 'W1-1').outcome.winnerId, 'p4');
  assert.equal(matchOf(state, 'W2-1').outcome.winnerId, 'p4');
  assert.deepEqual(placesOf(playOut(state)), { p2: 1, p4: 2, p3: 3, p1: 4 });
  rejects(state, { type: 'reopenMatch', ...at('W1-1') }, 'MATCH_NOT_CONFIRMED');
});

test('reinstating a player lists the matches it undoes', () => {
  let state = win(begin(4), 'W1-2', 'p2');
  state = ok(state, { type: 'disqualifyEntrant', entrantId: 'p1' });
  assert.deepEqual(matchOf(state, 'W2-1').players, ['p4', 'p2']);
  state = win(state, 'W2-1', 'p2');
  const undo = { type: 'reinstateEntrant', entrantId: 'p1' };
  const { resets } = rejects(state, undo, 'RESETS_NOT_CONFIRMED').details;
  assert.deepEqual(resets, { matches: [at('W2-1')], phaseIds: [] });
  state = ok(state, { ...undo, resets });
  assert.equal(matchOf(state, 'W1-1').status, 'ready');
});

// ---------- Corrections ----------

test('reopening a result resets exactly the matches that depend on it', () => {
  const state = playOut(begin(8));
  const reopen = { type: 'reopenMatch', ...at('W1-1') };
  const { resets } = rejects(state, reopen, 'RESETS_NOT_CONFIRMED').details;

  const byKey = new Map(getPhase(state, 'main').matches.map((m) => [m.key, m]));
  const dependsOn = (key) => key === 'W1-1' || byKey.get(key).sources.some((s) => s.matchKey && dependsOn(s.matchKey));
  const expected = [...byKey.values()].filter((m) => m.key !== 'W1-1' && m.outcome && dependsOn(m.key)).map((m) => m.key);
  assert.deepEqual(resets.matches.map((m) => m.matchKey).sort(), expected.sort());
  assert.ok(!expected.includes('W1-2') && !expected.includes('W2-2') && !expected.includes('L1-2'));

  const partial = { matches: resets.matches.slice(1), phaseIds: [] };
  rejects(state, { ...reopen, resets: partial }, 'RESETS_NOT_CONFIRMED');
  const next = ok(state, { ...reopen, resets });
  assert.equal(matchOf(next, 'W1-1').status, 'awaitingConfirmation');
  assert.equal(matchOf(next, 'W1-1').songs[0].scores.p1, 99000);
  assert.deepEqual(matchOf(next, 'L1-2'), matchOf(state, 'L1-2'));
  assert.equal(getPhase(playOut(ok(next, { type: 'confirmResult', ...at('W1-1') })), 'main').status, 'complete');
});

test('reopening needs no confirmation when nothing depends on it yet', () => {
  let state = win(begin(4), 'W1-1', 'p1');
  state = ok(state, { type: 'reopenMatch', ...at('W1-1') });
  state = ok(state, { type: 'setScores', ...at('W1-1'), songId: 's1', scores: { p1: 0 } });
  state = ok(state, { type: 'setScores', ...at('W1-1'), songId: 's2', scores: { p1: 0 } });
  state = ok(state, { type: 'confirmResult', ...at('W1-1') });
  assert.equal(matchOf(state, 'W2-1').players[0], 'p4');
  rejects(state, { type: 'reopenMatch', ...at('W1-2') }, 'MATCH_NOT_CONFIRMED');
});

// ---------- Phases and entrants ----------

const twoPhases = (advanceCount) => [
  config({ id: 'one', format: 'singleElimination', advanceCount }),
  config({ id: 'two' }),
];

test('phases chain, seeded by placement', () => {
  let state = begin(8, twoPhases(4));
  rejects(state, { type: 'startPhase', phaseId: 'two' }, 'PHASE_NOT_COMPLETE');
  state = playOut(state, (m) => (m.key === 'W3-1' ? 'p2' : betterSeed(m.players)), 'one');
  state = ok(state, { type: 'startPhase', phaseId: 'two' });
  assert.deepEqual(getPhase(state, 'two').seeds, ['p2', 'p1', 'p3', 'p4']);
  state = win(state, 'W1-1', 'p2', 'two');

  const reopen = { type: 'reopenMatch', ...at('W3-1', 'one') };
  const { resets } = rejects(state, reopen, 'RESETS_NOT_CONFIRMED').details;
  assert.deepEqual(resets, { matches: [], phaseIds: ['two'] });
  state = ok(state, { ...reopen, resets });
  assert.equal(getPhase(state, 'two').status, 'notStarted');
});

test('a tie at the cutoff is left to the organizer', () => {
  const state = playOut(begin(8, twoPhases(3)), undefined, 'one');
  const start = { type: 'startPhase', phaseId: 'two' };
  const { details } = rejects(state, start, 'TIE_AT_CUTOFF');
  assert.deepEqual(details, { tiedEntrantIds: ['p3', 'p4'], spots: 1 });
  rejects(state, { ...start, tiebreakWinnerIds: ['p5'] }, 'INVALID_COMMAND');
  assert.deepEqual(getPhase(ok(state, { ...start, tiebreakWinnerIds: ['p4'] }), 'two').seeds, ['p1', 'p2', 'p4']);
});

test('disqualified players do not advance to the next phase', () => {
  let state = playOut(begin(4, twoPhases(2)), undefined, 'one');
  state = ok(state, { type: 'disqualifyEntrant', entrantId: 'p1' });
  rejects(state, { type: 'startPhase', phaseId: 'two' }, 'TIE_AT_CUTOFF');
  state = ok(state, { type: 'startPhase', phaseId: 'two', tiebreakWinnerIds: ['p3'] });
  assert.deepEqual(getPhase(state, 'two').seeds, ['p2', 'p3']);
});

test('a late entrant takes an unused bye', () => {
  const late = (id) => ({ type: 'addLateEntrant', phaseId: 'main', entrantId: id, name: id });
  let state = begin(6);
  // p2's bye is used once p2 plays the next round.
  state = win(state, 'W1-4', 'p3');
  state = win(state, 'W2-2', 'p3');
  state = ok(state, late('late'));
  assert.deepEqual(matchOf(state, 'W1-1').players, ['p1', 'late']);
  assert.equal(matchOf(state, 'W2-2').outcome.winnerId, 'p3');
  rejects(state, late('later'), 'NO_OPEN_BYE');
  assert.equal(placesOf(playOut(state)).late > 1, true);
  rejects(begin(4), late('late'), 'NO_OPEN_BYE');
});

test('entrants, seeds and phases are fixed once started, until a reset', () => {
  let state = win(begin(4), 'W1-1', 'p1');
  const reseed = { type: 'setSeeds', entrantIds: ['p4', 'p3', 'p2', 'p1'] };
  rejects(state, reseed, 'PHASE_STARTED');
  rejects(state, { type: 'removeEntrant', entrantId: 'p4' }, 'PHASE_STARTED');
  const { resets } = rejects(state, { type: 'resetPhase', phaseId: 'main' }, 'RESETS_NOT_CONFIRMED').details;
  assert.deepEqual(resets.matches, [at('W1-1')]);
  state = ok(state, { type: 'resetPhase', phaseId: 'main', resets });
  rejects(state, { ...reseed, entrantIds: ['p4', 'p4', 'p2', 'p1'] }, 'INVALID_COMMAND');
  state = ok(ok(state, reseed), { type: 'startPhase', phaseId: 'main' });
  assert.deepEqual(matchOf(state, 'W1-1').players, ['p4', 'p1']);
});

test('random corrections never leave the bracket inconsistent', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const random = randomFrom(seed);
    const choose = (list) => list[Math.floor(random() * list.length)];
    let state = begin(4 + (seed % 9), [config({ bestOf: 1, format: seed % 2 ? 'doubleElimination' : 'singleElimination' })]);
    for (let step = 0; step < 60; step++) {
      const { matches } = getPhase(state, 'main');
      const ready = matches.filter((m) => m.status === 'ready');
      const confirmed = matches.filter((m) => ['played', 'walkover'].includes(m.outcome?.kind));
      const entrant = choose(Object.values(state.entrants));
      const roll = random();
      let command = null;
      if (roll < 0.15) command = { type: entrant.disqualified ? 'reinstateEntrant' : 'disqualifyEntrant', entrantId: entrant.id };
      else if (roll < 0.35 && confirmed.length) command = { type: 'reopenMatch', ...at(choose(confirmed).key) };
      else if (ready.length) {
        const match = choose(ready);
        state = win(state, match.key, choose(match.players));
      }
      if (command) {
        let result = run(state, command);
        if (!result.ok) {
          assert.equal(result.error.code, 'RESETS_NOT_CONFIRMED');
          const listed = result.error.details.resets.matches.map((m) => m.matchKey);
          result = run(state, { ...command, resets: result.error.details.resets });
          assert.ok(result.ok);
          // Everything that was entered and not listed is still there.
          for (const m of confirmed) {
            if (listed.includes(m.key) || m.key === command.matchKey) continue;
            assert.deepEqual(matchOf(result.state, m.key).outcome, m.outcome);
          }
        }
        state = result.state;
      }
      for (const m of getPhase(state, 'main').matches) {
        const record = state.phases[0].records[m.key];
        if (record) assert.deepEqual(record.players, m.players);
      }
    }
    for (const m of getPhase(state, 'main').matches.filter((x) => x.status === 'awaitingConfirmation')) {
      state = ok(state, { type: 'confirmResult', ...at(m.key) });
    }
    for (;;) {
      state = playOut(state, (m) => choose(m.players));
      const waiting = getPhase(state, 'main').matches.find((m) => m.status === 'awaitingConfirmation');
      if (!waiting) break;
      state = ok(state, { type: 'confirmResult', ...at(waiting.key) });
    }
    assert.equal(getPhase(state, 'main').status, 'complete');
  }
});

test('bad commands return errors instead of throwing', () => {
  const state = begin(4);
  for (const command of [null, {}, { type: 'constructor' }, { type: 'addEntrant', entrantId: '__proto__', name: 'x' }]) {
    assert.equal(run(state, command).ok, false);
  }
  rejects(createTournament(), { type: 'addEntrant', entrantId: 'BYE', name: 'x' }, 'INVALID_COMMAND');
  rejects(createTournament(), { type: 'setPhases', phases: [config({ format: 'ladder' })] }, 'INVALID_COMMAND');
  rejects(state, { type: 'disqualifyEntrant', entrantId: 'constructor' }, 'NOT_FOUND');
  rejects(state, { type: 'walkover', ...at('W2-1'), loserId: 'p1' }, 'MATCH_NOT_READY');
  rejects({ version: 99 }, { type: 'updateEntrant' }, 'UNSUPPORTED_STATE');
});

// ---------- Setup ----------

test('details and cabinets are checked and trimmed', () => {
  let state = ok(createTournament(), { type: 'setDetails', details: { name: ' Winter Cup ', date: '2027-02-28' } });
  assert.deepEqual(state.details, { name: 'Winter Cup', date: '2027-02-28', location: '', description: '' });
  for (const details of [undefined, { name: ' ' }, { name: 'x', date: '2027-02-30' }, { name: 'x', date: 'soon' }, { name: 'x', location: 5 }]) {
    rejects(state, { type: 'setDetails', details }, 'INVALID_COMMAND');
  }
  state = ok(state, { type: 'setCabinets', cabinets: [{ id: 'a', name: 'Left' }, { id: 'b', name: 'Right', onStream: true }] });
  assert.deepEqual(state.cabinets.map((c) => c.onStream), [false, true]);
  rejects(state, { type: 'setCabinets', cabinets: [{ id: 'a', name: '1' }, { id: 'a', name: '2' }] }, 'INVALID_COMMAND');
});

test('entrant links are unique and can be cleared', () => {
  let state = ok(createTournament(), { type: 'addEntrant', entrantId: 'a', name: 'A', playerId: 7, startGgId: 70 });
  rejects(state, { type: 'addEntrant', entrantId: 'b', name: 'B', playerId: 7 }, 'ALREADY_LINKED');
  rejects(state, { type: 'addEntrant', entrantId: 'b', name: 'B', playerId: '7' }, 'INVALID_COMMAND');
  state = ok(state, { type: 'addEntrant', entrantId: 'b', name: 'B' });
  state = ok(state, { type: 'updateEntrant', entrantId: 'a', smxAccountId: 9 });
  assert.equal(state.entrants.a.name, 'A');
  assert.equal(state.entrants.a.playerId, 7);
  state = ok(state, { type: 'updateEntrant', entrantId: 'a', playerId: null });
  state = ok(state, { type: 'updateEntrant', entrantId: 'b', playerId: 7 });
  state = ok(state, { type: 'setCheckedIn', entrantId: 'b', checkedIn: true });
  assert.equal(state.entrants.b.checkedIn, true);
  state = ok(state, { type: 'removeEntrant', entrantId: 'a' });
  assert.deepEqual(state.removedStartGgIds, [70]);
});

test('seeds can come from ratings and then be moved by hand', () => {
  let state = createTournament();
  for (const id of ['a', 'b', 'c']) state = ok(state, { type: 'addEntrant', entrantId: id, name: id });
  const fetchedAt = '2027-01-01T00:00:00.000Z';
  state = ok(state, { type: 'setSeeds', entrantIds: ['c', 'a', 'b'], source: 'ratings', fetchedAt, ratings: { c: 1700, a: 1600 } });
  state = ok(state, { type: 'moveSeed', entrantId: 'b', seed: 1 });
  assert.deepEqual(state.seeds, ['b', 'c', 'a']);
  assert.deepEqual(state.seeding, { source: 'ratings', fetchedAt, ratings: { c: 1700, a: 1600 }, movedIds: ['b'] });
  for (const seed of [0, 4, 1.5]) rejects(state, { type: 'moveSeed', entrantId: 'b', seed }, 'INVALID_COMMAND');
  state = ok(state, { type: 'removeEntrant', entrantId: 'b' });
  assert.deepEqual(state.seeding.movedIds, []);
  rejects(state, { type: 'setSeeds', entrantIds: ['a', 'c'], ratings: { b: 1 } }, 'NOT_FOUND');
});

test('phase settings can be copied to another tournament', () => {
  const phases = twoPhases(4).map((p) => ({ ...p, roundRules: { W1: { bestOf: 1 } } }));
  const copied = getPhaseConfigs(win(begin(8, phases), 'W1-1', 'p1', 'one'));
  const fresh = ok(createTournament(), { type: 'setPhases', phases: copied });
  assert.deepEqual(getPhaseConfigs(fresh), copied);
  assert.equal(fresh.phases[0].bracket, null);
  assert.equal(copied[0].advanceCount, 4);
});

// ---------- Draws and replays ----------

test('draws have no repeats, and replaying commands gives the same tournament', () => {
  const pool = Array.from({ length: 10 }, (_, i) => song(i + 1).chart);
  const drawn = drawCharts(pool, 10, randomFrom(1));
  assert.deepEqual(drawn.map((c) => c.chartId).sort(), pool.map((c) => c.chartId));
  assert.throws(() => drawCharts(pool, 11), RangeError);

  const log = [
    ...['a', 'b'].map((id) => ({ type: 'addEntrant', entrantId: id, name: id })),
    { type: 'setPhases', phases: [config({ bestOf: 1 })] },
    { type: 'startPhase', phaseId: 'main' },
    { type: 'setSongs', ...at('W1-1'), songs: drawCharts(pool, 1).map((chart) => ({ id: 's1', chart })) },
    { type: 'setScores', ...at('W1-1'), songId: 's1', scores: { a: 1, b: 2 } },
    { type: 'confirmResult', ...at('W1-1') },
  ];
  const replay = () => log.reduce(ok, createTournament());
  assert.deepEqual(replay(), replay());
});

// ---------- Drawing songs ----------

const drawRules = (rules) => [config({ rules: { bestOf: 3, drawCount: 7, protects: 1, vetoes: 1, pocketPicks: 1, ...rules } })];
const act = (action, entrantId, n) => ({
  type: 'songAction', ...at('W1-1'), action, entrantId,
  song: n === null ? null : action === 'pocketPick' ? song(n) : { id: `s${n}` },
});
const draw = (n = 7, first = 1) => ({ type: 'drawSongs', ...at('W1-1'), songs: songs(n + first - 1).slice(first - 1) });
const songIds = (state) => matchOf(state, 'W1-1').songs.map((s) => s.id);

test('a draw goes through protects, vetoes and pocket picks, then sets the songs', () => {
  let state = ok(begin(2, drawRules()), draw());
  assert.deepEqual(matchOf(state, 'W1-1').draft.next, { action: 'protect', left: { p1: 1, p2: 1 } });
  assert.equal(matchOf(state, 'W1-1').status, 'inProgress');
  rejects(state, act('veto', 'p1', 1), 'NOT_YOUR_TURN');
  state = ok(state, act('protect', 'p2', 6));
  rejects(state, act('protect', 'p2', 5), 'NOT_YOUR_TURN');
  rejects(state, act('protect', 'p1', 6), 'INVALID_COMMAND');
  state = ok(state, act('protect', 'p1', null));
  rejects(state, act('veto', 'p1', 6), 'INVALID_COMMAND');
  state = ok(state, act('veto', 'p1', 1));
  state = ok(state, act('veto', 'p2', 2));
  rejects(state, { ...act('pocketPick', 'p1', 9), song: { ...song(1), id: 'x' } }, 'DUPLICATE_SONG');
  rejects(state, { ...act('pocketPick', 'p1', 9), song: song(9, { level: 31 }) }, 'CHART_NOT_ALLOWED');
  rejects(state, { ...act('pocketPick', 'p1', 9), song: song(9, { mode: 'Hard+' }) }, 'CHART_NOT_ALLOWED');
  state = ok(state, { ...act('pocketPick', 'p1', 9), song: song(9, { mode: 'Wild+' }) });
  assert.deepEqual(songIds(state), []);
  state = ok(state, act('pocketPick', 'p2', null));
  // The pick and the protected song are certain; the rest fill up in the order drawn.
  assert.deepEqual(songIds(state), ['s9', 's6', 's3']);
  const { draft } = matchOf(state, 'W1-1');
  assert.equal(draft.next, null);
  assert.equal(draft.charts[5].protectedBy, 'p2');
  assert.equal(draft.charts[0].vetoedBy, 'p1');
  assert.deepEqual(draft.pocketPicks.map((s) => [s.id, s.entrantId]), [['s9', 'p1']]);

  // Undoing reopens the draft; after a score it is final.
  const undo = { type: 'undoSongAction', ...at('W1-1') };
  assert.deepEqual(songIds(ok(state, undo)), []);
  state = ok(state, { type: 'setScores', ...at('W1-1'), songId: 's9', scores: { p1: 90000 } });
  rejects(state, undo, 'SONG_HAS_SCORES');
  rejects(state, draw(), 'SONG_HAS_SCORES');
});

test('protecting a song stops a veto but does not promise it is played', () => {
  let state = ok(begin(2, drawRules()), draw());
  for (const step of [['protect', 'p1', 1], ['protect', 'p2', 2], ['veto', 'p1', 3], ['veto', 'p2', 4], ['pocketPick', 'p1', 8], ['pocketPick', 'p2', 9]]) {
    state = ok(state, act(...step));
  }
  assert.deepEqual(songIds(state), ['s8', 's9', 's1']);
  assert.equal(matchOf(state, 'W1-1').draft.charts[1].protectedBy, 'p2');
});

test('song names can be as long as in the catalog', () => {
  const state = begin(2, [config({ rules: { songPicking: 'free' } })]);
  const pick = (title, artist) => ({ type: 'setSongs', ...at('W1-1'), songs: [song(1, { title, artist })] });
  ok(state, pick('t'.repeat(250), 'a'.repeat(250)));
  rejects(state, pick('t'.repeat(251), 'a'), 'INVALID_COMMAND');
  rejects(state, pick('', 'a'), 'INVALID_COMMAND');
});

test('actions follow the configured order, and a redraw starts over and is counted', () => {
  let state = ok(begin(2, drawRules({ protects: 0, actionOrder: ['pocketPick', 'veto', 'protect'] })), draw());
  assert.equal(matchOf(state, 'W1-1').draft.next.action, 'pocketPick');
  state = ok(state, act('pocketPick', 'p1', 8));
  state = ok(state, draw(7, 11));
  assert.equal(matchOf(state, 'W1-1').draft.redraws, 1);
  assert.equal(matchOf(state, 'W1-1').draft.actionCount, 0);
  rejects(state, draw(6), 'INVALID_COMMAND');
  rejects(state, { ...draw(), songs: [...songs(6), song(7, { songId: 1 })] }, 'DUPLICATE_SONG');
  // Songs chosen by hand replace the draw.
  state = ok(state, { type: 'setSongs', ...at('W1-1'), songs: songs(3) });
  assert.equal(matchOf(state, 'W1-1').draft, null);
});

test('a draw without actions sets the songs at once, and free picks cannot be drawn', () => {
  const plain = begin(2);
  assert.deepEqual(songIds(ok(plain, draw(3))), ['s1', 's2', 's3']);
  rejects(begin(2, [config({ rules: { songPicking: 'free' } })]), draw(3), 'INVALID_COMMAND');
  rejects(createTournament(), { type: 'setPhases', phases: drawRules({ bestOf: 1 }) }, 'INVALID_COMMAND');
});

test('standings cover every phase, with those who advanced on top', () => {
  let state = begin(8, [config({ format: 'singleElimination', advanceCount: 2 }), config({ id: 'top' })]);
  assert.equal(getStandings(state), null);
  state = playOut(state);
  assert.equal(getStandings(state), null);
  state = playOut(ok(state, { type: 'startPhase', phaseId: 'top' }), (m) => m.players.find((p) => p === 'p2') ?? m.players[0], 'top');
  assert.deepEqual(getStandings(state).map((s) => `${s.place}:${s.entrantId}`),
    ['1:p2', '2:p1', '3:p3', '3:p4', '5:p5', '5:p6', '5:p7', '5:p8']);
});

test('an entrant can be marked as a new player until they are linked', () => {
  let state = ok(begin(2), { type: 'updateEntrant', entrantId: 'p1', isNewPlayer: true });
  assert.equal(state.entrants.p1.isNewPlayer, true);
  state = ok(state, { type: 'updateEntrant', entrantId: 'p1', playerId: 5 });
  assert.equal(state.entrants.p1.isNewPlayer, false);
});
