/** Stands in for a player in a slot that is known to stay empty. */
export const BYE: 'BYE';

export type Format = 'singleElimination' | 'doubleElimination';

/** One chart of the site's song catalog. */
export interface Chart {
  songId: number;
  chartId: number;
  title: string;
  artist: string;
  /** A difficulty, with "+" for its harder version. */
  mode: string;
  level: number;
}

export type Difficulty = 'Beginner' | 'Easy' | 'Hard' | 'Wild' | 'Dual' | 'Full';
export type SongAction = 'protect' | 'veto' | 'pocketPick';

export const DIFFICULTIES: readonly Difficulty[];
export const SONG_ACTIONS: readonly SongAction[];
export const DEFAULT_RULES: Readonly<Rules>;

export interface Details {
  name: string;
  /** YYYY-MM-DD */
  date: string | null;
  location: string;
  description: string;
}

export interface Cabinet {
  id: string;
  name: string;
  onStream: boolean;
}

/** Ids from outside the tournament. Null when not linked. */
export interface EntrantLinks {
  playerId: number | null;
  smxAccountId: number | null;
  startGgId: number | null;
}

export interface SongPick {
  id: string;
  chart: Chart;
}

export interface Entrant extends EntrantLinks {
  id: string;
  name: string;
  /** Publishing creates a player for them. False once linked. */
  isNewPlayer: boolean;
  checkedIn: boolean;
  disqualified: boolean;
}

export interface Rules {
  /** Odd number of songs. */
  bestOf: number;
  /** `draw`: at random from the pool, then protects and vetoes. `free`: players choose. */
  songPicking: 'draw' | 'free';
  difficulties: Difficulty[];
  levelMin: number;
  levelMax: number;
  drawCount: number;
  /** The next three are per player. */
  protects: number;
  vetoes: number;
  pocketPicks: number;
  actionOrder: SongAction[];
}

export type SeedSource = 'signup' | 'ratings';

export interface Seeding {
  source: SeedSource;
  /** ISO time the source was read. */
  fetchedAt: string | null;
  /** By entrant id. Entrants without one were not ranked by the source. */
  ratings: Record<string, number>;
  /** Entrants placed by hand since. */
  movedIds: string[];
}

export interface PhaseConfig {
  id: string;
  name: string;
  format: Format;
  /** Anything left out uses DEFAULT_RULES. */
  rules?: Partial<Rules>;
  /**
   * Changes by round: W1, L2, F1 (grand final), F2 (its reset), T1 (third place).
   * W-1 and L-1 count from the last round and take precedence.
   */
  roundRules?: Record<string, Partial<Rules>>;
  /** Required on every phase but the last. */
  advanceCount?: number;
  /** Single elimination only. Default false. */
  thirdPlaceMatch?: boolean;
  /** Double elimination only. Default true. */
  grandFinalReset?: boolean;
}

/** Later matches and phases that a command discards. */
export interface Resets {
  matches: { phaseId: string; matchKey: string }[];
  phaseIds: string[];
}

interface MatchRef {
  phaseId: string;
  matchKey: string;
}

export type Command = { resets?: Resets } & (
  | { type: 'setDetails'; details: Partial<Details> & { name: string } }
  | { type: 'setCabinets'; cabinets: Cabinet[] }
  | ({ type: 'addEntrant'; entrantId: string; name: string } & Partial<EntrantLinks>)
  | ({ type: 'updateEntrant'; entrantId: string; name?: string; isNewPlayer?: boolean } & Partial<EntrantLinks>)
  | { type: 'setCheckedIn'; entrantId: string; checkedIn: boolean }
  | { type: 'removeEntrant'; entrantId: string }
  | ({ type: 'setSeeds'; entrantIds: string[] } & Partial<Seeding>)
  | { type: 'moveSeed'; entrantId: string; seed: number }
  | { type: 'setPhases'; phases: PhaseConfig[] }
  | { type: 'startPhase'; phaseId: string; tiebreakWinnerIds?: string[] }
  | { type: 'resetPhase'; phaseId: string }
  | ({ type: 'addLateEntrant'; phaseId: string; entrantId: string; name: string } & Partial<EntrantLinks>)
  | ({ type: 'drawSongs'; songs: SongPick[] } & MatchRef)
  /** `song` is null when the player passes. Only a pocket pick brings its own chart. */
  | ({ type: 'songAction'; action: 'protect' | 'veto'; entrantId: string; song: { id: string } | null } & MatchRef)
  | ({ type: 'songAction'; action: 'pocketPick'; entrantId: string; song: SongPick | null } & MatchRef)
  | ({ type: 'undoSongAction' } & MatchRef)
  | ({ type: 'setSongs'; songs: SongPick[] } & MatchRef)
  | ({ type: 'addTiebreaker'; song: SongPick } & MatchRef)
  | ({ type: 'setScores'; songId: string; scores: Record<string, number | null> } & MatchRef)
  | ({ type: 'confirmResult' } & MatchRef)
  | ({ type: 'walkover'; loserId: string } & MatchRef)
  | ({ type: 'reopenMatch' } & MatchRef)
  | { type: 'disqualifyEntrant'; entrantId: string }
  | { type: 'reinstateEntrant'; entrantId: string }
);

