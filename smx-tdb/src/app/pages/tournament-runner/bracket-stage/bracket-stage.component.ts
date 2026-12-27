import { Component, computed, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { BYE, Match, SlotSource, getPhase } from 'tourney-engine';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SharedModule } from '../../../shared/shared.module';
import { roundLabel } from '../data/rounds';
import { TournamentSession } from '../data/tournament-session';

interface Round {
  key: string;
  label: string;
  bestOf: number;
  matches: Match[];
}

@Component({
  selector: 'app-bracket-stage',
  imports: [SharedModule, RouterModule],
  templateUrl: './bracket-stage.component.html',
  styleUrls: ['../runner.scss', './bracket-stage.component.scss'],
})
export class BracketStageComponent {
  readonly session = inject(TournamentSession);
  private readonly dialog = inject(MatDialog);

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

  start(phaseId: string): void {
    void this.session.runOrTell({ type: 'startPhase', phaseId });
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
    const last: Record<string, number> = {};
    for (const m of phase.matches) last[m.bracket] = Math.max(last[m.bracket] ?? 0, m.round);
    const rounds = new Map<string, Round>();
    for (const match of phase.matches) {
      const key = `${match.bracket}-${match.round}`;
      if (!rounds.has(key)) {
        const label = roundLabel(phase.format, match.bracket, match.round, last[match.bracket]);
        rounds.set(key, { key, label, bestOf: match.rules.bestOf, matches: [] });
      }
      rounds.get(key)!.matches.push(match);
    }
    return [...rounds.values()];
  }
}
