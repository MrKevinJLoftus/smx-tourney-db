import { Component, HostListener, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { SharedModule } from '../../../shared/shared.module';
import { BracketStageComponent } from '../bracket-stage/bracket-stage.component';
import { TournamentSession } from '../data/tournament-session';
import { EntrantLinker } from '../data/entrant-linker';
import { EntrantsStageComponent } from '../entrants-stage/entrants-stage.component';
import { FeatureGuideDialogComponent } from '../feature-guide/feature-guide-dialog.component';
import { STAGES } from '../feature-guide/features';
import { ResultsStageComponent } from '../results-stage/results-stage.component';
import { SeedingStageComponent } from '../seeding-stage/seeding-stage.component';
import { SetupStageComponent } from '../setup-stage/setup-stage.component';

@Component({
  selector: 'app-runner-page',
  imports: [
    SharedModule, RouterModule, SetupStageComponent, EntrantsStageComponent, SeedingStageComponent, BracketStageComponent,
    ResultsStageComponent,
  ],
  providers: [TournamentSession, EntrantLinker],
  templateUrl: './runner-page.component.html',
  styleUrls: ['../runner.scss', './runner-page.component.scss'],
})
export class RunnerPageComponent {
  readonly session = inject(TournamentSession);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  readonly stages = STAGES;
  private readonly query = toSignal(this.route.queryParamMap);
  readonly stage = computed(() => STAGES.find((s) => s.id === this.query()?.get('stage'))?.id ?? 'setup');

  constructor() {
    void this.session.open(this.route.snapshot.paramMap.get('tournamentId') ?? '');
  }

  openGuide(): void {
    this.dialog.open(FeatureGuideDialogComponent, { data: { stage: this.stage() } });
  }

  @HostListener('window:online')
  onOnline(): void {
    void this.session.flush();
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.session.unsaved().length) event.preventDefault();
  }
}
