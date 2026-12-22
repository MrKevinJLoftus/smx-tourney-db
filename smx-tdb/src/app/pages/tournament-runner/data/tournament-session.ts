import { Injectable, OnDestroy, computed, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Command, Resets, TournamentState, applyCommand } from 'tourney-engine';
import { MessageService } from '../../../services/message.service';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { newId } from './ids';
import { OutOfDateError, SentCommand, TournamentStore } from './tournament-store';

const RETRY_MS = 10_000;

/**
 * The open tournament. Changes show at once and are saved in the background, in order. If saving
 * fails they are kept and tried again.
 */
@Injectable()
export class TournamentSession implements OnDestroy {
  readonly state = signal<TournamentState | null>(null);
  readonly loadError = signal('');
  readonly saveError = signal('');
  readonly unsaved = signal<SentCommand[]>([]);
  /** Entrants, seeds and phases can't change while a bracket exists. */
  readonly isStarted = computed(() => !!this.state()?.phases.some((phase) => phase['bracket']));

  private id = '';
  private revision = 0;
  private isSaving = false;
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
      const loaded = await this.store.load(this.id);
      this.revision = loaded.revision;
      this.unsaved.set([]);
      this.saveError.set('');
      this.loadError.set('');
      this.state.set(loaded.state);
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

  async flush(): Promise<void> {
    if (this.isSaving) return;
    this.isSaving = true;
    clearTimeout(this.retryTimer);
    try {
      while (this.unsaved().length) {
        const batch = this.unsaved();
        this.revision = await this.store.save(this.id, this.revision, batch);
        this.unsaved.update((list) => list.slice(batch.length));
        this.saveError.set('');
      }
    } catch (error) {
      if (error instanceof OutOfDateError) {
        await this.reload();
        this.messageService.show(`${error.message} The latest version was loaded, without your last change.`);
      } else {
        this.saveError.set((error as Error).message);
        if (!this.isClosed) this.retryTimer = setTimeout(() => void this.flush(), RETRY_MS);
      }
    } finally {
      this.isSaving = false;
    }
  }

  private async confirmResets({ matches, phaseIds }: Resets): Promise<boolean> {
    const phaseName = (id: string) => this.state()?.phases.find((p) => p.id === id)?.name ?? id;
    const parts = [
      ...matches.map((m) => `${phaseName(m.phaseId)} ${m.matchKey}`),
      ...phaseIds.map((id) => `all of ${phaseName(id)}`),
    ];
    const ref = this.dialog.open(ConfirmationDialogComponent, {
      data: {
        title: 'Discard later results?',
        message: `This erases: ${parts.join(', ')}.`,
        confirmText: 'Discard and continue',
      },
    });
    return (await firstValueFrom(ref.afterClosed())) === true;
  }
}
