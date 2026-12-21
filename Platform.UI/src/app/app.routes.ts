import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { homeRedirectGuard, pageGuard } from './core/auth/navigation-access';

export const routes: Routes = [
  // ── OIDC callback ───────────────────────────────────────────────────
  {
    path: 'callback',
    // angular-oauth2-oidc handles the code exchange on
    // loadDiscoveryDocumentAndTryLogin(); redirect to returnUrl after completion.
    loadComponent: () =>
      import('./pages/callback/callback.component').then(
        (m) => m.CallbackComponent
      ),
  },

  // ── Login page (accessible without auth) ────────────────────────────
  {
    path: 'login',
    loadComponent: () =>
      import('./pages/login/login.component').then((m) => m.LoginComponent),
    title: 'auth.login.heading',
  },

  // ── Unauthorized page (accessible without auth) ──────────────────────
  {
    path: 'unauthorized',
    loadComponent: () =>
      import('./pages/unauthorized/unauthorized.component').then(
        (m) => m.UnauthorizedComponent
      ),
    title: 'auth.unauthorized.heading',
  },

  // ── Config-required page (no auth) ──────────────────────────────────
  {
    path: 'config-required',
    loadComponent: () =>
      import('./pages/config-required/config-required.component').then(
        (m) => m.ConfigRequiredComponent
      ),
  },

  // ── Shell with auth guard ────────────────────────────────────────────
  {
    path: '',
    loadComponent: () =>
      import('./layout/shell.component').then((m) => m.ShellComponent),
    canActivate: [authGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        canActivate: [homeRedirectGuard],
        children: [],
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings-page.component').then(
            (m) => m.SettingsPageComponent
          ),
        title: 'settings.title',
      },
      {
        path: 'i2p',
        loadChildren: () =>
          import('./features/i2p/i2p.routes').then((m) => m.I2P_ROUTES),
      },
      {
        path: 'executive',
        canActivate: [pageGuard('executive')],
        loadComponent: () =>
          import('./features/executive/executive-overview.page').then(
            (m) => m.ExecutiveOverviewPage
          ),
        title: 'executive.title',
      },
      {
        path: 'symbol-designer',
        loadChildren: () =>
          import('./features/symbol-designer/symbol-designer.routes').then(
            (m) => m.SYMBOL_DESIGNER_ROUTES
          ),
      },
    ],
  },

  // ── Catch-all ────────────────────────────────────────────────────────
  {
    path: '**',
    redirectTo: '',
  },
];
