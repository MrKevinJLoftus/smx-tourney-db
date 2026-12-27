import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Command, Entrant } from 'tourney-engine';
import { MessageService } from '../../../services/message.service';
import { LinkDialogComponent, LinkDialogData } from '../entrants-stage/link-dialog.component';
import { EntrantLookupService, PlayerMatch } from './entrant-lookup.service';
import { TournamentSession } from './tournament-session';

/** Links entrants to players on this site and to SMX accounts. */
@Injectable()
export class EntrantLinker {
  private readonly session = inject(TournamentSession);
  private readonly lookup = inject(EntrantLookupService);
  private readonly messageService = inject(MessageService);
  private readonly dialog = inject(MatDialog);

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
