const { fail, EngineError } = require('./errors');
const { buildBracket } = require('./bracket');
const { nextAction, songsOf, draftedSongs } = require('./draft');
const { DIFFICULTIES, isAllowedChart, parseRules } = require('./rules');
const { BYE, getOwn, resolveMatches, isComplete, placements } = require('./resolve');

const STATE_VERSION = 1;
const MAX_SCORE = 100000;
/** Song titles and artists, as long as the site's catalog allows. */
const MAX_SONG_TEXT = 250;
const MAX_ENTRANTS = 512;
const FORMATS = ['singleElimination', 'doubleElimination'];
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ROUND_KEY_PATTERN = /^(?:[WL]-?[1-9]\d?|F[12]|T1)$/;

function createTournament(details = {}) {
  return {
    version: STATE_VERSION,
    details: { name: '', date: null, location: '', description: '', ...details },
    cabinets: [],
    entrants: {},
    /** start.gg entrants removed by hand, so that importing again doesn't bring them back. */
    removedStartGgIds: [],
    seeds: [],
    seeding: { source: 'signup', fetchedAt: null, ratings: {}, movedIds: [] },
    phases: [],
  };
}

// ---------- Validation ----------

function requireId(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    fail('INVALID_COMMAND', `${label} must be 1-64 letters, digits, "-" or "_".`);
  }
  return value;
}

function optionalText(value, label, maxLength) {
  if (value !== undefined && typeof value !== 'string') fail('INVALID_COMMAND', `${label} must be text.`);
  const text = (value || '').trim();
  if (text.length > maxLength) fail('INVALID_COMMAND', `${label} can be at most ${maxLength} characters.`);
  return text;
}

function requireName(value, label) {
  return optionalText(value, label, 100) || fail('INVALID_COMMAND', `${label} is required.`);
}

function optionalDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    fail('INVALID_COMMAND', 'The date must be a real day, as YYYY-MM-DD.');
  }
  return value;
}

/** A positive whole number, or null to clear it. */
function optionalNumber(value, label) {
  if (value === null || (Number.isSafeInteger(value) && value > 0)) return value;
  return fail('INVALID_COMMAND', `${label} must be a positive whole number.`);
}

function requireArray(value, label) {
  if (!Array.isArray(value)) fail('INVALID_COMMAND', `${label} must be a list.`);
  return value;
}

function requireNoDuplicates(values, label) {
  if (new Set(values).size !== values.length) fail('INVALID_COMMAND', `${label} has duplicates.`);
}

function optionalBoolean(value, fallback, label) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') fail('INVALID_COMMAND', `${label} must be true or false.`);
  return value;
}

function sameMembers(a, b) {
  const members = new Set(b);
  return a.length === b.length && new Set(a).size === a.length && a.every((v) => members.has(v));
}

// ---------- Lookups ----------

function requireEntrant(state, entrantId) {
  return getOwn(state.entrants, entrantId) || fail('NOT_FOUND', `No entrant "${entrantId}".`);
}

function isDisqualified(state, entrantId) {
  return state.entrants[entrantId].disqualified;
}

/** Forfeits the engine records by itself, as opposed to results people entered. */
function isAutomatic(record) {
  return ['disqualification', 'doubleDisqualification'].includes(record.result?.kind);
}

function requirePhase(state, phaseId) {
  return state.phases.find((p) => p.id === phaseId) || fail('NOT_FOUND', `No phase "${phaseId}".`);
}

function requireStartedPhase(state, phaseId) {
  const phase = requirePhase(state, phaseId);
  if (!phase.bracket) fail('PHASE_NOT_STARTED', `${phase.name} has not started.`);
  return phase;
}

function requireNothingStarted(state) {
  if (state.phases.some((p) => p.bracket)) {
    fail('PHASE_STARTED', 'Reset the first phase before changing this.');
  }
}

function findMatch(state, command) {
  const phase = requireStartedPhase(state, command.phaseId);
  const match = resolveMatches(phase).get(command.matchKey);
  if (!match) fail('NOT_FOUND', `No match "${command.matchKey}" in ${phase.name}.`);
  return { phase, match };
}

