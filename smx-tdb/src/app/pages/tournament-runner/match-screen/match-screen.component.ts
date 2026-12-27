import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { RouterModule } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Chart, Command, Match, Song, SongAction, getPhase } from 'tourney-engine';
import { MessageService } from '../../../services/message.service';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SharedModule } from '../../../shared/shared.module';
import { ChartCatalog } from '../data/chart-catalog';
import { newId } from '../data/ids';
import { TournamentSession } from '../data/tournament-session';
import { ChartPickerComponent } from './chart-picker.component';

const ACTION_LABELS: Record<SongAction, string> = { protect: 'Protect', veto: 'Veto', pocketPick: 'Pocket pick' };

/** Runs one match: songs, scores and result. */
@Component({
  selector: 'app-match-screen',
  imports: [SharedModule, RouterModule, ChartPickerComponent],
  templateUrl: './match-screen.component.html',
  styleUrls: ['../runner.scss', './match-screen.component.scss'],
})
export class MatchScreenComponent {
  readonly phaseId = input.required<string>();
  readonly matchKey = input.required<string>();

  readonly session = inject(TournamentSession);
  private readonly catalog = inject(ChartCatalog);
  private readonly messageService = inject(MessageService);
  private readonly dialog = inject(MatDialog);

  readonly phase = computed(() => {
    const state = this.session.state();
    return state && getPhase(state, this.phaseId());
  });
  readonly match = computed(() => this.phase()?.matches.find((m) => m.key === this.matchKey()));
  readonly players = computed(() => {
    const state = this.session.state();
    const seeds = this.phase()?.seeds ?? [];
    // An id without an entrant is a bye, which has nothing to play.
    return (this.match()?.players ?? []).flatMap((id) =>
      id && state?.entrants[id] ? [{ id, name: state.entrants[id].name, seed: seeds.indexOf(id) + 1 }] : []);
  });
  readonly canEdit = computed(() => {
    const match = this.match();
    return !!match && !match.outcome && this.players().length === 2 && !this.session.isLocked();
  });
  readonly hasScores = computed(() => !!this.match()?.songs.some((s) => Object.keys(s.scores).length));
  readonly isDrawing = signal(false);
  /** Songs that people chose instead of drawing. Choosing by hand replaces a draw. */
  readonly handPicked = computed(() => {
    const match = this.match();
    return match && !match.draft ? match.songs.filter((s) => !s.tiebreaker) : [];
  });
  private readonly hasHandPicked = computed(() => this.handPicked().length > 0);
  /** Choosing songs by hand in a round that normally draws them. */
  readonly isByHand = linkedSignal({
    source: () => `${this.phaseId()}/${this.matchKey()}/${this.hasHandPicked()}`,
    computation: () => this.hasHandPicked(),
  });
  readonly isPickingByHand = computed(() => this.match()?.rules.songPicking === 'free' || this.isByHand());
  /** Songs chosen by hand can be added one at a time, also between scores. */
  readonly canAddSong = computed(() => {
    const match = this.match();
    return !!match && this.canEdit() && this.isPickingByHand() && !match.tally?.winnerId
      && !(match.draft && this.hasScores()) && this.handPicked().length < match.rules.bestOf;
  });

  readonly matchSongIds = computed(() => this.match()?.songs.map((s) => s.chart.songId) ?? []);
  readonly handPickedSongIds = computed(() => this.handPicked().map((s) => s.chart.songId));
  /** A pocket pick can't be a song that was drawn or already picked. */
  readonly draftSongIds = computed(() => {
    const draft = this.match()?.draft;
    return [...(draft?.charts ?? []), ...(draft?.pocketPicks ?? [])].map((s) => s.chart.songId);
  });

  /** Whose protect, veto or pick is next: whoever has most left, then the better seed. */
  readonly actorId = linkedSignal(() => {
    const next = this.match()?.draft?.next;
    if (!next) return '';
    return [...this.players()].sort((a, b) => next.left[b.id] - next.left[a.id] || a.seed - b.seed)[0]?.id ?? '';
  });

  actionLabel(action: SongAction): string {
    return ACTION_LABELS[action];
  }

  playerName(id: string): string {
    return this.players().find((p) => p.id === id)?.name ?? id;
  }

  // ---------- Songs ----------

  async draw(): Promise<void> {
    const match = this.match();
    if (!match) return;
    if (match.draft?.actionCount && !(await this.confirm('Draw again?', 'The protects, vetoes and pocket picks so far are discarded.', 'Draw again'))) return;
    await this.withDraw(match, match.rules.drawCount, async () => [], (songs) => ({ type: 'drawSongs', ...this.ref(), songs }));
  }

  async drawTiebreaker(): Promise<void> {
    const match = this.match();
    if (!match) return;
    // Songs that were drawn but not played can come back, vetoed ones only when nothing else is left.
    await this.withDraw(match, 1, async () => {
      const played = this.matchSongIds();
      const vetoed = (match.draft?.charts ?? []).filter((s) => s.vetoedBy).map((s) => s.chart.songId);
      const others = await this.catalog.allowed(match.rules, [...played, ...vetoed]);
      return others.length ? [...played, ...vetoed] : played;
    }, ([song]) => ({ type: 'addTiebreaker', ...this.ref(), song }));
  }

