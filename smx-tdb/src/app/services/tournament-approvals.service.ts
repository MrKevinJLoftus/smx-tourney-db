import { HttpClient } from '@angular/common/http';
import { Injectable, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

/** How many tournaments wait for an admin's approval. */
@Injectable({ providedIn: 'root' })
export class TournamentApprovalsService {
  readonly waiting = signal(0);

  constructor(private http: HttpClient, private authService: AuthService) {}

  refresh(): void {
    if (!this.authService.getIsAdmin()) {
      this.waiting.set(0);
      return;
    }
    this.http
      .get<{ count: number }>(`${environment.apiUrl}/tournament/submitted/count`, this.authService.authOptions())
      .subscribe({ next: ({ count }) => this.waiting.set(count), error: () => undefined });
  }
}