/** A match with two known players and no result yet. */
function requireOpenMatch(state, command) {
  const found = findMatch(state, command);
  if (found.match.outcome) fail('MATCH_COMPLETE', 'This match already has a result. Reopen it first.');
  if (found.match.players.includes(null)) fail('MATCH_NOT_READY', 'The players of this match are not known yet.');
  return found;
}

/** The stored inputs of a match, remembering who they were entered for. */
function recordFor(phase, match) {
  if (!getOwn(phase.records, match.key)) {
    phase.records[match.key] = { players: match.players, draft: null, songs: [], result: null };
  }
  return phase.records[match.key];
}

function requireNumber(value, label) {
  return optionalNumber(value, label) ?? fail('INVALID_COMMAND', `${label} is required.`);
}

/** Checks a song and its chart, which must fit the rules of the round. */
function parseSong(raw, rules) {
  if (!raw?.chart || typeof raw.chart !== 'object') fail('INVALID_COMMAND', 'Each song needs an id and a chart.');
  const { songId, chartId, title, artist, mode, level } = raw.chart;
  const chart = {
    songId: requireNumber(songId, 'songId'),
    chartId: requireNumber(chartId, 'chartId'),
    title: optionalText(title, 'Song title', MAX_SONG_TEXT) || fail('INVALID_COMMAND', 'Song title is required.'),
    artist: optionalText(artist, 'Artist', MAX_SONG_TEXT),
    mode,
    level: requireNumber(level, 'Level'),
  };
  if (typeof mode !== 'string' || !DIFFICULTIES.includes(mode.replace(/\+$/, ''))) {
    fail('INVALID_COMMAND', `Unknown difficulty "${mode}".`);
  }
  if (!isAllowedChart(rules, chart)) {
    fail('CHART_NOT_ALLOWED', `${chart.title} (${mode} ${level}) is outside the difficulty and levels of this round.`);
  }
  return { id: requireId(raw.id, 'Song id'), chart };
}

/** The same song twice in a match would be confusing, even on another difficulty. */
function requireDistinctSongs(songs) {
  requireNoDuplicates(songs.map((s) => s.id), 'Song ids');
  if (new Set(songs.map((s) => s.chart.songId)).size !== songs.length) {
    fail('DUPLICATE_SONG', 'A song can only be in a match once.');
  }
}

/** A match whose songs can still be drawn again from scratch. */
function requireUnscoredMatch(state, command) {
  const found = requireOpenMatch(state, command);
  const scored = found.match.songs.find((s) => Object.keys(s.scores).length);
  if (scored) fail('SONG_HAS_SCORES', 'Songs cannot change by draw once there are scores.', { songId: scored.id });
  return found;
}

/** Once every protect, veto and pocket pick is made, the songs are known. */
function finishDraft(record, match) {
  const isDone = !nextAction(record.draft, match.players, match.rules);
  record.songs = isDone
    ? draftedSongs(record.draft, match.rules).map((song) => ({ ...song, tiebreaker: false, scores: {} }))
    : [];
}

// ---------- Phases ----------

function parsePhase(raw, isLast) {
  if (!raw || typeof raw !== 'object') fail('INVALID_COMMAND', 'Each phase must be an object.');
  if (!FORMATS.includes(raw.format)) fail('INVALID_COMMAND', `Unknown format "${raw.format}".`);
  const single = raw.format === 'singleElimination';

  const phase = {
    id: requireId(raw.id, 'Phase id'),
    name: requireName(raw.name, 'Phase name'),
    format: raw.format,
    rules: parseRules(raw.rules),
    roundRules: {},
    advanceCount: null,
    seeds: null,
    bracket: null,
    records: {},
  };
  if (single) {
    phase.thirdPlaceMatch = optionalBoolean(raw.thirdPlaceMatch, false, 'thirdPlaceMatch');
  } else {
    phase.grandFinalReset = optionalBoolean(raw.grandFinalReset, true, 'grandFinalReset');
  }
  for (const [key, changes] of Object.entries(raw.roundRules || {})) {
    if (!ROUND_KEY_PATTERN.test(key)) fail('INVALID_COMMAND', `Unknown round "${key}".`);
    parseRules(changes, phase.rules);
    phase.roundRules[key] = changes;
  }
  if (!isLast) {
    if (!Number.isInteger(raw.advanceCount) || raw.advanceCount < 2) {
      fail('INVALID_COMMAND', `${phase.name} must advance at least 2 players to the next phase.`);
    }
    phase.advanceCount = raw.advanceCount;
  }
  return phase;
}

