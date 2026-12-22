import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { catchError, debounceTime, distinctUntilChanged, firstValueFrom, map, of, switchMap } from 'rxjs';
import { Command, Entrant, EntrantLinks } from 'tourney-engine';
import { Player } from '../../../models/player';
import { MessageService } from '../../../services/message.service';
import { PlayerService } from '../../../services/player.service';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SharedModule } from '../../../shared/shared.module';
import { EntrantLookupService, PlayerMatch } from '../data/entrant-lookup.service';
import { newId } from '../data/ids';
import { TournamentSession } from '../data/tournament-session';
import { LinkDialogComponent, LinkDialogData } from './link-dialog.component';

const nameKey = (name: string) => name.trim().toLowerCase();

@Component({
  selector: 'app-entrants-stage',
  imports: [SharedModule],
  templateUrl: './entrants-stage.component.html',
  styleUrls: ['../runner.scss'],
})
export class EntrantsStageComponent {
  readonly session = inject(TournamentSession);
  private readonly lookup = inject(EntrantLookupService);
  private readonly playerService = inject(PlayerService);
  private readonly messageService = inject(MessageService);
  private readonly dialog = inject(MatDialog);

  readonly entrants = computed(() => Object.values(this.session.state()?.entrants ?? {}));
  readonly checkedInCount = computed(() => this.entrants().filter((e) => e.checkedIn).length);

  readonly search = new FormControl<string | Player>('', { nonNullable: true });
  readonly suggestions = toSignal(
    this.search.valueChanges.pipe(
      map((value) => (typeof value === 'string' ? value.trim() : '')),
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((query) =>
        query.length < 2 ? of([]) : this.playerService.searchPlayers(query).pipe(catchError(() => of([]))))
    ),
    { initialValue: [] as Player[] }
  );

  readonly pasted = new FormControl('', { nonNullable: true });
  readonly startGgUrl = new FormControl('', { nonNullable: true });
  readonly isImporting = signal(false);

  /** Players with the same name as an entrant who isn't linked yet, by lowercase name. */
  private readonly matches = signal(new Map<string, PlayerMatch[]>());
  private readonly askedNames = new Set<string>();
  /** Entrants with exactly one player of that name whom nobody else is linked to. */
  readonly certainMatches = computed(() =>
    this.entrants().flatMap((entrant) => {
      const players = this.matchesFor(entrant);
      return players.length === 1 ? [{ entrant, player: players[0] }] : [];
    })
  );

  constructor() {
    effect(() => {
      const names = this.entrants().filter((e) => !e.playerId).map((e) => e.name);
      untracked(() => void this.findMatches(names));
    });
  }

  displayPlayer(value: string | Player): string {
    return typeof value === 'string' ? value : value.username;
  }

  // ---------- Adding ----------

  async addPlayer(player: Player): Promise<void> {
    await this.add(player.username, { playerId: player.id, smxAccountId: player.smx_account_id ?? null });
    this.search.setValue('');
  }

  async addTyped(): Promise<void> {
    const value = this.search.value;
    const name = typeof value === 'string' ? value.trim() : '';
    if (name && (await this.add(name))) this.search.setValue('');
  }

  async addPasted(): Promise<void> {
    const taken = new Set(this.entrants().map((e) => nameKey(e.name)));
    const added: string[] = [];
    let skipped = 0;
    for (const line of this.pasted.value.split('\n')) {
      const name = line.trim();
      if (!name) continue;
      if (taken.has(nameKey(name))) {
        skipped++;
        continue;
      }
      taken.add(nameKey(name));
      added.push(name);
    }
    if (await this.session.runOrTell(...added.map((name) => this.addCommand(name)))) {
      this.pasted.setValue('');
      this.messageService.show(`Added ${added.length}.${skipped ? ` Skipped ${skipped} already on the list.` : ''}`);
    }
  }

  async importStartGg(): Promise<void> {
    if (!this.startGgUrl.value.trim() || this.isImporting()) return;
    this.isImporting.set(true);
    try {
      const found = await this.lookup.startGgEntrants(this.startGgUrl.value);
      const known = new Set(this.entrants().map((e) => e.startGgId));
      const removed = new Set(this.session.state()?.removedStartGgIds);
      const byName = new Map(this.entrants().filter((e) => !e.startGgId).map((e) => [nameKey(e.name), e]));

      const commands: Command[] = [];
      let added = 0;
      let skipped = 0;
      for (const { id, name } of found.entrants) {
        if (known.has(id)) continue;
        const existing = byName.get(nameKey(name));
        if (removed.has(id)) {
          skipped++;
        } else if (existing) {
          // Already typed in by hand: remember they are the same person.
          commands.push({ type: 'updateEntrant', entrantId: existing.id, startGgId: id });
          byName.delete(nameKey(name));
        } else {
          commands.push(this.addCommand(name, { startGgId: id }));
          added++;
        }
      }
      if (await this.session.runOrTell(...commands)) {
        const note = skipped ? ` Skipped ${skipped} you removed earlier.` : '';
        this.messageService.show(`${found.eventName}: ${added} new of ${found.entrants.length} signups.${note}`);
      }
    } catch (error) {
      this.messageService.show((error as Error).message);
    } finally {
      this.isImporting.set(false);
    }
  }

