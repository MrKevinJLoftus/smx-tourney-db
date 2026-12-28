import { Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, Validators } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../../services/auth.service';
import { MessageService } from '../../../services/message.service';
import { ConfirmationDialogComponent } from '../../../shared/components/confirmation-dialog/confirmation-dialog.component';
import { SharedModule } from '../../../shared/shared.module';
import { TournamentStore, TournamentSummary } from '../data/tournament-store';

@Component({
  selector: 'app-tournament-list',
  imports: [SharedModule, RouterModule],
  templateUrl: './tournament-list.component.html',
  styleUrls: ['../runner.scss'],
})
export class TournamentListComponent implements OnInit {
  private readonly store = inject(TournamentStore);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly messageService = inject(MessageService);

  /** Admins see everyone's tournaments, so theirs show the owner. */
  readonly showOwner = inject(AuthService).getIsAdmin();
  readonly tournaments = signal<TournamentSummary[] | null>(null);
  readonly error = signal('');
  readonly isCreating = signal(false);
  readonly name = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] });

  ngOnInit(): void {
    void this.load();
  }

  statusLabel(tournament: TournamentSummary): string {
    return { draft: 'Not started', running: 'Running', submitted: 'Waiting for approval', published: 'Published' }[tournament.status];
  }

  async load(): Promise<void> {
    try {
      this.tournaments.set(await this.store.list());
      this.error.set('');
    } catch (error) {
      this.error.set((error as Error).message);
    }
  }

  async create(): Promise<void> {
    if (!this.name.value.trim() || this.name.invalid || this.isCreating()) return;
    this.isCreating.set(true);
    try {
      await this.router.navigate(['/run', await this.store.create(this.name.value)]);
    } catch (error) {
      this.messageService.show((error as Error).message);
    } finally {
      this.isCreating.set(false);
    }
  }

  remove(tournament: TournamentSummary): void {
    this.dialog
      .open(ConfirmationDialogComponent, {
        data: {
          title: `Delete ${tournament.name}?`,
          message: 'Its entrants, seeds and bracket are deleted for good.',
          confirmText: 'Delete',
        },
      })
      .afterClosed()
      .subscribe(async (confirmed) => {
        if (!confirmed) return;
        try {
          await this.store.remove(tournament.id);
        } catch (error) {
          this.messageService.show((error as Error).message);
        }
        await this.load();
      });
  }
}