/** Rounds can be named from the start ("W1") or from the end ("W-1" is the last winners round). */
function rulesForRound(phase, bracketMatch, lastRounds) {
  const letter = bracketMatch.key[0];
  const fromEnd = `${letter}-${lastRounds[letter] - bracketMatch.round + 1}`;
  const byRound = phase.roundRules;
  return parseRules(byRound[fromEnd] ?? byRound[`${letter}${bracketMatch.round}`], phase.rules);
}

/** The entrants a phase starts with, in seed order. */
function qualifiers(state, index, chosenIds) {
  if (index === 0) {
    if (chosenIds !== undefined) fail('INVALID_COMMAND', 'The first phase uses the tournament seeds.');
    return state.seeds.filter((id) => !isDisqualified(state, id));
  }

  const previous = state.phases[index - 1];
  const places = placements(previous, resolveMatches(previous));
  if (!places) fail('PHASE_NOT_COMPLETE', `${previous.name} is not finished.`);
  const eligible = places.filter((p) => !isDisqualified(state, p.entrantId));
  const count = Math.min(previous.advanceCount, eligible.length);
  const ranked = eligible.map((p) => p.entrantId);

  const cutoff = eligible[count - 1]?.place;
  const isTied = eligible[count]?.place === cutoff && eligible.length > count;
  if (!isTied) {
    if (chosenIds !== undefined) fail('INVALID_COMMAND', 'There is no tie to settle at the cutoff.');
    return ranked.slice(0, count);
  }

  const certain = eligible.filter((p) => p.place < cutoff).map((p) => p.entrantId);
  const tied = eligible.filter((p) => p.place === cutoff).map((p) => p.entrantId);
  const spots = count - certain.length;
  if (chosenIds === undefined) {
    fail('TIE_AT_CUTOFF', `${tied.length} players are tied for the last ${spots} place(s).`, {
      tiedEntrantIds: tied,
      spots,
    });
  }
  requireArray(chosenIds, 'tiebreakWinnerIds');
  requireNoDuplicates(chosenIds, 'tiebreakWinnerIds');
  if (chosenIds.length !== spots || !chosenIds.every((id) => tied.includes(id))) {
    fail('INVALID_COMMAND', `Choose exactly ${spots} of the tied players.`, { tiedEntrantIds: tied, spots });
  }
  return [...certain, ...chosenIds];
}

function clearPhase(phase) {
  phase.seeds = null;
  phase.bracket = null;
  phase.records = {};
}

// ---------- Commands. Each may change `state`, which is a private copy. ----------

