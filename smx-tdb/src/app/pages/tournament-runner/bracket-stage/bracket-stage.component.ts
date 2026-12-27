import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { BYE, Match, SlotSource, applyCommand, getPhase } from 'tourney-engine';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SharedModule } from '../../../shared/shared.module';
import { TournamentSession } from '../data/tournament-session';
import { MatchScreenComponent } from '../match-screen/match-screen.component';
import { TieDialogComponent, TieDialogData } from './tie-dialog.component';

interface Round {
  key: string;
  label: string;
  bestOf: number;
  matches: Match[];
}

@Component({
  selector: 'app-bracket-stage',
  imports: [SharedModule, RouterModule, MatchScreenComponent],
  templateUrl: './bracket-stage.component.html',
  styleUrls: ['../runner.scss', './bracket-stage.component.scss'],
})
export class BracketStageComponent {
  readonly session = inject(TournamentSession);
  private readonly dialog = inject(MatDialog);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  /** The match that is open, from `match=phase/key` in the address. */
  readonly openMatch = computed(() => {
    const [phaseId, matchKey] = this.query()?.get('match')?.split('/') ?? [];
    return phaseId && matchKey ? { phaseId, matchKey } : null;
  });

  readonly entrantCount = computed(() => this.session.state()?.seeds.length ?? 0);
  readonly absentCount = computed(
    () => Object.values(this.session.state()?.entrants ?? {}).filter((e) => !e.checkedIn).length
  );

  readonly phases = computed(() => {
    const state = this.session.state();
    if (!state) return [];
    return state.phases.map(({ id }, i) => {
      const phase = getPhase(state, id)!;
      const previous = i > 0 ? getPhase(state, state.phases[i - 1].id) : null;
      return { ...phase, waitsFor: previous && previous.status !== 'complete' ? previous.name : null, rounds: this.roundsOf(phase) };
    });
  });

  async start(phaseId: string): Promise<void> {
    const state = this.session.state();
    if (!state) return;
    const command = { type: 'startPhase' as const, phaseId };
    const result = applyCommand(state, command);
    if (result.ok || result.error.code !== 'TIE_AT_CUTOFF') {
      await this.session.runOrTell(command);
      return;
    }
    const { tiedEntrantIds = [], spots = 0 } = result.error.details;
    const tiebreakWinnerIds = await firstValueFrom(
      this.dialog
        .open<TieDialogComponent, TieDialogData, string[]>(TieDialogComponent, {
          data: { tied: tiedEntrantIds.map((id) => state.entrants[id]), spots },
        })
        .afterClosed()
    );
    if (tiebreakWinnerIds) await this.session.runOrTell({ ...command, tiebreakWinnerIds });
  }

  /** A match between two players, as opposed to a bye or one still waiting for a player. */
  isPlayable(match: Match): boolean {
    return match.players.every((id) => id && id !== BYE);
  }

  statusLabel(match: Match): string {
    switch (match.status) {
      case 'inProgress': return 'Playing';
      case 'awaitingConfirmation': return 'Confirm result';
      case 'complete': return match.outcome?.kind === 'played' ? '' : 'Forfeit';
      default: return '';
    }
  }

  async undo(phaseId: string, name: string): Promise<void> {
    const confirmed = await firstValueFrom(
      this.dialog
        .open(ConfirmationDialogComponent, {
          data: {
            title: `Undo the ${name} bracket?`,
            message: 'You can then change entrants, seeds and format, and generate it again.',
            confirmText: 'Undo bracket',
          },
        })
        .afterClosed()
    );
    if (confirmed) await this.session.runOrTell({ type: 'resetPhase', phaseId });
  }

  /** A player's name, or where the player will come from. */
  slotLabel(match: Match, slot: number): string {
    const id = match.players[slot];
    if (id === BYE) return 'Bye';
    if (id) return this.session.state()?.entrants[id]?.name ?? id;
    return this.sourceLabel(match.sources[slot]);
  }

  private sourceLabel(source: SlotSource): string {
    if (source.type === 'seed') return `Seed ${source.seed}`;
    return `${source.type === 'winner' ? 'Winner' : 'Loser'} of ${source.matchKey}`;
  }

  private roundsOf(phase: NonNullable<ReturnType<typeof getPhase>>): Round[] {
    const rounds = new Map<string, Round>();
    for (const match of phase.matches) {
      const key = `${match.bracket}-${match.round}`;
      if (!rounds.has(key)) {
        rounds.set(key, { key, label: match.label, bestOf: match.rules.bestOf, matches: [] });
      }
      rounds.get(key)!.matches.push(match);
    }
    return [...rounds.values()];
  }
}
