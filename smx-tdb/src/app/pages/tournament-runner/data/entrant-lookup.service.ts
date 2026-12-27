import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../services/auth.service';
import { request } from './server-tournament-store';

export interface PlayerMatch {
  id: number;
  username: string;
  smxAccountId: number | null;
}

export interface StartGgEntrants {
  eventName: string;
  tournamentName: string | null;
  date: string | null;
  entrants: { id: number; name: string }[];
}

/** Looks entrants up outside the tournament. Needs the server. */
@Injectable()
export class EntrantLookupService {
  private readonly url = `${environment.apiUrl}/tournament`;

  constructor(private http: HttpClient, private authService: AuthService) {}

  /** Players with the same name as each given name, ignoring case and clan tags. */
  matchNames(names: string[]): Promise<{ name: string; players: PlayerMatch[] }[]> {
    return request(
      this.http.post<{ name: string; players: PlayerMatch[] }[]>(
        `${this.url}/match-names`, { names }, this.authService.authOptions())
    );
  }

  startGgEntrants(url: string): Promise<StartGgEntrants> {
    return request(
      this.http.post<StartGgEntrants>(`${this.url}/startgg-entrants`, { url }, this.authService.authOptions())
    );
  }

  /** Saves the account on the player's permanent record, so later events have it too. */
  async saveSmxAccount(playerId: number, smxAccountId: number): Promise<void> {
    await request(
      this.http.put(`${this.url}/players/${playerId}/smx-account`, { smxAccountId }, this.authService.authOptions())
    );
  }
}