const COMMANDS = {
  setDetails(state, { details }) {
    const { name, date, location, description } = details || {};
    state.details = {
      name: requireName(name, 'Tournament name'),
      date: optionalDate(date),
      location: optionalText(location, 'Location', 200),
      description: optionalText(description, 'Description', 500),
    };
  },

  setCabinets(state, { cabinets }) {
    requireArray(cabinets, 'cabinets');
    if (cabinets.length > 50) fail('INVALID_COMMAND', 'The limit is 50 cabinets.');
    state.cabinets = cabinets.map((raw) => ({
      id: requireId(raw?.id, 'Cabinet id'),
      name: requireName(raw.name, 'Cabinet name'),
      onStream: optionalBoolean(raw.onStream, false, 'onStream'),
    }));
    requireNoDuplicates(state.cabinets.map((c) => c.id), 'Cabinet ids');
  },

  addEntrant(state, command) {
    requireNothingStarted(state);
    insertEntrant(state, command);
    state.seeds.push(command.entrantId);
  },

  /** Changes a name or link. Fields left out stay as they are. */
  updateEntrant(state, command) {
    const entrant = requireEntrant(state, command.entrantId);
    if (command.name !== undefined) entrant.name = requireName(command.name, 'Name');
    setLinks(state, entrant, command);
    entrant.isNewPlayer = !entrant.playerId
      && optionalBoolean(command.isNewPlayer, entrant.isNewPlayer, 'isNewPlayer');
  },

  setCheckedIn(state, { entrantId, checkedIn }) {
    if (typeof checkedIn !== 'boolean') fail('INVALID_COMMAND', 'checkedIn must be true or false.');
    requireEntrant(state, entrantId).checkedIn = checkedIn;
  },

  removeEntrant(state, { entrantId }) {
    requireNothingStarted(state);
    const { startGgId } = requireEntrant(state, entrantId);
    if (startGgId && !state.removedStartGgIds.includes(startGgId)) state.removedStartGgIds.push(startGgId);
    delete state.entrants[entrantId];
    delete state.seeding.ratings[entrantId];
    state.seeds = state.seeds.filter((id) => id !== entrantId);
    state.seeding.movedIds = state.seeding.movedIds.filter((id) => id !== entrantId);
  },

  /** Replaces the whole order, for example from ratings. `movedIds` are placements made by hand. */
  setSeeds(state, { entrantIds, source = 'signup', fetchedAt = null, ratings = {}, movedIds = [] }) {
    requireNothingStarted(state);
    if (!sameMembers(requireArray(entrantIds, 'entrantIds'), state.seeds)) {
      fail('INVALID_COMMAND', 'The seeds must list every entrant exactly once.');
    }
    if (!['signup', 'ratings'].includes(source)) fail('INVALID_COMMAND', `Unknown seed source "${source}".`);
    if (fetchedAt !== null && (typeof fetchedAt !== 'string' || Number.isNaN(Date.parse(fetchedAt)))) {
      fail('INVALID_COMMAND', 'fetchedAt must be a time.');
    }
    for (const [entrantId, rating] of Object.entries(ratings)) {
      requireEntrant(state, entrantId);
      if (!Number.isFinite(rating)) fail('INVALID_COMMAND', 'Ratings must be numbers.');
    }
    requireArray(movedIds, 'movedIds').forEach((id) => requireEntrant(state, id));
    requireNoDuplicates(movedIds, 'movedIds');
    state.seeds = [...entrantIds];
    state.seeding = { source, fetchedAt, ratings, movedIds };
  },

  /** Moves one entrant to a seed number and marks them as placed by hand. */
  moveSeed(state, { entrantId, seed }) {
    requireNothingStarted(state);
    requireEntrant(state, entrantId);
    if (!Number.isInteger(seed) || seed < 1 || seed > state.seeds.length) {
      fail('INVALID_COMMAND', `The seed must be from 1 to ${state.seeds.length}.`);
    }
    state.seeds = state.seeds.filter((id) => id !== entrantId);
    state.seeds.splice(seed - 1, 0, entrantId);
    if (!state.seeding.movedIds.includes(entrantId)) state.seeding.movedIds.push(entrantId);
  },

  setPhases(state, { phases }) {
    requireNothingStarted(state);
    requireArray(phases, 'phases');
    const parsed = phases.map((raw, i) => parsePhase(raw, i === phases.length - 1));
    requireNoDuplicates(parsed.map((p) => p.id), 'Phase ids');
    state.phases = parsed;
  },

  startPhase(state, { phaseId, tiebreakWinnerIds }) {
    const phase = requirePhase(state, phaseId);
    if (phase.bracket) fail('PHASE_STARTED', `${phase.name} has already started.`);
    const seeds = qualifiers(state, state.phases.indexOf(phase), tiebreakWinnerIds);
    if (seeds.length < 2) fail('NOT_ENOUGH_ENTRANTS', 'A phase needs at least 2 players.');

    const { size, matches } = buildBracket(phase.format, seeds.length, phase);
    const lastRounds = {};
    for (const m of matches) lastRounds[m.key[0]] = Math.max(lastRounds[m.key[0]] || 0, m.round);
    phase.seeds = seeds;
    phase.bracket = {
      size,
      matches: matches.map((m) => ({ ...m, rules: rulesForRound(phase, m, lastRounds) })),
    };
    phase.records = {};
  },

  resetPhase(state, { phaseId }, resets) {
    const phase = requireStartedPhase(state, phaseId);
    for (const [matchKey, record] of Object.entries(phase.records)) {
      if (!isAutomatic(record)) resets.matches.push({ phaseId, matchKey });
    }
    clearPhase(phase);
  },

  /** Fills an unused bye in the first phase, as the lowest seed that still fits. */
  addLateEntrant(state, command) {
    const { entrantId } = command;
    const phase = requireStartedPhase(state, command.phaseId);
    if (phase !== state.phases[0]) fail('INVALID_COMMAND', 'Late entrants can only join the first phase.');
    insertEntrant(state, command);
    state.seeds.push(entrantId);

    const original = phase.seeds;
    for (let slot = phase.bracket.size - 1; slot >= 0; slot--) {
      if (original[slot] != null) continue;
      phase.seeds = Array.from({ length: Math.max(original.length, slot + 1) }, (_, i) => original[i] ?? null);
      phase.seeds[slot] = entrantId;
      if (staleRecords(phase).length === 0) return;
    }
    fail('NO_OPEN_BYE', 'Every bye has been used, so nobody can be added to this bracket.');
  },

  /** Starts a draw, or replaces it. The charts were picked at random by the caller. */
  drawSongs(state, command) {
    const { phase, match } = requireUnscoredMatch(state, command);
    const { rules } = match;
    if (rules.songPicking !== 'draw') fail('INVALID_COMMAND', 'Players pick the songs in this round.');
    const charts = requireArray(command.songs, 'songs').map((song) => parseSong(song, rules));
    if (charts.length !== rules.drawCount) fail('INVALID_COMMAND', `This round draws ${rules.drawCount} charts.`);
    requireDistinctSongs(charts);

    const record = recordFor(phase, match);
    record.draft = { charts, actions: [], redraws: record.draft ? record.draft.redraws + 1 : 0 };
    finishDraft(record, match);
  },

  /**
   * One protect, veto or pocket pick. `song` is a drawn song's `{ id }`, a pocket pick's
   * `{ id, chart }`, or null when the player passes.
   */
  songAction(state, command) {
    const { phase, match } = requireUnscoredMatch(state, command);
    const { action, entrantId } = command;
    const record = getOwn(phase.records, match.key);
    if (!record?.draft) fail('INVALID_COMMAND', 'Draw the songs first.');
    const { draft } = record;
    const next = nextAction(draft, match.players, match.rules);
    if (next?.action !== action) fail('NOT_YOUR_TURN', 'That is not the next step.');
    if (!(getOwn(next.left, entrantId) > 0)) fail('NOT_YOUR_TURN', 'That player has none left.');

    let song = command.song;
    if (song === undefined) fail('INVALID_COMMAND', 'song is required.');
    if (song !== null && action === 'pocketPick') {
      song = parseSong(song, match.rules);
      requireDistinctSongs([...draft.charts, ...draft.actions.filter((a) => a.action === action && a.song).map((a) => a.song), song]);
    } else if (song !== null) {
      const { id } = song;
      if (!draft.charts.some((s) => s.id === id)) fail('NOT_FOUND', `No drawn song "${id}".`);
      if (songsOf(draft, 'protect').includes(id)) fail('INVALID_COMMAND', 'That song is protected.');
      if (songsOf(draft, 'veto').includes(id)) fail('INVALID_COMMAND', 'That song is vetoed.');
      song = { id };
    }
    draft.actions.push({ action, entrantId, song });
    finishDraft(record, match);
  },

  /** Takes back the last protect, veto or pocket pick. */
  undoSongAction(state, command) {
    const { phase, match } = requireUnscoredMatch(state, command);
    const record = getOwn(phase.records, match.key);
    if (!record?.draft?.actions.length) fail('INVALID_COMMAND', 'There is nothing to undo.');
    record.draft.actions.pop();
    finishDraft(record, match);
  },

  /** Sets the songs by hand, replacing any draw and any song not yet scored. */
  setSongs(state, command) {
    const { phase, match } = requireOpenMatch(state, command);
    const songs = requireArray(command.songs, 'songs').map((song) => parseSong(song, match.rules));
    if (songs.length > match.rules.bestOf) fail('TOO_MANY_SONGS', `This match has at most ${match.rules.bestOf} songs.`);

    const record = recordFor(phase, match);
    const tiebreakers = record.songs.filter((s) => s.tiebreaker);
    if (tiebreakers.length) fail('TIEBREAKER_STARTED', 'The match has already gone to a tiebreaker.');
    for (const old of record.songs.filter((s) => Object.keys(s.scores).length)) {
      if (!songs.some((s) => s.id === old.id)) {
        fail('SONG_HAS_SCORES', 'A song with scores cannot be removed.', { songId: old.id });
      }
    }
    requireDistinctSongs(songs);
    record.draft = null;
    record.songs = songs.map((song) => {
      const old = record.songs.find((s) => s.id === song.id);
      return old && Object.keys(old.scores).length ? old : { ...song, tiebreaker: false, scores: {} };
    });
  },

  addTiebreaker(state, command) {
    const { phase, match } = requireOpenMatch(state, command);
    if (!match.tally.needsTiebreaker) fail('NO_TIEBREAKER_NEEDED', 'This match is not tied after its last song.');
    const song = parseSong(command.song, match.rules);
    const record = recordFor(phase, match);
    requireDistinctSongs([...record.songs, song]);
    record.songs.push({ ...song, tiebreaker: true, scores: {} });
  },

  /** Enters, corrects, or (with null) clears scores for one song. */
  setScores(state, command) {
    const { phase, match } = requireOpenMatch(state, command);
    const record = recordFor(phase, match);
    const song = record.songs.find((s) => s.id === command.songId);
    if (!song) fail('NOT_FOUND', `No song "${command.songId}" in this match.`);
    if (match.tally.winnerId && Object.keys(song.scores).length === 0) {
      fail('MATCH_DECIDED', 'The match is already decided, so no more songs are played.');
    }
    if (!command.scores || typeof command.scores !== 'object') fail('INVALID_COMMAND', 'scores is required.');
    for (const [entrantId, score] of Object.entries(command.scores)) {
      if (!match.players.includes(entrantId)) fail('INVALID_COMMAND', `"${entrantId}" is not in this match.`);
      if (score === null) {
        delete song.scores[entrantId];
      } else if (Number.isInteger(score) && score >= 0 && score <= MAX_SCORE) {
        song.scores[entrantId] = score;
      } else {
        fail('INVALID_COMMAND', `A score must be a whole number from 0 to ${MAX_SCORE}.`);
      }
    }
  },

  confirmResult(state, command) {
    const { phase, match } = requireOpenMatch(state, command);
    const { winnerId } = match.tally;
    if (!winnerId) fail('MATCH_NOT_DECIDED', 'This match does not have a winner yet.');
    recordFor(phase, match).result = { kind: 'played', winnerId };
  },

  /** One player forfeits this match only. In double elimination they still drop to losers. */
  walkover(state, command) {
    const { phase, match } = requireOpenMatch(state, command);
    if (!match.players.includes(command.loserId)) {
      fail('INVALID_COMMAND', `"${command.loserId}" is not in this match.`);
    }
    const winnerId = match.players.find((id) => id !== command.loserId);
    const record = recordFor(phase, match);
    record.draft = null;
    record.songs = [];
    record.result = { kind: 'walkover', winnerId };
  },

  /** Clears a confirmed result but keeps its scores, so they can be corrected. */
  reopenMatch(state, command) {
    const { phase, match } = findMatch(state, command);
    const record = getOwn(phase.records, match.key);
    if (!record?.result || isAutomatic(record)) fail('MATCH_NOT_CONFIRMED', 'This match has no confirmed result to reopen.');
    record.result = null;
  },

  /** Removes a player from the rest of the tournament. Results so far stand. */
  disqualifyEntrant(state, { entrantId }) {
    const entrant = requireEntrant(state, entrantId);
    if (entrant.disqualified) fail('ALREADY_DISQUALIFIED', `${entrant.name} is already disqualified.`);
    entrant.disqualified = true;
    for (const phase of state.phases) {
      for (const [key, record] of Object.entries(phase.records)) {
        if (!record.result && record.players.includes(entrantId)) delete phase.records[key];
      }
    }
  },

  reinstateEntrant(state, { entrantId }) {
    const entrant = requireEntrant(state, entrantId);
    if (!entrant.disqualified) fail('NOT_DISQUALIFIED', `${entrant.name} is not disqualified.`);
    entrant.disqualified = false;
    for (const phase of state.phases) {
      for (const [key, record] of Object.entries(phase.records)) {
        if (!isAutomatic(record) || !record.players.includes(entrantId)) continue;
        const { kind, winnerId } = record.result;
        if (kind === 'doubleDisqualification' || winnerId !== entrantId) delete phase.records[key];
      }
    }
  },
};

