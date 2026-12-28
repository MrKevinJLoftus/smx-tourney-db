import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, Validators } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Entrant, getPhase, getStandings } from 'tourney-engine';
import { AuthService } from '../../../services/auth.service';
import { MessageService } from '../../../services/message.service';
import { TournamentApprovalsService } from '../../../services/tournament-approvals.service';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SharedModule } from '../../../shared/shared.module';
import { EntrantLinker } from '../data/entrant-linker';
import { SubmissionService } from '../data/submission.service';
import { TournamentSession } from '../data/tournament-session';
import { OutOfDateError } from '../data/tournament-store';

const RATINGS_FAILED = 'The player ratings could not be updated. Refresh them in the admin panel.';

/** Checks the results, then submits and publishes them. The organizer and the admin see the same page. */
@Component({
  selector: 'app-results-stage',
  imports: [SharedModule, RouterModule],
  templateUrl: './results-stage.component.html',
  styleUrls: ['../runner.scss'],
})
export class ResultsStageComponent {
  readonly session = inject(TournamentSession);
  readonly linker = inject(EntrantLinker);
  private readonly submissions = inject(SubmissionService);
  private readonly approvals = inject(TournamentApprovalsService);
  private readonly messageService = inject(MessageService);
  private readonly dialog = inject(MatDialog);

  readonly isAdmin = inject(AuthService).getIsAdmin();
  readonly isBusy = signal(false);
  readonly error = signal('');
  readonly note = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(500)] });

  readonly standings = computed(() => {
    const state = this.session.state();
    const places = state && getStandings(state);
    return places?.map(({ entrantId, place }) => ({ place, entrant: state!.entrants[entrantId] })) ?? null;
  });
  readonly unlinked = computed(() => (this.standings() ?? []).map((s) => s.entrant).filter((e) => !e.playerId && !e.isNewPlayer));
  /** Unlinked players without a namesake on the site, who are most likely new. */
  readonly likelyNew = computed(() => this.unlinked().filter((e) => !this.linker.matchesFor(e).length));
  readonly unfinished = computed(() => {
    const state = this.session.state();
    return (state?.phases ?? []).filter((p) => getPhase(state!, p.id)?.status !== 'complete').map((p) => p.name);
  });
  /** Matches decided without playing, which are not published. */
  readonly forfeits = computed(() => {
    const state = this.session.state();
    if (!state) return [];
    return state.phases.flatMap(({ id }) =>
      getPhase(state, id)!.matches
        .filter((m) => m.outcome && !['played', 'bye'].includes(m.outcome.kind))
        .map((m) => ({
          key: `${id}/${m.key}`,
          label: `${m.label}: ${m.players.map((p) => state.entrants[p!].name).join(' vs ')}`,
        })));
  });

  markAsNew(entrants: Entrant[], isNewPlayer: boolean): void {
    void this.session.runOrTell(...entrants.map((e) => ({ type: 'updateEntrant' as const, entrantId: e.id, isNewPlayer })));
  }

  async submit(): Promise<void> {
    await this.perform(async (id) => {
      if (!(await this.session.flush())) throw new Error('Your last changes could not be saved. Check the results before you submit.');
      await this.submissions.submit(id, this.session.revision);
    });
  }

  async withdraw(): Promise<void> {
    await this.perform((id) => this.submissions.withdraw(id));
  }

  async sendBack(): Promise<void> {
    if (!this.note.value.trim()) return;
    const sent = await this.perform((id) => this.submissions.sendBack(id, this.session.revision, this.note.value));
    if (sent) this.note.reset();
  }

  async approve(): Promise<void> {
    await this.perform(async (id) => {
      const { ratingsRebuilt } = await this.submissions.approve(id, this.session.revision);
      this.messageService.show(ratingsRebuilt ? 'The results are published.' : `The results are published. ${RATINGS_FAILED}`);
    });
  }

  async reopen(): Promise<void> {
    const confirmed = await firstValueFrom(
      this.dialog
        .open(ConfirmationDialogComponent, {
          data: {
            title: 'Remove the published event?',
            message: 'The event, its matches and their effect on ratings are removed from the site. The tournament stays here and can be edited and submitted again.',
            confirmText: 'Remove and reopen',
          },
        })
        .afterClosed()
    );
    if (!confirmed) return;
    await this.perform(async (id) => {
      const { ratingsRebuilt } = await this.submissions.reopen(id);
      if (!ratingsRebuilt) this.messageService.show(RATINGS_FAILED);
    });
  }

  /** Runs one step, then shows the tournament as it is now. */
  private async perform(step: (id: string) => Promise<void>): Promise<boolean> {
    if (this.isBusy()) return false;
    this.isBusy.set(true);
    this.error.set('');
    try {
      await step(this.session.id);
      await this.session.reload();
      return true;
    } catch (error) {
      this.error.set((error as Error).message);
      if (error instanceof OutOfDateError) await this.session.reload();
      return false;
    } finally {
      this.isBusy.set(false);
      this.approvals.refresh();
    }
  }
}
