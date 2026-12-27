import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Cabinet, DEFAULT_RULES, Format, PhaseConfig, Rules, applyCommand, createTournament, getPhaseConfigs } from 'tourney-engine';
import { MessageService } from '../../../services/message.service';
import { SharedModule } from '../../../shared/shared.module';
import { newId } from '../data/ids';
import { roundChoices } from '../data/rounds';
import { TournamentSession } from '../data/tournament-session';
import { TournamentStore, TournamentSummary } from '../data/tournament-store';
import { RulesFormComponent } from './rules-form.component';

@Component({
  selector: 'app-setup-stage',
  imports: [SharedModule, RulesFormComponent],
  templateUrl: './setup-stage.component.html',
  styleUrls: ['../runner.scss'],
})
export class SetupStageComponent {
  readonly session = inject(TournamentSession);
  private readonly store = inject(TournamentStore);
  private readonly messageService = inject(MessageService);
  private readonly tournamentId = inject(ActivatedRoute).snapshot.paramMap.get('tournamentId');

  readonly details = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    date: [''],
    location: ['', Validators.maxLength(200)],
    description: ['', Validators.maxLength(500)],
  });

  /** Edited here and saved together, because a half-finished format often breaks a rule. */
  readonly phases = signal<PhaseConfig[]>([]);
  readonly phasesChanged = signal(false);
  readonly phasesError = computed(() => {
    const result = applyCommand(createTournament(), { type: 'setPhases', phases: this.phases() });
    return result.ok ? '' : result.error.message;
  });

  readonly copySources = signal<TournamentSummary[] | null>(null);

  constructor() {
    // Follow the saved tournament, but never overwrite what is being typed.
    effect(() => {
      const state = this.session.state();
      if (!state) return;
      untracked(() => {
        if (!this.details.dirty) this.details.reset({ ...state.details, date: state.details.date ?? '' });
        if (!this.phasesChanged()) this.phases.set(getPhaseConfigs(state));
      });
    });
  }

  async saveDetails(): Promise<void> {
    if (this.details.invalid) return;
    const details = this.details.getRawValue();
    if (await this.session.runOrTell({ type: 'setDetails', details: { ...details, date: details.date || null } })) {
      this.details.markAsPristine();
    }
  }

  // ---------- Cabinets ----------

  cabinets(): Cabinet[] {
    return this.session.state()?.cabinets ?? [];
  }

  addCabinet(): void {
    const cabinets = this.cabinets();
    this.saveCabinets([...cabinets, { id: newId(), name: `Cabinet ${cabinets.length + 1}`, onStream: false }]);
  }

  renameCabinet(cabinet: Cabinet, input: HTMLInputElement): void {
    const name = input.value.trim();
    if (name) this.changeCabinet(cabinet, { name });
    else input.value = cabinet.name;
  }

  changeCabinet(cabinet: Cabinet, changes: Partial<Cabinet>): void {
    this.saveCabinets(this.cabinets().map((c) => (c.id === cabinet.id ? { ...c, ...changes } : c)));
  }

  removeCabinet(cabinet: Cabinet): void {
    this.saveCabinets(this.cabinets().filter((c) => c.id !== cabinet.id));
  }

  private saveCabinets(cabinets: Cabinet[]): void {
    void this.session.runOrTell({ type: 'setCabinets', cabinets });
  }

  // ---------- Phases ----------

  rulesOf(phase: PhaseConfig): Rules {
    return { ...DEFAULT_RULES, ...phase.rules };
  }

  roundRulesOf(phase: PhaseConfig, key: string): Rules {
    return { ...this.rulesOf(phase), ...phase.roundRules?.[key] };
  }

  roundsWithRules(phase: PhaseConfig): { key: string; label: string }[] {
    const labels = new Map(roundChoices(phase.format, true).map((c) => [c.key, c.label]));
    return Object.keys(phase.roundRules ?? {}).map((key) => ({ key, label: labels.get(key) ?? key }));
  }

  roundsWithoutRules(phase: PhaseConfig): { key: string; label: string }[] {
    return roundChoices(phase.format, !!phase.thirdPlaceMatch).filter((c) => !phase.roundRules?.[c.key]);
  }

  addPhase(): void {
    const phase: PhaseConfig = {
      id: newId(),
      name: this.phases().length ? `Phase ${this.phases().length + 1}` : 'Main bracket',
      format: 'doubleElimination',
      rules: { ...DEFAULT_RULES },
      roundRules: {},
    };
    this.setPhases([...this.phases().map((p) => ({ advanceCount: 8, ...p })), phase]);
  }

  removePhase(index: number): void {
    this.setPhases(this.phases().filter((_, i) => i !== index));
  }

  changePhase(index: number, changes: Partial<PhaseConfig>): void {
    this.setPhases(this.phases().map((p, i) => (i === index ? { ...p, ...changes } : p)));
  }

  /** Rounds are named differently in each format, so their rules can't carry over. */
  setFormat(index: number, format: Format): void {
    this.changePhase(index, { format, roundRules: {}, thirdPlaceMatch: undefined, grandFinalReset: undefined });
  }

  setAdvanceCount(index: number, event: Event): void {
    this.changePhase(index, { advanceCount: (event.target as HTMLInputElement).valueAsNumber });
  }

  addRoundRules(index: number, key: string): void {
    this.setRoundRules(index, key, {});
  }

  /** Keeps only what differs from the phase, so later changes to the phase still reach the round. */
  setRoundRules(index: number, key: string, rules: Partial<Rules>): void {
    const phase = this.phases()[index];
    const base = this.rulesOf(phase);
    const changed = Object.entries(rules).filter(
      ([name, value]) => JSON.stringify(value) !== JSON.stringify(base[name as keyof Rules])
    );
    this.changePhase(index, { roundRules: { ...phase.roundRules, [key]: Object.fromEntries(changed) } });
  }

  removeRoundRules(index: number, key: string): void {
    const { [key]: _removed, ...roundRules } = this.phases()[index].roundRules ?? {};
    this.changePhase(index, { roundRules });
  }

  async savePhases(): Promise<void> {
    if (await this.session.runOrTell({ type: 'setPhases', phases: this.phases() })) this.discardPhases();
  }

  discardPhases(): void {
    const state = this.session.state();
    this.phasesChanged.set(false);
    this.phases.set(state ? getPhaseConfigs(state) : []);
  }

  private setPhases(phases: PhaseConfig[]): void {
    this.phases.set(phases);
    this.phasesChanged.set(true);
  }

  // ---------- Copying ----------

  async loadCopySources(): Promise<void> {
    try {
      this.copySources.set((await this.store.list()).filter((t) => t.id !== this.tournamentId));
    } catch (error) {
      this.messageService.show((error as Error).message);
    }
  }

  async copyFrom(source: TournamentSummary): Promise<void> {
    try {
      const { state } = await this.store.load(source.id);
      const copied = await this.session.runOrTell(
        { type: 'setPhases', phases: getPhaseConfigs(state) },
        { type: 'setCabinets', cabinets: state.cabinets }
      );
      if (!copied) return;
      this.discardPhases();
      this.copySources.set(null);
      this.messageService.show(`Copied the settings of ${source.name}.`);
    } catch (error) {
      this.messageService.show((error as Error).message);
    }
  }
}