  private addCommand(name: string, links: Partial<EntrantLinks> = {}): Command {
    return { type: 'addEntrant', entrantId: newId(), name, ...links };
  }

  private async add(name: string, links: Partial<EntrantLinks> = {}): Promise<boolean> {
    if (!links.playerId && this.entrants().some((e) => nameKey(e.name) === nameKey(name))) {
      this.messageService.show(`${name} is already on the list.`);
      return false;
    }
    return this.session.runOrTell(this.addCommand(name, links));
  }

  // ---------- Changing ----------

  setCheckedIn(entrant: Entrant, checkedIn: boolean): void {
    void this.session.runOrTell({ type: 'setCheckedIn', entrantId: entrant.id, checkedIn });
  }

  rename(entrant: Entrant, input: HTMLInputElement): void {
    const name = input.value.trim();
    if (!name || name === entrant.name) input.value = entrant.name;
    else void this.session.runOrTell({ type: 'updateEntrant', entrantId: entrant.id, name });
  }

  remove(entrant: Entrant): void {
    void this.session.runOrTell({ type: 'removeEntrant', entrantId: entrant.id });
  }

  async dropAbsent(): Promise<void> {
    const absent = this.entrants().filter((e) => !e.checkedIn);
    const confirmed = await firstValueFrom(
      this.dialog
        .open(ConfirmationDialogComponent, {
          data: {
            title: `Drop ${absent.length} not checked in?`,
            message: absent.map((e) => e.name).join(', '),
            confirmText: 'Drop them',
          },
        })
        .afterClosed()
    );
    if (!confirmed) return;
    // Someone may have been checked in while the question was open.
    const still = this.entrants().filter((e) => !e.checkedIn && absent.some((a) => a.id === e.id));
    await this.session.runOrTell(...still.map((e): Command => ({ type: 'removeEntrant', entrantId: e.id })));
  }

  // ---------- Links ----------

  matchesFor(entrant: Entrant): PlayerMatch[] {
    if (entrant.playerId) return [];
    const taken = new Set(this.entrants().map((e) => e.playerId));
    return (this.matches().get(nameKey(entrant.name)) ?? []).filter((p) => !taken.has(p.id));
  }

  async linkPlayer(entrant: Entrant, player: PlayerMatch): Promise<void> {
    if (await this.session.runOrTell(this.linkCommand(entrant, player))) await this.saveAccounts([entrant.id]);
  }

  async linkCertain(): Promise<void> {
    const pairs = this.certainMatches();
    const done = await this.session.runOrTell(...pairs.map((p) => this.linkCommand(p.entrant, p.player)));
    if (done) await this.saveAccounts(pairs.map((p) => p.entrant.id));
  }

  async openLink(entrant: Entrant, kind: LinkDialogData['kind']): Promise<void> {
    const choice = await firstValueFrom(
      this.dialog
        .open<LinkDialogComponent, LinkDialogData, PlayerMatch>(LinkDialogComponent, { data: { entrant, kind }, width: '480px' })
        .afterClosed()
    );
    if (!choice) return;
    if (kind === 'player') {
      await this.linkPlayer(entrant, choice);
    } else if (await this.session.runOrTell({ type: 'updateEntrant', entrantId: entrant.id, smxAccountId: choice.id })) {
      await this.saveAccounts([entrant.id]);
    }
  }

  unlink(entrant: Entrant, key: 'playerId' | 'smxAccountId'): void {
    void this.session.runOrTell({ type: 'updateEntrant', entrantId: entrant.id, [key]: null });
  }

  private linkCommand(entrant: Entrant, player: PlayerMatch): Command {
    const account = entrant.smxAccountId ?? player.smxAccountId;
    return { type: 'updateEntrant', entrantId: entrant.id, playerId: player.id, smxAccountId: account };
  }

  /** Remembers SMX accounts on the players' own records. The server ignores ones it already has. */
  private async saveAccounts(entrantIds: string[]): Promise<void> {
    for (const id of entrantIds) {
      const entrant = this.session.state()?.entrants[id];
      if (!entrant?.playerId || !entrant.smxAccountId) continue;
      try {
        await this.lookup.saveSmxAccount(entrant.playerId, entrant.smxAccountId);
      } catch (error) {
        this.messageService.show(`Linked for this tournament only. ${(error as Error).message}`);
      }
    }
  }

  private async findMatches(names: string[]): Promise<void> {
    const fresh = names.filter((name) => !this.askedNames.has(nameKey(name)));
    if (!fresh.length) return;
    fresh.forEach((name) => this.askedNames.add(nameKey(name)));
    try {
      const found = await this.lookup.matchNames(fresh);
      this.matches.update((known) => new Map([...known, ...found.map((m) => [nameKey(m.name), m.players] as const)]));
    } catch {
      // Only suggestions are missing, and linking by hand still works. Ask again next time.
      fresh.forEach((name) => this.askedNames.delete(nameKey(name)));
    }
  }
}
