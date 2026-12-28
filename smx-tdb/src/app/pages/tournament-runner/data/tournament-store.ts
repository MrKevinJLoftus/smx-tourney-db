import { Command, TournamentState } from 'tourney-engine';

export interface TournamentSummary {
  id: string;
  name: string;
  date: string | null;
  /** Submitted and published tournaments can't be changed. */
  status: 'draft' | 'running' | 'submitted' | 'published';
  owner: string | null;
  updatedAt: string;
  submittedAt: string | null;
  /** Why an admin sent the results back. */
  reviewNote: string | null;
  /** The event it was published as. */
  eventId: number | null;
}

export interface LoadedTournament extends TournamentSummary {
  revision: number;
  state: TournamentState;
}

/** A change with an id, so that saving it twice has no extra effect. */
export interface SentCommand {
  id: string;
  command: Command;
}

/** The saved tournament no longer matches this device's copy, which must be loaded again. */
export class OutOfDateError extends Error {}

/**
 * Where tournaments are kept. The pages use only this, so they work the same whether that is the
 * server or, for a demo, the browser. Errors carry a message that can be shown.
 */
export abstract class TournamentStore {
  abstract list(): Promise<TournamentSummary[]>;
  /** @returns the new tournament's id */
  abstract create(name: string): Promise<string>;
  abstract load(id: string): Promise<LoadedTournament>;
  abstract remove(id: string): Promise<void>;
  /**
   * Saves changes made on top of `baseRevision`, all or nothing.
   * @returns the new revision
   * @throws OutOfDateError
   */
  abstract save(id: string, baseRevision: number, commands: SentCommand[]): Promise<number>;
}
