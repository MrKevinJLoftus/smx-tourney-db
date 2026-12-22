import { Component, OnInit } from '@angular/core';
import { UserAccount } from '../../../models/general';
import { AuthService } from '../../../services/auth.service';
import { MessageService } from '../../../services/message.service';
import { SharedModule } from '../../../shared/shared.module';

/** Lets an admin choose which accounts can run tournaments. */
@Component({
  selector: 'app-user-roles',
  imports: [SharedModule],
  template: `
    <h2>Accounts</h2>
    <p>Organizers can create and run their own tournaments. Admins can run any tournament.</p>
    <p *ngIf="error">{{ error }}</p>
    <div *ngFor="let user of users" class="user-row">
      <span class="email">{{ user.email }}</span>
      <span *ngIf="user.isAdmin; else toggle">Admin</span>
      <ng-template #toggle>
        <mat-slide-toggle [checked]="user.isOrganizer" [disabled]="savingId === user.id" (change)="setOrganizer(user, $event.checked)">
          Organizer
        </mat-slide-toggle>
      </ng-template>
    </div>
    <button mat-button type="button" (click)="load()">Refresh list</button>
  `,
  styles: `
    :host { display: block; padding: 16px; }
    .user-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; min-height: 48px; }
    .email { overflow-wrap: anywhere; }
  `
})
export class UserRolesComponent implements OnInit {
  users: UserAccount[] = [];
  savingId: number | null = null;
  error = '';

  constructor(private authService: AuthService, private messageService: MessageService) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.authService.getUsers().subscribe({
      next: (users) => {
        this.users = users;
        this.error = '';
      },
      error: () => (this.error = 'The accounts could not be loaded.')
    });
  }

  setOrganizer(user: UserAccount, isOrganizer: boolean): void {
    this.savingId = user.id;
    this.authService.setOrganizer(user.id, isOrganizer).subscribe({
      next: (updated) => {
        Object.assign(user, updated);
        this.savingId = null;
      },
      error: (e) => {
        this.savingId = null;
        this.messageService.show(e?.error?.message || 'The role could not be changed.');
        this.load();
      }
    });
  }
}
