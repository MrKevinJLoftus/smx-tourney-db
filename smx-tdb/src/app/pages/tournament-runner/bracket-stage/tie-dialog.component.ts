import { Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { Entrant } from 'tourney-engine';
import { SharedModule } from '../../../shared/shared.module';

export interface TieDialogData {
  tied: Entrant[];
  spots: number;
}

/** Asks who takes the last places in the next phase. Closes with their ids, in seed order. */
@Component({
  selector: 'app-tie-dialog',
  imports: [SharedModule],
  template: `
    <h2 mat-dialog-title>Choose who advances</h2>
    <mat-dialog-content>
      <p>
        {{ data.tied.length }} players share the last {{ data.spots === 1 ? 'place' : data.spots + ' places' }}.
        Settle it, for example with a tiebreaker song, then choose {{ data.spots }} in the order they finished.
      </p>
      @for (entrant of data.tied; track entrant.id) {
        <div>
          <mat-checkbox [checked]="chosen().includes(entrant.id)" [disabled]="isFull() && !chosen().includes(entrant.id)" (change)="toggle(entrant.id)">
            {{ entrant.name }}
          </mat-checkbox>
        </div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Cancel</button>
      <button mat-flat-button type="button" [disabled]="!isFull()" [mat-dialog-close]="chosen()">Generate bracket</button>
    </mat-dialog-actions>
  `,
})
export class TieDialogComponent {
  readonly data = inject<TieDialogData>(MAT_DIALOG_DATA);
  readonly chosen = signal<string[]>([]);

  isFull(): boolean {
    return this.chosen().length === this.data.spots;
  }

  toggle(id: string): void {
    this.chosen.update((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));
  }
}
