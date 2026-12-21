import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { AuthService } from './auth.service';

export type AppPage =
  | 'executive'
  | 'integration-health'
  | 'platform-health'
  | 'exchanges'
  | 'connectors'
  | 'symbol-designer'
  | 'settings';

const ADMIN_ROLES = ['Administrator', 'Integration.Admin'];
const INTEGRATION_READ_ROLES = ['Integration.Reader', 'Integration.Operator', 'Integration.Admin'];
const OPERATIONS_ROLES = ['Operator', 'Viewer'];

function isAdmin(auth: AuthService): boolean {
  return auth.hasRole(...ADMIN_ROLES);
}

/** Pages each signed-in role is allowed to open. */
export function canAccessPage(auth: AuthService, page: AppPage): boolean {
  if (page === 'settings' || page === 'symbol-designer' || page === 'connectors') {
    return auth.isAuthenticated();
  }

  if (isAdmin(auth)) {
    return true;
  }

  const integrationUser = auth.hasRole(...INTEGRATION_READ_ROLES, ...OPERATIONS_ROLES);

  switch (page) {
    case 'executive':
      return auth.hasRole('Executive') || integrationUser;
    case 'integration-health':
    case 'platform-health':
      return integrationUser;
    case 'exchanges':
      return auth.hasRole('Integration.Operator', 'Operator');
    default:
      return false;
  }
}

export function homePath(auth: AuthService): string {
  if (canAccessPage(auth, 'integration-health')) {
    return '/i2p/health';
  }
  if (canAccessPage(auth, 'executive')) {
    return '/executive';
  }
  return '/i2p/connectors';
}

export function pageGuard(page: AppPage): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);

    if (!auth.isAuthenticated()) {
      sessionStorage.setItem('auth.returnUrl', state.url);
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }

    if (canAccessPage(auth, page)) {
      return true;
    }

    return router.createUrlTree([homePath(auth)]);
  };
}

export const homeRedirectGuard: CanActivateFn = (): UrlTree => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return router.createUrlTree([homePath(auth)]);
};
