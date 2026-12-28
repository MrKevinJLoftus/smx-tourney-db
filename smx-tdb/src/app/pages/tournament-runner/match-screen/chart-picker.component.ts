import { Component, effect, inject, input, output, signal, computed } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Chart, Rules } from 'tourney-engine';
import { SharedModule } from '../../../shared/shared.module';
import { ChartCatalog } from '../data/chart-catalog';

const MAX_SHOWN = 40;

/** Finds a chart by song name, among those the round allows. */
@Component({
  selector: 'app-chart-picker',
  imports: [SharedModule],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic" style="width: 100%">
      <mat-label>{{ label() }}</mat-label>
      <input matInput [formControl]="search" [matAutocomplete]="charts" />
      <mat-autocomplete #charts="matAutocomplete" [displayWith]="display" (optionSelected)="pick($event.option.value)">
        @for (chart of shown(); track chart.chartId) {
          <mat-option [value]="chart">{{ chart.title }} <span class="muted">{{ chart.mode }} {{ chart.level }}</span></mat-option>
        }
      </mat-autocomplete>
    </mat-form-field>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
  `,
  styleUrls: ['../runner.scss'],
})
export class ChartPickerComponent {
  readonly label = input.required<string>();
  readonly rules = input.required<Rules>();
  readonly usedSongIds = input.required<number[]>();
  readonly picked = output<Chart>();

  private readonly catalog = inject(ChartCatalog);
  private readonly allowed = signal<Chart[]>([]);
  readonly error = signal('');
  readonly search = new FormControl<string | Chart>('', { nonNullable: true });
  private readonly query = toSignal(this.search.valueChanges, { initialValue: '' });
  readonly shown = computed(() => {
    const query = this.query();
    const text = typeof query === 'string' ? query.trim().toLowerCase() : '';
    return this.allowed().filter((c) => c.title.toLowerCase().includes(text)).slice(0, MAX_SHOWN);
  });

  constructor() {
    effect(() => void this.load(this.rules(), this.usedSongIds()));
  }

  display(value: string | Chart): string {
    return typeof value === 'string' ? value : value.title;
  }

  pick(chart: Chart): void {
    this.search.setValue('');
    this.picked.emit(chart);
  }

  private async load(rules: Rules, usedSongIds: number[]): Promise<void> {
    try {
      this.allowed.set(await this.catalog.allowed(rules, usedSongIds));
      this.error.set('');
    } catch (error) {
      this.error.set(`The songs could not be loaded. ${(error as Error).message}`);
    }
  }
}
