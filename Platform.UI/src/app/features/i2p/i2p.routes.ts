import { Routes } from '@angular/router';
import { roleGuard } from '../../core/auth/auth.guard';

/**
 * Lazy-loaded routes for the I2P (Integration) feature area.
 *
 * Role mapping (I2P-12):
 *  health          → Integration.Reader | Integration.Operator | Integration.Admin
 *  platform-health → Integration.Reader | Integration.Operator | Integration.Admin
 *  exchanges       → Integration.Operator | Integration.Admin
 *  connectors/api       → Integration.Reader | Integration.Operator | Integration.Admin (import: Admin)
 *  connectors/http-api  → Integration.Reader | Integration.Operator | Integration.Admin (manage/approve: Admin)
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
    title: 'i2p.health.title',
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
    title: 'i2p.exchanges.title',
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
    title: 'i2p.platformHealth.title',
  },
  {
    path: 'connectors',
    pathMatch: 'full',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/connectors/connectors-page.component').then(
        (m) => m.ConnectorsPageComponent
      ),
    title: 'i2p.connectors.center.title',
  },
  {
    path: 'connectors/instances/:id',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/connectors/configured-connector-detail-page.component').then(
        (m) => m.ConfiguredConnectorDetailPageComponent
      ),
    title: 'i2p.connectors.center.detail.pageTitle',
  },
  {
    path: 'connectors/api',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/connectors/api-connectors-page.component').then(
        (m) => m.ApiConnectorsPageComponent
      ),
    title: 'i2p.connectors.api.title',
  },
  {
    path: 'connectors/api/:id',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/connectors/api-connector-detail-page.component').then(
        (m) => m.ApiConnectorDetailPageComponent
      ),
    title: 'i2p.connectors.api.detail.title',
  },
  {
    path: 'connectors/http-api',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/connectors/http-api-instances-page.component').then(
        (m) => m.HttpApiInstancesPageComponent
      ),
    title: 'i2p.connectors.httpApi.title',
  },
  {
    path: 'connectors/http-api/:id',
    canActivate: [
      roleGuard('Integration.Reader', 'Integration.Operator', 'Integration.Admin'),
    ],
    loadComponent: () =>
      import('./pages/connectors/http-api-instance-detail-page.component').then(
        (m) => m.HttpApiInstanceDetailPageComponent
      ),
    title: 'i2p.connectors.httpApi.detail.title',
  },
];
