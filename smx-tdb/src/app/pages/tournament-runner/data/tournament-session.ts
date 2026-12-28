import { Injectable, OnDestroy, computed, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Command, Resets, TournamentState, applyCommand, getPhase } from 'tourney-engine';
import { MessageService } from '../../../services/message.service';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { newId } from './ids';
import { OutOfDateError, SentCommand, TournamentStore, TournamentSummary } from './tournament-store';

const RETRY_MS = 10_000;

/**
 * The open tournament. Changes show at once and are saved in the background, in order. If saving
 * fails they are kept and tried again.
 */
@Injectable()
export class TournamentSession implements OnDestroy {
  readonly state = signal<TournamentState | null>(null);
  readonly info = signal<TournamentSummary | null>(null);
  /** Results that were submitted or published can't be changed. */
  readonly isLocked = computed(() => ['submitted', 'published'].includes(this.info()?.status ?? ''));
  readonly loadError = signal('');
  readonly saveError = signal('');
  readonly unsaved = signal<SentCommand[]>([]);
  /** Entrants, seeds and phases can't change while a bracket exists. */
  readonly isStarted = computed(() => !!this.state()?.phases.some((phase) => phase['bracket']));

  id = '';
  revision = 0;
  private saving: Promise<boolean> | null = null;
  private isClosed = false;
  private retryTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private store: TournamentStore,
    private messageService: MessageService,
    private dialog: MatDialog
  ) {}

  ngOnDestroy(): void {
    this.isClosed = true;
    clearTimeout(this.retryTimer);
    // Leaving the page: whatever is still waiting gets one more try.
    if (this.unsaved().length) void this.flush();
  }

  async open(id: string): Promise<void> {
    this.id = id;
    await this.reload();
  }

  async reload(): Promise<void> {
    try {
      const { state: loadedState, revision, ...info } = await this.store.load(this.id);
      this.revision = revision;
      this.info.set(info);
      this.unsaved.set([]);
      this.saveError.set('');
      this.loadError.set('');
      this.state.set(loadedState);
    } catch (error) {
      this.loadError.set((error as Error).message);
    }
  }

  /**
   * Makes changes, all or nothing. If one would discard later matches, asks first.
   * @returns an error message, or '' when the changes were made
   */
  async run(...commands: Command[]): Promise<string> {
    let state = this.state();
    if (!state) return 'The tournament is not loaded.';
    if (this.isLocked()) return 'The results were submitted, so nothing can be changed.';
    const start = state;
    const accepted: Command[] = [];
    for (let command of commands) {
      let result = applyCommand(state, command);
      if (!result.ok && result.error.code === 'RESETS_NOT_CONFIRMED') {
        const resets = result.error.details.resets as Resets;
        if (!(await this.confirmResets(resets))) return 'Nothing was changed.';
        command = { ...command, resets };
        result = applyCommand(state, command);
      }
      if (!result.ok) return result.error.message;
      state = result.state;
      accepted.push(command);
    }
    if (this.state() !== start) return 'The tournament changed while you were deciding. Try again.';
    if (accepted.length) {
      this.state.set(state);
      this.unsaved.update((list) => [...list, ...accepted.map((command) => ({ id: newId(), command }))]);
      void this.flush();
    }
    return '';
  }

  /** Like `run`, but shows any error as a message. */
  async runOrTell(...commands: Command[]): Promise<boolean> {
    const error = await this.run(...commands);
    if (error) this.messageService.show(error);
    return !error;
  }

  /**
   * Saves waiting changes, joining a save that is already running.
   * @returns whether everything was saved. False too when changes were dropped for a newer version.
   */
  flush(): Promise<boolean> {
    this.saving ??= this.saveAll().finally(() => (this.saving = null));
    return this.saving;
  }

  /** Disqualifies a player after asking. */
  async disqualify(entrantId: string): Promise<void> {
    const confirmed = await this.confirm(
      `Disqualify ${this.state()?.entrants[entrantId]?.name} from the tournament?`,
      'They forfeit every match without a confirmed result, and any songs and scores in those are erased. Confirmed results stand. You can reinstate them under Entrants, but the erased scores do not come back.',
      'Disqualify'
    );
    if (confirmed) await this.runOrTell({ type: 'disqualifyEntrant', entrantId });
  }

  private async saveAll(): Promise<boolean> {
    clearTimeout(this.retryTimer);
    try {
      while (this.unsaved().length) {
        const batch = this.unsaved();
        this.revision = await this.store.save(this.id, this.revision, batch);
        this.unsaved.update((list) => list.slice(batch.length));
        this.saveError.set('');
      }
      return true;
    } catch (error) {
      if (error instanceof OutOfDateError) {
        await this.reload();
        this.messageService.show(`${error.message} The latest version was loaded, without your last change.`);
      } else {
        this.saveError.set((error as Error).message);
        if (!this.isClosed) this.retryTimer = setTimeout(() => void this.flush(), RETRY_MS);
      }
      return false;
    }
  }

  private async confirmResets({ matches, phaseIds }: Resets): Promise<boolean> {
    const state = this.state()!;
    const matchName = (phaseId: string, matchKey: string) => {
      const match = getPhase(state, phaseId)?.matches.find((m) => m.key === matchKey);
      const names = match?.players.map((id) => state.entrants[id ?? '']?.name ?? '?').join(' vs ');
      return `${match?.label} ${matchKey} (${names})`;
    };
    const parts = [
      ...matches.map((m) => matchName(m.phaseId, m.matchKey)),
      ...phaseIds.map((id) => `all of ${state.phases.find((p) => p.id === id)?.name}`),
    ];
    return this.confirm('Discard later results?', `This erases: ${parts.join(', ')}.`, 'Discard and continue');
  }

  private async confirm(title: string, message: string, confirmText: string): Promise<boolean> {
    const ref = this.dialog.open(ConfirmationDialogComponent, { data: { title, message, confirmText } });
    return (await firstValueFrom(ref.afterClosed())) === true;
  }
}