/** Saved as JSON. Read brackets through getPhase rather than from `phases`. */
export interface TournamentState {
  version: number;
  details: Details;
  cabinets: Cabinet[];
  entrants: Record<string, Entrant>;
  /** start.gg entrants removed by hand, which importing again should skip. */
  removedStartGgIds: number[];
  /** Entrant ids, best seed first. */
  seeds: string[];
  seeding: Seeding;
  phases: (PhaseConfig & Record<string, unknown>)[];
}

export type ErrorCode =
  | 'ALREADY_DISQUALIFIED'
  | 'ALREADY_LINKED'
  | 'CHART_NOT_ALLOWED'
  | 'DUPLICATE_ENTRANT'
  | 'DUPLICATE_SONG'
  | 'INVALID_COMMAND'
  | 'MATCH_COMPLETE'
  | 'MATCH_DECIDED'
  | 'MATCH_NOT_CONFIRMED'
  | 'MATCH_NOT_DECIDED'
  | 'MATCH_NOT_READY'
  | 'NOT_DISQUALIFIED'
  | 'NOT_ENOUGH_ENTRANTS'
  | 'NOT_FOUND'
  | 'NOT_YOUR_TURN'
  | 'NO_OPEN_BYE'
  | 'NO_TIEBREAKER_NEEDED'
  | 'PHASE_NOT_COMPLETE'
  | 'PHASE_NOT_STARTED'
  | 'PHASE_STARTED'
  | 'RESETS_NOT_CONFIRMED'
  | 'SONG_HAS_SCORES'
  | 'TIEBREAKER_STARTED'
  | 'TIE_AT_CUTOFF'
  | 'TOO_MANY_ENTRANTS'
  | 'TOO_MANY_SONGS'
  | 'UNSUPPORTED_STATE';

export interface EngineFailure {
  code: ErrorCode;
  message: string;
  details: { resets?: Resets; tiedEntrantIds?: string[]; spots?: number; songId?: string; entrantId?: string };
}

export type CommandResult = { ok: true; state: TournamentState } | { ok: false; error: EngineFailure };

export interface Song {
  id: string;
  chart: Chart;
  tiebreaker: boolean;
  /** By entrant id, without those not entered yet. */
  scores: Partial<Record<string, number>>;
}

export interface Draft {
  charts: (SongPick & { protectedBy: string | null; vetoedBy: string | null })[];
  pocketPicks: (SongPick & { entrantId: string })[];
  /** Protects, vetoes, pocket picks and passes so far. */
  actionCount: number;
  /** The step to take now and how many each player has left. Null once the songs are set. */
  next: { action: SongAction; left: Record<string, number> } | null;
  redraws: number;
}

export type SlotSource =
  | { type: 'seed'; seed: number }
  | { type: 'winner' | 'loser'; matchKey: string };

export interface Match {
  key: string;
  phaseId: string;
  bracket: 'winners' | 'losers' | 'final' | 'third';
  round: number;
  /** Such as "Winners final". */
  label: string;
  rules: Rules;
  sources: SlotSource[];
  /** Two slots: an entrant id, BYE, or null while undecided. */
  players: (string | null)[];
  /** Null when no songs were drawn. */
  draft: Draft | null;
  songs: Song[];
  tally: {
    wins: Record<string, number>;
    ties: number;
    remaining: number;
    winnerId: string | null;
    needsTiebreaker: boolean;
  } | null;
  outcome: {
    winnerId: string;
    loserId: string;
    kind: 'played' | 'walkover' | 'bye' | 'disqualification' | 'doubleDisqualification';
  } | null;
  status: 'pending' | 'ready' | 'inProgress' | 'awaitingConfirmation' | 'complete' | 'notNeeded';
}

export interface Phase {
  id: string;
  name: string;
  format: Format;
  status: 'notStarted' | 'active' | 'complete';
  seeds: (string | null)[] | null;
  matches: Match[];
  /** Best first; players knocked out in the same round share a place. Null until complete. */
  placements: { entrantId: string; place: number }[] | null;
}

export function createTournament(details?: Partial<Details>): TournamentState;
export function applyCommand(state: TournamentState, command: Command): CommandResult;
export function getPhase(state: TournamentState, phaseId: string): Phase | null;
/** Everyone who played, best first, across all phases. Null until every phase is complete. */
export function getStandings(state: TournamentState): { entrantId: string; place: number }[] | null;
/** Rounds that can have their own rules, before the size of the bracket is known. */
export function roundChoices(format: Format, thirdPlaceMatch: boolean): { key: string; label: string }[];
/** Whether a chart can be played under these rules. */
export function isAllowedChart(rules: Rules, chart: Chart): boolean;
/** The settings of each phase without its results, ready for a `setPhases` command. */
export function getPhaseConfigs(state: TournamentState): PhaseConfig[];
export function drawCharts<T>(pool: readonly T[], count: number, random?: () => number): T[];
