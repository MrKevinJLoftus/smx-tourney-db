import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Command, Entrant } from 'tourney-engine';
import { MessageService } from '../../../services/message.service';
import { LinkDialogComponent, LinkDialogData } from '../entrants-stage/link-dialog.component';
import { EntrantLookupService, PlayerMatch } from './entrant-lookup.service';
import { TournamentSession } from './tournament-session';

export const nameKey = (name: string) => name.trim().toLowerCase();

/** Links entrants to players on this site and to SMX accounts. */
@Injectable()
export class EntrantLinker {
  private readonly session = inject(TournamentSession);
  private readonly lookup = inject(EntrantLookupService);
  private readonly messageService = inject(MessageService);
  private readonly dialog = inject(MatDialog);

  private readonly entrants = computed(() => Object.values(this.session.state()?.entrants ?? {}));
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

  matchesFor(entrant: Entrant): PlayerMatch[] {
    if (entrant.playerId) return [];
    const taken = new Set(this.entrants().map((e) => e.playerId));
    return (this.matches().get(nameKey(entrant.name)) ?? []).filter((p) => !taken.has(p.id));
  }

  async linkPlayers(pairs: { entrant: Entrant; player: PlayerMatch }[]): Promise<void> {
    const commands = pairs.map(({ entrant, player }): Command => ({
      type: 'updateEntrant',
      entrantId: entrant.id,
      playerId: player.id,
      smxAccountId: entrant.smxAccountId ?? player.smxAccountId,
    }));
    if (await this.session.runOrTell(...commands)) await this.saveAccounts(pairs.map((p) => p.entrant.id));
  }

  /** Asks which player or account to link. */
  async choose(entrant: Entrant, kind: LinkDialogData['kind']): Promise<void> {
    const choice = await firstValueFrom(
      this.dialog
        .open<LinkDialogComponent, LinkDialogData, PlayerMatch>(LinkDialogComponent, { data: { entrant, kind }, width: '480px' })
        .afterClosed()
    );
    if (!choice) return;
    if (kind === 'player') {
      await this.linkPlayers([{ entrant, player: choice }]);
    } else if (await this.session.runOrTell({ type: 'updateEntrant', entrantId: entrant.id, smxAccountId: choice.id })) {
      await this.saveAccounts([entrant.id]);
    }
  }

  unlink(entrant: Entrant, key: 'playerId' | 'smxAccountId'): void {
    void this.session.runOrTell({ type: 'updateEntrant', entrantId: entrant.id, [key]: null });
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
}
