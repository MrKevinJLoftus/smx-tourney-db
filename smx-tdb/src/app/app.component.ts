import { Component } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, RouterModule, RouterOutlet } from '@angular/router';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatIconModule } from '@angular/material/icon';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatListModule } from '@angular/material/list';
import { CommonModule } from '@angular/common';
import { Route } from './models/general';
import { Title } from '@angular/platform-browser';
import { AuthService } from './services/auth.service';
import { LoadingService } from './services/loading.service';
import { TournamentApprovalsService } from './services/tournament-approvals.service';
import { filter, map } from 'rxjs';
import { ReactiveFormsModule } from '@angular/forms';

@Component({
  selector: 'app-root',
  imports: [
    CommonModule,
    RouterOutlet,
    RouterModule,
    MatToolbarModule,
    MatProgressSpinner,
    MatIconModule,
    MatSidenavModule,
    MatListModule,
    ReactiveFormsModule
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  title = 'smx-tdb';
  isLoading = false;
  isAuthenticated = false;
  routes: Route[] = [
    { url: "/", text: "Home", icon: "home" },
    { url: "/browse", text: "Browse", icon: "list" },
    { url: "/leaderboard", text: "Leaderboard", icon: "leaderboard" },
    { url: "/weekly-challenge", text: "Weekly", icon: "emoji_events" },
    { url: "/compare", text: "Compare", icon: "compare_arrows" },
    { url: "/protect-veto", text: "Protect/Veto", icon: "query_stats" },
    { url: "/seed-generator", text: "Seeds", icon: "format_list_numbered" }
  ];
  organizerRoute: Route = { url: '/run', text: 'Run Tournament', icon: 'account_tree' };
  adminRoutes: Route[] = [
    { url: '/admin-panel', text: 'Admin', icon: 'admin_panel_settings' },
    { url: '/super-admin-panel', text: 'Accounts', icon: 'manage_accounts' }
  ];
  passwordRoute: Route = { url: "/update-password", text: "Change Pw", icon: "lock" };
  accessibleRoutes: Route[] = this.routes;
  constructor(
    private router: Router,
    private titleService: Title,
    private activatedRoute: ActivatedRoute,
    private authService: AuthService,
    private loadingService: LoadingService,
    public approvals: TournamentApprovalsService
  ) {
      // subscribe to loading status
      this.loadingService.getIsLoadingListener().subscribe(res => {
        this.isLoading = res;
      });
      // subscribe to auth changes
      this.authService.getAuthStatusListener().subscribe(res => {
        this.isAuthenticated = res;
        this.approvals.refresh();
        if (this.isAuthenticated) {
          // When authenticated: add what the user's roles allow, but exclude Login
          this.accessibleRoutes = [
            ...this.routes.filter(route => route.url !== '/login'),
            ...(this.authService.getCanRunTournaments() ? [this.organizerRoute] : []),
            ...(this.authService.getIsAdmin() ? this.adminRoutes : []),
            this.passwordRoute
          ];
        } else {
          // When not authenticated: show all public routes including Login
          this.accessibleRoutes = [...this.routes];
        }
      });
      // attempt to auto-auth user
      this.authService.autoAuthUser();
      // handle title changes
      this.router.events
      .pipe(
        filter(event => event instanceof NavigationEnd),
        map(() => {
          const child = this.activatedRoute.firstChild;
          return (child && child.snapshot.data['title']) || '';
        })
      ).subscribe((title: string) => {
        this.titleService.setTitle(`${title} | ${this.title}`);
      });
    }

  navigateHome() {
    this.router.navigate(['/']);
  }

  logout() {
    this.authService.logout(true);
  }
}
