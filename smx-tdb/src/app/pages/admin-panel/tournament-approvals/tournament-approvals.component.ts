import { HttpClient } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { RouterModule } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../services/auth.service';
import { TournamentApprovalsService } from '../../../services/tournament-approvals.service';
import { SharedModule } from '../../../shared/shared.module';

interface SubmittedTournament {
  id: number;
  name: string;
  status: string;
  owner: string | null;
  submittedAt: string;
}

/** Tournaments waiting for an admin. Reviewing happens on the tournament's own results page. */
@Component({
  selector: 'app-tournament-approvals',
  imports: [SharedModule, RouterModule],
  template: `
    <p *ngIf="error" role="alert">{{ error }}</p>
    <p *ngIf="tournaments?.length === 0">No tournaments are waiting.</p>
    <div *ngFor="let tournament of tournaments" class="approval-row">
      <span class="tournament-name">
        <strong>{{ tournament.name }}</strong><br />
        {{ tournament.owner || 'No owner' }} · submitted {{ tournament.submittedAt | date: 'medium' }}
      </span>
      <a mat-stroked-button [routerLink]="['/run', tournament.id]" [queryParams]="{ stage: 'results' }" [attr.aria-label]="'Review ' + tournament.name">Review</a>
    </div>
    <button mat-button type="button" (click)="load()">Refresh list</button>
  `,
  styles: `
    .approval-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 8px 0; }
    .tournament-name { overflow-wrap: anywhere; }
  `
})
export class TournamentApprovalsComponent implements OnInit {
  tournaments: SubmittedTournament[] | null = null;
  error = '';

  constructor(
    private http: HttpClient,
    private authService: AuthService,
    private approvals: TournamentApprovalsService
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.approvals.refresh();
    this.http.get<SubmittedTournament[]>(`${environment.apiUrl}/tournament`, this.authService.authOptions()).subscribe({
      next: (tournaments) => {
        this.error = '';
        // Longest waiting first
        this.tournaments = tournaments
          .filter((t) => t.status === 'submitted')
          .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
      },
      error: () => (this.error = 'The tournaments could not be loaded.')
    });
  }
}
