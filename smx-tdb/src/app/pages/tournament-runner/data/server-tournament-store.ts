import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../services/auth.service';
import { newId } from './ids';
import { LoadedTournament, OutOfDateError, SentCommand, TournamentStore, TournamentSummary } from './tournament-store';

const DEVICE_ID_KEY = 'smx-tdb-device-id';

/** Turns a failed request into an error whose message can be shown. */
export async function request<T>(source: Observable<T>): Promise<T> {
  try {
    return await firstValueFrom(source, { defaultValue: undefined as T });
  } catch (error) {
    if (!(error instanceof HttpErrorResponse)) throw error;
    const message = error.status === 0 ? 'The server could not be reached.' : error.error?.message;
    const problems: string[] = error.error?.problems ?? [];
    const text = [message, ...problems].filter(Boolean).join(' ') || `The server answered with an error (${error.status}).`;
    // 409: someone else saved first. 422: the server's copy doesn't allow this change.
    throw error.status === 409 || error.status === 422 ? new OutOfDateError(text) : new Error(text);
  }
}

@Injectable()
export class ServerTournamentStore extends TournamentStore {
  private readonly url = `${environment.apiUrl}/tournament`;

  constructor(private http: HttpClient, private authService: AuthService) {
    super();
  }

  async list(): Promise<TournamentSummary[]> {
    const rows = await request(this.http.get<TournamentSummary[]>(this.url, this.authService.authOptions()));
    return rows.map((row) => ({ ...row, id: String(row.id) }));
  }

  async create(name: string): Promise<string> {
    const created = await request(this.http.post<{ id: number }>(this.url, { name }, this.authService.authOptions()));
    return String(created.id);
  }

  load(id: string): Promise<LoadedTournament> {
    return request(this.http.get<LoadedTournament>(this.path(id), this.authService.authOptions()));
  }

  async remove(id: string): Promise<void> {
    await request(this.http.delete(this.path(id), this.authService.authOptions()));
  }

  async save(id: string, baseRevision: number, commands: SentCommand[]): Promise<number> {
    const body = { baseRevision, deviceId: this.deviceId(), commands };
    const saved = await request(
      this.http.post<{ revision: number }>(`${this.path(id)}/commands`, body, this.authService.authOptions())
    );
    return saved.revision;
  }

  private path(id: string): string {
    return `${this.url}/${encodeURIComponent(id)}`;
  }

  private deviceId(): string {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = newId();
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  }
}
