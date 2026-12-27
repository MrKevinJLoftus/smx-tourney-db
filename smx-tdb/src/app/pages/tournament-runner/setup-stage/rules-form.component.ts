import { Component, computed, input, output } from '@angular/core';
import { DIFFICULTIES, Rules, SongAction } from 'tourney-engine';
import { SharedModule } from '../../../shared/shared.module';

const ACTION_LABELS: Record<SongAction, string> = { protect: 'Protects', veto: 'Vetoes', pocketPick: 'Pocket picks' };

function orderings(actions: SongAction[]): SongAction[][] {
  if (actions.length < 2) return [actions];
  return actions.flatMap((first) => orderings(actions.filter((a) => a !== first)).map((rest) => [first, ...rest]));
}

/** Edits the rules of a phase or round. Reports the whole set on every change; checking them is the caller's job. */
@Component({
  selector: 'app-rules-form',
  imports: [SharedModule],
  templateUrl: './rules-form.component.html',
  styleUrls: ['../runner.scss'],
})
export class RulesFormComponent {
  readonly rules = input.required<Rules>();
  readonly disabled = input(false);
  readonly rulesChange = output<Rules>();

  readonly difficulties = DIFFICULTIES;
  readonly bestOfChoices = [1, 3, 5, 7];
  readonly counts: { key: 'protects' | 'vetoes' | 'pocketPicks'; label: string }[] = [
    { key: 'protects', label: 'Protects each' },
    { key: 'vetoes', label: 'Vetoes each' },
    { key: 'pocketPicks', label: 'Pocket picks each' },
  ];

  /** Only the actions in use matter, so orders that look the same are listed once. */
  readonly orderChoices = computed(() => {
    const rules = this.rules();
    const used: SongAction[] = [
      ...(rules.protects ? ['protect' as const] : []),
      ...(rules.vetoes ? ['veto' as const] : []),
      ...(rules.pocketPicks ? ['pocketPick' as const] : []),
    ];
    const unused = rules.actionOrder.filter((a) => !used.includes(a));
    return orderings(used).map((order) => ({
      label: order.map((a) => ACTION_LABELS[a]).join(', then '),
      key: order.join(),
      order: [...order, ...unused],
    }));
  });
  readonly currentOrder = computed(() => {
    const listed = new Set(this.orderChoices()[0].key.split(','));
    return this.rules().actionOrder.filter((a) => listed.has(a)).join();
  });

  set<K extends keyof Rules>(key: K, value: Rules[K]): void {
    this.rulesChange.emit({ ...this.rules(), [key]: value });
  }

  setNumber(key: 'levelMin' | 'levelMax' | 'drawCount' | 'protects' | 'vetoes' | 'pocketPicks', event: Event): void {
    this.set(key, (event.target as HTMLInputElement).valueAsNumber);
  }

  setOrder(key: string): void {
    const choice = this.orderChoices().find((c) => c.key === key);
    if (choice) this.set('actionOrder', choice.order);
  }
}
