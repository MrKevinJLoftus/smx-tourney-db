import { Component, inject, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Entrant } from 'tourney-engine';
import { PlayerService } from '../../../services/player.service';
import { ScoutService } from '../../../services/scout.service';
import { SharedModule } from '../../../shared/shared.module';
import { PlayerMatch } from '../data/entrant-lookup.service';

export interface LinkDialogData {
  entrant: Entrant;
  kind: 'player' | 'smx';
}

/** Finds a player on this site, or an SMX account, to link to an entrant. Closes with the choice. */
@Component({
  selector: 'app-link-dialog',
  imports: [SharedModule],
  template: `
    <h2 mat-dialog-title>Link {{ data.entrant.name }} to {{ data.kind === 'player' ? 'a player' : 'an SMX account' }}</h2>
    <mat-dialog-content>
      <form class="row" (submit)="$event.preventDefault(); search()">
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="grow">
          <mat-label>{{ data.kind === 'player' ? 'Player name' : 'StatManiaX name or profile link' }}</mat-label>
          <input matInput [formControl]="query" />
        </mat-form-field>
        <button mat-flat-button type="submit" [disabled]="isSearching()">Search</button>
      </form>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @for (result of results(); track result.id) {
        <div class="list-row">
          <span class="name">{{ result.username }} <span class="muted">#{{ result.id }}</span></span>
          <button mat-button type="button" class="push" [attr.aria-label]="'Link ' + result.username" (click)="choose(result)">Link</button>
        </div>
      } @empty {
        @if (hasSearched() && !error()) { <p class="muted">Nobody found with that name.</p> }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Cancel</button>
    </mat-dialog-actions>
  `,
  styleUrls: ['../runner.scss'],
})
export class LinkDialogComponent {
  readonly data = inject<LinkDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<LinkDialogComponent, PlayerMatch>>(MatDialogRef);
  private readonly playerService = inject(PlayerService);
  private readonly scoutService = inject(ScoutService);

  readonly query = new FormControl(this.data.entrant.name, { nonNullable: true });
  readonly results = signal<PlayerMatch[]>([]);
  readonly error = signal('');
  readonly isSearching = signal(false);
  readonly hasSearched = signal(false);

  constructor() {
    void this.search();
  }

  async search(): Promise<void> {
    const query = this.query.value.trim();
    if (!query || this.isSearching()) return;
    this.isSearching.set(true);
    this.error.set('');
    try {
      this.results.set(this.data.kind === 'player' ? await this.findPlayers(query) : await this.findAccounts(query));
    } catch {
      this.results.set([]);
      this.error.set('The search did not work. Try again.');
    }
    this.hasSearched.set(true);
    this.isSearching.set(false);
  }

  choose(result: PlayerMatch): void {
    this.dialogRef.close(result);
  }

  private async findPlayers(query: string): Promise<PlayerMatch[]> {
    const players = await firstValueFrom(this.playerService.searchPlayers(query));
    return players.map((p) => ({ id: p.id!, username: p.username, smxAccountId: p.smx_account_id ?? null }));
  }

  private async findAccounts(query: string): Promise<PlayerMatch[]> {
    const accounts = /statmaniax\.com\/player\/\d+/i.test(query)
      ? [await firstValueFrom(this.scoutService.resolvePlayer(query))]
      : await firstValueFrom(this.scoutService.searchPlayers(query));
    return accounts.map((a) => ({ id: a.id, username: a.username, smxAccountId: a.id }));
  }
}
