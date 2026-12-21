import { Routes } from '@angular/router';
import { homeRedirectGuard, pageGuard } from '../../core/auth/navigation-access';

/**
 * Lazy-loaded routes for the I2P (Integration) feature area.
 *
 * Access follows the signed-in account's role:
 *  health / platform-health → Administrator, Operator, Viewer, and Integration roles
 *  exchanges                → Administrator, Operator, and Integration.Operator
 *  connectors               → every signed-in account, including Executive and Manager
 */
export const I2P_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [homeRedirectGuard],
    children: [],
  },
  {
    path: 'health',
    canActivate: [pageGuard('integration-health')],
    loadComponent: () =>
      import('./pages/health/health-page.component').then(
        (m) => m.HealthPageComponent
      ),
    title: 'i2p.health.title',
  },
  {
    path: 'exchanges',
    canActivate: [pageGuard('exchanges')],
    loadComponent: () =>
      import('./pages/exchanges/exchanges-page.component').then(
        (m) => m.ExchangesPageComponent
      ),
    title: 'i2p.exchanges.title',
  },
  {
    path: 'platform-health',
    canActivate: [pageGuard('platform-health')],
    loadComponent: () =>
      import('./pages/platform-health/platform-health-page.component').then(
        (m) => m.PlatformHealthPageComponent
      ),
    title: 'i2p.platformHealth.title',
  },
  {
    path: 'connectors',
    pathMatch: 'full',
    canActivate: [pageGuard('connectors')],
    loadComponent: () =>
      import('./pages/connectors/connectors-page.component').then(
        (m) => m.ConnectorsPageComponent
      ),
    title: 'i2p.connectors.center.title',
  },
  {
    path: 'connectors/instances/:id',
    canActivate: [pageGuard('connectors')],
    loadComponent: () =>
      import('./pages/connectors/configured-connector-detail-page.component').then(
        (m) => m.ConfiguredConnectorDetailPageComponent
      ),
    title: 'i2p.connectors.center.detail.pageTitle',
  },
  {
    path: 'connectors/api',
    canActivate: [pageGuard('connectors')],
    loadComponent: () =>
      import('./pages/connectors/api-connectors-page.component').then(
        (m) => m.ApiConnectorsPageComponent
      ),
    title: 'i2p.connectors.api.title',
  },
  {
    path: 'connectors/api/:id',
    canActivate: [pageGuard('connectors')],
    loadComponent: () =>
      import('./pages/connectors/api-connector-detail-page.component').then(
        (m) => m.ApiConnectorDetailPageComponent
      ),
    title: 'i2p.connectors.api.detail.title',
  },
  {
    path: 'connectors/http-api',
    canActivate: [pageGuard('connectors')],
    loadComponent: () =>
      import('./pages/connectors/http-api-instances-page.component').then(
        (m) => m.HttpApiInstancesPageComponent
      ),
    title: 'i2p.connectors.httpApi.title',
  },
  {
    path: 'connectors/http-api/:id',
    canActivate: [pageGuard('connectors')],
    loadComponent: () =>
      import('./pages/connectors/http-api-instance-detail-page.component').then(
        (m) => m.HttpApiInstanceDetailPageComponent
      ),
    title: 'i2p.connectors.httpApi.detail.title',
  },
];
