import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../services/auth.service';
import { request } from './server-tournament-store';

/** Sending results for approval and publishing them. Needs the server. */
@Injectable()
export class SubmissionService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);

  // The revision is the version on screen, so that nobody submits or publishes results they have not seen.
  submit(id: string, revision: number): Promise<void> {
    return this.post(id, 'submit', { revision });
  }

  withdraw(id: string): Promise<void> {
    return this.post(id, 'withdraw');
  }

  sendBack(id: string, revision: number, note: string): Promise<void> {
    return this.post(id, 'send-back', { revision, note });
  }

  approve(id: string, revision: number): Promise<{ ratingsRebuilt: boolean }> {
    return this.post(id, 'approve', { revision });
  }

  reopen(id: string): Promise<{ ratingsRebuilt: boolean }> {
    return this.post(id, 'reopen');
  }

  private post<T>(id: string, action: string, body = {}): Promise<T> {
    const url = `${environment.apiUrl}/tournament/${encodeURIComponent(id)}/${action}`;
    return request(this.http.post<T>(url, body, this.authService.authOptions()));
  }
}
