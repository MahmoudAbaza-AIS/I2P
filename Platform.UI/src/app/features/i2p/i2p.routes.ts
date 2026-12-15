import { Routes } from '@angular/router';
import { roleGuard } from '../../core/auth/auth.guard';

/**
 * Lazy-loaded routes for the I2P (Integration) feature area.
 *
 * Role mapping (I2P-12):
 *  health          → Integration.Reader | Integration.Operator | Integration.Admin
 *  platform-health → Integration.Reader | Integration.Operator | Integration.Admin
 *  exchanges       → Integration.Operator | Integration.Admin
 *
 * Roles are read from OIDC ID-token claims or the platform JWT issued by
 * POST /api/v1/platform/auth/login.
 *
 * Full role-mapping table: Platform.Docs/security/DASHBOARD_ROLE_MAPPING.md
 */
export const I2P_ROUTES: Routes = [
  {
    path: '',
    redirectTo: 'health',
    pathMatch: 'full',
  },
  {
    path: 'health',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/health/health-page.component').then(
        (m) => m.HealthPageComponent
      ),
    title: 'Integration Health — Platform UI',
  },
  {
    path: 'exchanges',
    canActivate: [
      roleGuard('Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/exchanges/exchanges-page.component').then(
        (m) => m.ExchangesPageComponent
      ),
    title: 'Exchange History — Platform UI',
  },
  {
    path: 'platform-health',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/platform-health/platform-health-page.component').then(
        (m) => m.PlatformHealthPageComponent
      ),
    title: 'Platform Connection Health — Platform UI',
  },
];