  act(action: 'protect' | 'veto', songId: string): void {
    this.run({ type: 'songAction', ...this.ref(), action, entrantId: this.actorId(), song: { id: songId } });
  }

  pass(action: SongAction): void {
    this.run({ type: 'songAction', ...this.ref(), action, entrantId: this.actorId(), song: null });
  }

  pocketPick(chart: Chart): void {
    this.run({ type: 'songAction', ...this.ref(), action: 'pocketPick', entrantId: this.actorId(), song: { id: newId(), chart } });
  }

  undo(): void {
    this.run({ type: 'undoSongAction', ...this.ref() });
  }

  addSong(chart: Chart): void {
    this.setSongs([...this.handPicked(), { id: newId(), chart }]);
  }

  removeSong(song: Song): void {
    this.setSongs(this.handPicked().filter((s) => s.id !== song.id));
  }

  addTiebreaker(chart: Chart): void {
    this.run({ type: 'addTiebreaker', ...this.ref(), song: { id: newId(), chart } });
  }

  /** Drawn and not vetoed, but the match was too short for it. */
  isLeftOut(match: Match, songId: string): boolean {
    return !match.draft?.next && !match.songs.some((s) => s.id === songId);
  }

  hasScore(song: Song): boolean {
    return Object.keys(song.scores).length > 0;
  }

  // ---------- Scores and result ----------

  async setScore(song: Song, entrantId: string, input: HTMLInputElement): Promise<void> {
    // A number field reports text it can't read as empty, which must not clear a score.
    const isUnreadable = input.validity.badInput;
    const score = input.value === '' ? null : Number(input.value);
    const saved = !isUnreadable
      && (await this.session.runOrTell({ type: 'setScores', ...this.ref(), songId: song.id, scores: { [entrantId]: score } }));
    if (!saved) input.value = String(song.scores[entrantId] ?? '');
  }

  isSongWinner(song: Song, entrantId: string): boolean {
    const [a, b] = this.players().map((p) => song.scores[p.id]);
    return a !== undefined && b !== undefined && a !== b && song.scores[entrantId] === Math.max(a, b);
  }

  confirmResult(): void {
    this.run({ type: 'confirmResult', ...this.ref() });
  }

  reopen(): void {
    this.run({ type: 'reopenMatch', ...this.ref() });
  }

  async forfeit(entrantId: string): Promise<void> {
    const message = 'Their opponent advances. Any songs and scores in this match are discarded.';
    if (await this.confirm(`${this.playerName(entrantId)} forfeits this match?`, message, 'Record forfeit')) {
      this.run({ type: 'walkover', ...this.ref(), loserId: entrantId });
    }
  }

  disqualify(entrantId: string): void {
    void this.session.disqualify(entrantId);
  }

  resultText(match: Match): string {
    const { outcome, tally } = match;
    if (!outcome) return '';
    const winner = this.playerName(outcome.winnerId);
    const loser = this.playerName(outcome.loserId);
    switch (outcome.kind) {
      case 'bye': return `${winner} has a bye.`;
      case 'walkover': return `${winner} wins. ${loser} forfeited.`;
      case 'disqualification': return `${winner} wins. ${loser} is disqualified.`;
      case 'doubleDisqualification': return 'Both players are disqualified.';
      default: {
        const score = `${tally?.wins[outcome.winnerId]}–${tally?.wins[outcome.loserId]}`;
        return match.songs.some((s) => s.tiebreaker) ? `${winner} wins on a tiebreaker after ${score}.` : `${winner} wins ${score}.`;
      }
    }
  }

  /** Forfeits by disqualification are undone by reinstating the player instead. */
  canReopen(match: Match): boolean {
    return !this.session.isLocked() && ['played', 'walkover'].includes(match.outcome?.kind ?? '');
  }

  private ref(): { phaseId: string; matchKey: string } {
    return { phaseId: this.phaseId(), matchKey: this.matchKey() };
  }

  private run(command: Command): void {
    void this.session.runOrTell(command);
  }

  private setSongs(songs: { id: string; chart: Chart }[]): void {
    this.run({ type: 'setSongs', ...this.ref(), songs: songs.map(({ id, chart }) => ({ id, chart })) });
  }

  private async withDraw(
    match: Match, count: number, getUsedSongIds: () => Promise<number[]>, toCommand: (songs: { id: string; chart: Chart }[]) => Command
  ): Promise<void> {
    if (this.isDrawing()) return;
    this.isDrawing.set(true);
    try {
      await this.session.runOrTell(toCommand(await this.catalog.draw(match.rules, count, await getUsedSongIds())));
    } catch (error) {
      this.messageService.show((error as Error).message);
    } finally {
      this.isDrawing.set(false);
    }
  }

  private async confirm(title: string, message: string, confirmText: string): Promise<boolean> {
    const ref = this.dialog.open(ConfirmationDialogComponent, { data: { title, message, confirmText } });
    return (await firstValueFrom(ref.afterClosed())) === true;
  }
}
