import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Seeding } from 'tourney-engine';
import { SeedService } from '../../../services/seed.service';
import { MessageService } from '../../../services/message.service';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SharedModule } from '../../../shared/shared.module';
import { request } from '../data/server-tournament-store';
import { TournamentSession } from '../data/tournament-session';
import { keepPlaced } from './seed-order';

@Component({
  selector: 'app-seeding-stage',
  imports: [SharedModule, CdkDropList, CdkDrag, CdkDragHandle],
  templateUrl: './seeding-stage.component.html',
  styleUrls: ['../runner.scss'],
})
export class SeedingStageComponent {
  readonly session = inject(TournamentSession);
  private readonly seedService = inject(SeedService);
  private readonly messageService = inject(MessageService);
  private readonly dialog = inject(MatDialog);

  readonly isLoading = signal(false);
  readonly seeding = computed(() => this.session.state()?.seeding);
  readonly rows = computed(() => {
    const state = this.session.state();
    if (!state) return [];
    const { ratings, movedIds } = state.seeding;
    return state.seeds.map((id) => ({
      entrant: state.entrants[id],
      rating: ratings[id] as number | undefined,
      isMoved: movedIds.includes(id),
    }));
  });

  drop(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex !== event.currentIndex) this.move(this.rows()[event.previousIndex].entrant.id, event.currentIndex + 1);
  }

  /** A seed number typed out of range moves the entrant to the nearest end. */
  type(entrantId: string, currentSeed: number, input: HTMLInputElement): void {
    const seed = Math.min(Math.max(Math.round(input.valueAsNumber), 1), this.rows().length);
    if (!Number.isFinite(seed) || seed === currentSeed) input.value = String(currentSeed);
    else this.move(entrantId, seed);
  }

  async seedFromRatings(): Promise<void> {
    const state = this.session.state();
    if (!state || this.isLoading()) return;
    const linked = Object.values(state.entrants).filter((e) => e.playerId);
    if (!linked.length) {
      this.messageService.show('Link entrants to players first. Only linked players have ratings.');
      return;
    }
    this.isLoading.set(true);
    try {
      const { seeding } = await request(this.seedService.generateSeeding(linked.map((e) => e.playerId!)));
      const byPlayer = new Map(linked.map((e) => [e.playerId, e.id]));
      const rated = seeding.filter((s) => s.matchesCounted > 0).map((s) => ({ id: byPlayer.get(s.player.id)!, rating: s.rating }));
      const ratedIds = new Set(rated.map((r) => r.id));
      await this.reorder([...rated.map((r) => r.id), ...Object.keys(state.entrants).filter((id) => !ratedIds.has(id))], {
        source: 'ratings',
        fetchedAt: new Date().toISOString(),
        ratings: Object.fromEntries(rated.map((r) => [r.id, r.rating])),
      });
    } catch (error) {
      this.messageService.show((error as Error).message);
    } finally {
      this.isLoading.set(false);
    }
  }

  async useSignupOrder(): Promise<void> {
    await this.reorder(Object.keys(this.session.state()?.entrants ?? {}), { source: 'signup', fetchedAt: null, ratings: {} });
  }

  private move(entrantId: string, seed: number): void {
    void this.session.runOrTell({ type: 'moveSeed', entrantId, seed });
  }

  private async reorder(order: string[], seeding: Omit<Seeding, 'movedIds'>): Promise<void> {
    let movedIds = this.seeding()?.movedIds ?? [];
    if (movedIds.length) {
      const keep: boolean | undefined = await firstValueFrom(
        this.dialog
          .open(ConfirmationDialogComponent, {
            data: {
              title: 'Keep your changes?',
              message: `You placed ${movedIds.length} by hand. They can keep their seed numbers while everyone else is reordered.`,
              confirmText: 'Keep them',
              cancelText: 'Replace them',
            },
          })
          .afterClosed()
      );
      if (keep === undefined) return;
      if (keep) order = keepPlaced(order, this.session.state()!.seeds, movedIds);
      else movedIds = [];
    }
    await this.session.runOrTell({ type: 'setSeeds', entrantIds: order, ...seeding, movedIds });
  }
}