const LINKS = {
  playerId: 'Player',
  smxAccountId: 'SMX account',
  startGgId: 'start.gg entrant',
};

function setLinks(state, entrant, command) {
  for (const [key, label] of Object.entries(LINKS)) {
    if (command[key] === undefined) continue;
    const value = optionalNumber(command[key], `${label} id`);
    const other = value && Object.values(state.entrants).find((e) => e.id !== entrant.id && e[key] === value);
    if (other) fail('ALREADY_LINKED', `${label} is already linked to ${other.name}.`, { entrantId: other.id });
    entrant[key] = value;
  }
}

function insertEntrant(state, command) {
  const { entrantId } = command;
  requireId(entrantId, 'Entrant id');
  // The bracket uses this word for an empty slot.
  if (entrantId === BYE) fail('INVALID_COMMAND', `An entrant id cannot be "${BYE}".`);
  if (getOwn(state.entrants, entrantId)) fail('DUPLICATE_ENTRANT', `Entrant "${entrantId}" already exists.`);
  if (state.seeds.length >= MAX_ENTRANTS) fail('TOO_MANY_ENTRANTS', `The limit is ${MAX_ENTRANTS} entrants.`);
  const entrant = {
    id: entrantId,
    name: requireName(command.name, 'Name'),
    playerId: null,
    smxAccountId: null,
    startGgId: null,
    /** Publishing creates a player for them. */
    isNewPlayer: false,
    checkedIn: false,
    disqualified: false,
  };
  setLinks(state, entrant, command);
  state.entrants[entrantId] = entrant;
}

