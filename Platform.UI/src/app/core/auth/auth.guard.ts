import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router, RouterStateSnapshot } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Route guard for authenticated areas.
 *
 * - Unauthenticated (OIDC or platform JWT): redirect to /login?returnUrl=…
 * - Authenticated: allow.
 */
export const authGuard: CanActivateFn = (
  _route: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    sessionStorage.setItem('auth.returnUrl', state.url);
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }

  return true;
};

/**
 * Role-based access guard factory (I2P-12).
 *
 * Usage:  canActivate: [roleGuard('Integration.Reader', 'Integration.Operator')]
 *
 * Requires authentication, then allows when the user holds at least one of the
 * given roles (from OIDC ID-token claims or the platform JWT `role` claims).
 */
export function roleGuard(...roles: string[]): CanActivateFn {
  return (_route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => {
    const auth = inject(AuthService);
    const router = inject(Router);

    if (!auth.isAuthenticated()) {
      sessionStorage.setItem('auth.returnUrl', state.url);
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }

    if (auth.hasRole(...roles)) {
      return true;
    }

    return router.createUrlTree(['/unauthorized']);
  };
}

/** Forces login when OIDC is configured; otherwise redirects to config-required. */
export const requireConfiguredAuthGuard: CanActivateFn = (
  _route: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isConfigured()) {
    return router.createUrlTree(['/config-required']);
  }

  if (!auth.isAuthenticated()) {
    sessionStorage.setItem('auth.returnUrl', state.url);
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }

  return true;
};
