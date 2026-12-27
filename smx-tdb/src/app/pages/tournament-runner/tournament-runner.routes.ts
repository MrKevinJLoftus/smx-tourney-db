import { Routes } from '@angular/router';
import { ChartCatalog } from './data/chart-catalog';
import { EntrantLookupService } from './data/entrant-lookup.service';
import { ServerTournamentStore } from './data/server-tournament-store';
import { SubmissionService } from './data/submission.service';
import { TournamentStore } from './data/tournament-store';
import { RunnerPageComponent } from './runner-page/runner-page.component';
import { TournamentListComponent } from './tournament-list/tournament-list.component';

export const TOURNAMENT_RUNNER_ROUTES: Routes = [
  {
    path: '',
    providers: [{ provide: TournamentStore, useClass: ServerTournamentStore }, EntrantLookupService, SubmissionService, ChartCatalog],
    children: [
      { path: '', component: TournamentListComponent },
      { path: ':tournamentId', component: RunnerPageComponent },
    ],
  },
];
