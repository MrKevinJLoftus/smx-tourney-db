import { Injectable } from '@angular/core';
import { CanActivate, ActivatedRouteSnapshot, RouterStateSnapshot, Router } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '../../services/auth.service';

@Injectable({
  providedIn: 'root'
})
export class AuthGuard implements CanActivate {
  constructor(private authService: AuthService, private router: Router) {}
  canActivate(
    route: ActivatedRouteSnapshot,
    state: RouterStateSnapshot):
      boolean | Observable<boolean> | Promise<boolean> {
    // return true means the route is accessible
    // returning false means the route is restricted
    // `requires` in the route data can ask for a role as well as a login
    const requires = route.data['requires'];
    const isAllowed = this.authService.getIsAuthenticated()
      && (requires !== 'admin' || this.authService.getIsAdmin())
      && (requires !== 'organizer' || this.authService.getCanRunTournaments());
    if (!isAllowed) {
      this.router.navigate(['/']);
      return false;
    }
    return true;
  }
}