// ---------- Keeping the state consistent ----------

/** Match keys whose songs or result were entered for players who are no longer in that match. */
function staleRecords(phase) {
  const resolved = resolveMatches(phase);
  return Object.keys(phase.records).filter((key) => {
    const { players } = resolved.get(key);
    return phase.records[key].players.some((id, slot) => id !== players[slot]);
  });
}

/**
 * Records a forfeit for each match that a disqualified player has reached. These are stored rather
 * than worked out later, so that a winner who is disqualified afterwards keeps the earlier win.
 */
function settleForfeits(state, phase) {
  const next = () =>
    [...resolveMatches(phase).values()].find(
      (m) => !m.outcome && !m.players.includes(null)
        && m.players.some((id) => isDisqualified(state, id))
    );
  for (let match = next(); match; match = next()) {
    const remaining = match.players.filter((id) => !isDisqualified(state, id));
    phase.records[match.key] = {
      players: match.players,
      draft: null,
      songs: [],
      // With both out, someone has to fill the next slot; they forfeit there in turn.
      result: remaining.length
        ? { kind: 'disqualification', winnerId: remaining[0] }
        : { kind: 'doubleDisqualification', winnerId: match.players[0] },
    };
  }
}

/**
 * Brings the state back in line after a command: removes matches whose players changed and phases
 * seeded from placements that changed, then records forfeits. Adds what it removed to `resets`.
 */
