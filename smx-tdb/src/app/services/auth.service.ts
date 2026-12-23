import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subject, Observable } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';
import { throwError } from 'rxjs';
import { AuthData, LoginResponse, UserAccount, UserRoles } from '../models/general';
import { MessageService } from '../services/message.service';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private isAuthenticated = false;
  private isAdmin = false;
  private isOrganizer = false;
  private token?: string | null;
  private tokenTimer: any;
  private userId?: string | null;
  private authStatusListener = new Subject<boolean>();

  constructor(
    private http: HttpClient,
    private router: Router,
    private messageService: MessageService
  ) { }

  getToken() {
    return this.token;
  }

  getUserId() {
    return this.userId;
  }

  getIsAuthenticated() {
    return this.isAuthenticated;
  }

  getIsAdmin() {
    return this.isAdmin;
  }

  /** Organizers and admins can create and run tournaments. */
  getCanRunTournaments() {
    return this.isAdmin || this.isOrganizer;
  }

  /** Request options that sign a request as the current user. */
  authOptions() {
    return { headers: { Authorization: `Bearer ${this.token}` } };
  }

  getAuthStatusListener() {
    return this.authStatusListener.asObservable();
  }

  /**
   * Attempt to log the user in.
   * Will always redirect user to home page.
   * Returns an Observable that can be subscribed to for loading state management.
   */
  login(authData: AuthData): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(
      `${environment.apiUrl}/user/login`, authData)
      .pipe(
        tap((response) => {
          if (response.token) {
            const token = response.token;
            this.token = token;
            const expiresInDuration = response.expiresIn;
            this.loginSetup(expiresInDuration, response.userId, token, response);
            this.messageService.show('Login successful.');
          } else {
            this.logout(false);
            this.messageService.show('Your email or password was incorrect. Please try again.');
          }
        }),
        catchError((error) => {
          console.error(error);
          this.messageService.show('Your email or password was incorrect. Please try again.');
          this.logout(false);
          return throwError(() => error);
        })
      );
  }

  /**
   * Create a new user. If skipAutoLogin is true, the user will not be automatically logged in.
   * This is useful for super admins creating other users.
   */
  createUser(email: string, password: string, skipAutoLogin: boolean = false, isOrganizer: boolean = false) {
    const authData = {email, password, isOrganizer};
    return this.http.post<LoginResponse>(
      `${environment.apiUrl}/user/signUp`, authData)
      .subscribe({ next: (response) => {
        if (skipAutoLogin) {
          this.messageService.show('User created successfully!');
        } else {
          const token = response.token;
          this.token = token;
          if (token) {
            const expiresInDuration = response.expiresIn;
            this.loginSetup(expiresInDuration, response.userId, token, response);
          }
        }
    }, error: (e) => {
      console.error(e);
      this.messageService.show('Something went wrong.');
    }});
  }

  /**
   * Update the current user's password.
   * Requires authentication.
   */
  updatePassword(currentPassword: string, newPassword: string) {
    return this.http.post<{message: string}>(
      `${environment.apiUrl}/user/updatePassword`,
      { currentPassword, newPassword }
    );
  }

  /** Admin-only: every account with its roles. */
  getUsers(): Observable<UserAccount[]> {
    return this.http.get<UserAccount[]>(`${environment.apiUrl}/user`, this.authOptions());
  }

  /** Admin-only: grant or remove the organizer role. */
  setOrganizer(userId: number, isOrganizer: boolean): Observable<UserAccount> {
    return this.http.put<UserAccount>(
      `${environment.apiUrl}/user/${userId}/organizer`, { isOrganizer }, this.authOptions());
  }

  autoAuthUser() {
    const authInformation = this.getAuthData();
    if (!authInformation) {
      this.authStatusListener.next(false);
      return;
    }
    const now = new Date();
    const expiresIn = authInformation.expirationDate.getTime() - now.getTime();
    if (expiresIn > 0) {
      this.token = authInformation.token;
      this.isAuthenticated = true;
      this.userId = authInformation.userId;
      this.setRoles(authInformation);
      this.setAuthTimer(expiresIn / 1000);
      this.authStatusListener.next(true);
      this.refreshRoles();
    }
  }

  /** Picks up roles granted or removed since the last login. */
  private refreshRoles() {
    this.http.get<UserRoles>(`${environment.apiUrl}/user/me`, this.authOptions()).subscribe({
      next: (roles) => {
        if (!this.isAuthenticated) return;
        this.setRoles(roles);
        this.saveRoles(roles);
        this.authStatusListener.next(true);
      },
      // Offline, or the server is down: keep the saved roles.
      error: () => undefined
    });
  }

  private setRoles({ isAdmin, isOrganizer }: UserRoles) {
    this.isAdmin = isAdmin;
    this.isOrganizer = isOrganizer;
  }

  private saveRoles({ isAdmin, isOrganizer }: UserRoles) {
    localStorage.setItem('isAdmin', String(isAdmin));
    localStorage.setItem('isOrganizer', String(isOrganizer));
  }

  logout(navigateAway: boolean = true) {
    const wasAuthenticated = this.isAuthenticated === true;
    this.token = null;
    this.isAuthenticated = false;
    this.setRoles({ isAdmin: false, isOrganizer: false });
    this.authStatusListener.next(false);
    clearTimeout(this.tokenTimer);
    this.clearAuthData();
    if (navigateAway) {
      this.router.navigate(['/']);
    }
    if (wasAuthenticated) {
      this.messageService.show('Logout successful.');
    }
  }

  private loginSetup(expiresInDuration: number, userId: string, token: string, roles: UserRoles) {
    this.setAuthTimer(expiresInDuration);
    this.isAuthenticated = true;
    this.setRoles(roles);
    this.userId = userId;
    this.authStatusListener.next(true);
    const now = new Date();
    const expirationDate = new Date(now.getTime() + expiresInDuration * 1000);
    this.saveAuthData(token, expirationDate, this.userId, roles);
    this.postLoginNavigation();
  }

  private setAuthTimer(duration: number) {
    this.tokenTimer = setTimeout(() => {
      this.logout(true);
    }, duration * 1000);
  }

  private saveAuthData(token: string, expirationDate: Date, userId: string, roles: UserRoles) {
    localStorage.setItem('token', token);
    localStorage.setItem('expiration', expirationDate.toISOString());
    localStorage.setItem('userId', userId);
    this.saveRoles(roles);
  }

  private clearAuthData() {
    localStorage.removeItem('token');
    localStorage.removeItem('expiration');
    localStorage.removeItem('userId');
    localStorage.removeItem('isAdmin');
    localStorage.removeItem('isOrganizer');
  }

  private getAuthData() {
    const token = localStorage.getItem('token');
    const expirationDate = localStorage.getItem('expiration');
    const userId = localStorage.getItem('userId');
    if (!token || !expirationDate) {
      return;
    }
    return {
      token,
      expirationDate: new Date(expirationDate),
      userId,
      isAdmin: localStorage.getItem('isAdmin') === 'true',
      isOrganizer: localStorage.getItem('isOrganizer') === 'true'
    };
  }

  private postLoginNavigation() {
    this.router.navigate(['/']);
  }
}
