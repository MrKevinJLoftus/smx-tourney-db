/** Stands in for a player in a slot that is known to stay empty. */
export const BYE: 'BYE';

export type Format = 'singleElimination' | 'doubleElimination';
export type Chart = Record<string, unknown>;

export interface Entrant {
  id: string;
  name: string;
  disqualified: boolean;
}

export interface PhaseConfig {
  id: string;
  name: string;
  format: Format;
  /** Odd number of songs. */
  bestOf: number;
  /**
   * Overrides by round: W1, L2, F1 (grand final), F2 (its reset), T1 (third place).
   * W-1 and L-1 count from the last round and take precedence.
   */
  bestOfByRound?: Record<string, number>;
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
  | { type: 'addEntrant'; entrantId: string; name: string }
  | { type: 'renameEntrant'; entrantId: string; name: string }
  | { type: 'removeEntrant'; entrantId: string }
  | { type: 'setSeeds'; entrantIds: string[] }
  | { type: 'setPhases'; phases: PhaseConfig[] }
  | { type: 'startPhase'; phaseId: string; tiebreakWinnerIds?: string[] }
  | { type: 'resetPhase'; phaseId: string }
  | { type: 'addLateEntrant'; phaseId: string; entrantId: string; name: string }
  | ({ type: 'setSongs'; songs: { id: string; chart: Chart }[] } & MatchRef)
  | ({ type: 'addTiebreaker'; song: { id: string; chart: Chart } } & MatchRef)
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
  entrants: Record<string, Entrant>;
  /** Entrant ids, best seed first. */
  seeds: string[];
  phases: (PhaseConfig & Record<string, unknown>)[];
}

export type ErrorCode =
  | 'ALREADY_DISQUALIFIED'
  | 'DUPLICATE_ENTRANT'
  | 'INVALID_COMMAND'
  | 'MATCH_COMPLETE'
  | 'MATCH_DECIDED'
  | 'MATCH_NOT_CONFIRMED'
  | 'MATCH_NOT_DECIDED'
  | 'MATCH_NOT_READY'
  | 'NOT_DISQUALIFIED'
  | 'NOT_ENOUGH_ENTRANTS'
  | 'NOT_FOUND'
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
  details: { resets?: Resets; tiedEntrantIds?: string[]; spots?: number; songId?: string };
}

export type CommandResult = { ok: true; state: TournamentState } | { ok: false; error: EngineFailure };

export interface Song {
  id: string;
  chart: Chart;
  tiebreaker: boolean;
  scores: Record<string, number>;
}

export type SlotSource =
  | { type: 'seed'; seed: number }
  | { type: 'winner' | 'loser'; matchKey: string };

export interface Match {
  key: string;
  phaseId: string;
  bracket: 'winners' | 'losers' | 'final' | 'third';
  round: number;
  bestOf: number;
  sources: SlotSource[];
  /** Two slots: an entrant id, BYE, or null while undecided. */
  players: (string | null)[];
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

export function createTournament(): TournamentState;
export function applyCommand(state: TournamentState, command: Command): CommandResult;
export function getPhase(state: TournamentState, phaseId: string): Phase | null;
export function drawCharts<T>(pool: readonly T[], count: number, random?: () => number): T[];