function settle(before, state, resets) {
  let previousChanged = false;
  state.phases.forEach((phase, i) => {
    const old = before.phases.find((p) => p.id === phase.id);
    if (previousChanged && phase.bracket) {
      clearPhase(phase);
      resets.phaseIds.push(phase.id);
    } else if (phase.bracket) {
      // Removing one record can empty a later match, so repeat until nothing is stale.
      for (let stale = staleRecords(phase); stale.length; stale = staleRecords(phase)) {
        for (const matchKey of stale) {
          if (!isAutomatic(phase.records[matchKey])) resets.matches.push({ phaseId: phase.id, matchKey });
          delete phase.records[matchKey];
        }
      }
      settleForfeits(state, phase);
    }
    if (i < state.phases.length - 1 && old?.bracket) {
      const places = (p) => JSON.stringify(placements(p, resolveMatches(p)));
      previousChanged = places(old) !== places(phase);
    }
  });
}

function resetKeys({ matches = [], phaseIds = [] } = {}) {
  return [...matches.map((m) => `${m?.phaseId}/${m?.matchKey}`), ...phaseIds.map((id) => `phase ${id}`)];
}

/**
 * Applies one command. The given state is never modified.
 *
 * If the command would discard later matches or phases, it fails with RESETS_NOT_CONFIRMED and
 * lists them in `error.details.resets`. Send it again with that list as `command.resets` to go
 * ahead. A list that no longer matches fails again, so nothing unseen is ever discarded.
 *
 * @param {object} state
 * @param {{ type: string }} command
 * @returns {{ ok: true, state: object } | { ok: false, error: { code: string, message: string, details: object } }}
 */
function applyCommand(state, command) {
  try {
    if (state?.version !== STATE_VERSION) fail('UNSUPPORTED_STATE', 'This tournament was saved by a different version.');
    const handler = command && getOwn(COMMANDS, command.type);
    if (!handler) fail('INVALID_COMMAND', `Unknown command "${command?.type}".`);

    const next = structuredClone(state);
    const resets = { matches: [], phaseIds: [] };
    handler(next, structuredClone(command), resets);
    settle(state, next, resets);

    const acknowledged = command.resets;
    if (acknowledged && !(Array.isArray(acknowledged.matches) && Array.isArray(acknowledged.phaseIds))) {
      fail('INVALID_COMMAND', 'resets must have matches and phaseIds.');
    }
    if (!sameMembers(resetKeys(acknowledged), resetKeys(resets))) {
      fail('RESETS_NOT_CONFIRMED', 'This change resets later matches. Confirm which ones first.', { resets });
    }
    return { ok: true, state: next };
  } catch (error) {
    if (!(error instanceof EngineError)) throw error;
    return { ok: false, error: { code: error.code, message: error.message, details: error.details } };
  }
}

// ---------- Reading ----------

/**
 * A phase as it currently stands: every match with its players, tally and result, in playing order.
 * `placements` is null until the phase is complete.
 */
function getPhase(state, phaseId) {
  const phase = state.phases.find((p) => p.id === phaseId);
  if (!phase) return null;
  const resolved = resolveMatches(phase);
  let status = 'notStarted';
  if (phase.bracket) status = isComplete(resolved) ? 'complete' : 'active';
  return {
    id: phase.id,
    name: phase.name,
    format: phase.format,
    status,
    seeds: phase.seeds,
    matches: [...resolved.values()],
    placements: placements(phase, resolved),
  };
}

/**
 * Everyone who played, best first, across all phases: those who reached a later phase rank above
 * those who did not. Null until every phase is complete.
 * @returns {Array<{ entrantId: string, place: number }>|null}
 */
function getStandings(state) {
  const phases = state.phases.map((p) => getPhase(state, p.id));
  if (!phases.length || phases.some((p) => !p.placements)) return null;
  let standings = [];
  for (const { placements: placed } of phases.reverse()) {
    const advanced = new Set(standings.map((s) => s.entrantId));
    const others = placed.filter((p) => !advanced.has(p.entrantId));
    const better = (place) => others.filter((p) => p.place < place).length;
    standings = [
      ...standings,
      // In the last phase nobody has advanced, so its own places stand, including an empty first.
      ...others.map((p) => ({ ...p, place: advanced.size ? advanced.size + better(p.place) + 1 : p.place })),
    ];
  }
  return standings;
}

/** The settings of each phase without its bracket or results, ready for a `setPhases` command. */
function getPhaseConfigs(state) {
  return state.phases.map(({ seeds, bracket, records, advanceCount, ...config }) => ({
    ...config,
    ...(advanceCount === null ? {} : { advanceCount }),
  }));
}

module.exports = { createTournament, applyCommand, getPhase, getStandings, getPhaseConfigs };
