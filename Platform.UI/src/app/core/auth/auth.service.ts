import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { AuthConfig, OAuthService } from 'angular-oauth2-oidc';
import { RUNTIME_CONFIG } from '../config/runtime-config.loader';

export type AuthState = 'unconfigured' | 'unauthenticated' | 'authenticated' | 'error';

const PLATFORM_TOKEN_KEY = 'auth.platformToken';
const PLATFORM_USER_KEY = 'auth.platformUser';

/** Long-form role claim emitted by some JWT libraries / .NET defaults. */
const MS_ROLE_CLAIM = 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role';

interface PlatformLoginResponse {
  accessToken: string;
  expiresAtUtc: string;
  tokenType: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly oauthService = inject(OAuthService);
  private readonly config = inject(RUNTIME_CONFIG);

  /** Whether an OIDC authority is configured at runtime. */
  readonly isConfigured: Signal<boolean> = computed(
    () => !!this.config.oidc.authority && !!this.config.oidc.clientId
  );

  private readonly _authState = signal<AuthState>('unauthenticated');

  readonly authState: Signal<AuthState> = this._authState.asReadonly();
  readonly isAuthenticated: Signal<boolean> = computed(
    () => this._authState() === 'authenticated'
  );

  /** Display name / username for the current platform JWT session (local login). */
  readonly currentUserName: Signal<string | null> = computed(() => {
    if (!this.isAuthenticated()) {
      return null;
    }
    if (this.isConfigured()) {
      const claims = this.oauthService.getIdentityClaims() as Record<string, unknown> | null;
      const name = claims?.['name'] ?? claims?.['preferred_username'] ?? claims?.['sub'];
      return typeof name === 'string' ? name : null;
    }
    return sessionStorage.getItem(PLATFORM_USER_KEY);
  });

  /**
   * Initialise OIDC discovery + silent login attempt, or restore a platform JWT session.
   * Call once from app.config.ts APP_INITIALIZER (after runtime config is loaded).
   */
  async initialize(): Promise<void> {
    if (!this.isConfigured()) {
      if (sessionStorage.getItem(PLATFORM_TOKEN_KEY)) {
        this._authState.set('authenticated');
      } else {
        this._authState.set('unauthenticated');
      }
      return;
    }

    const oidc = this.config.oidc;

    const authConfig: AuthConfig = {
      issuer: oidc.authority,
      clientId: oidc.clientId,
      redirectUri: window.location.origin + '/callback',
      responseType: 'code',
      scope: oidc.scopes,
      requireHttps: oidc.requireHttps,
      useSilentRefresh: false,
      showDebugInformation: !isProduction(),
      sessionChecksEnabled: false,
      clearHashAfterLogin: true,
      oidc: true,
      customQueryParams: oidc.audience
        ? { audience: oidc.audience }
        : undefined,
    };

    this.oauthService.configure(authConfig);
    this.oauthService.setStorage(sessionStorage);

    try {
      await this.oauthService.loadDiscoveryDocumentAndTryLogin();

      if (this.oauthService.hasValidAccessToken()) {
        this._authState.set('authenticated');
      } else {
        this._authState.set('unauthenticated');
      }
    } catch (err) {
      console.error('[AuthService] OIDC initialisation failed:', err);
      this._authState.set('error');
    }
  }

  /** Redirect to OIDC provider for login (AuthCode + PKCE). */
  login(): void {
    if (!this.isConfigured()) {
      console.warn('[AuthService] Cannot login — OIDC not configured.');
      return;
    }
    this.oauthService.initCodeFlow();
  }

  /**
   * Platform local login against POST /platform/auth/login (Sprint-1 residual until IdP).
   * Stores the issued JWT for the auth interceptor.
   */
  async platformLogin(username: string, password: string): Promise<void> {
    if (this.isConfigured()) {
      console.warn('[AuthService] platformLogin() ignored — OIDC is configured.');
      return;
    }

    const response = await fetch(`${this.config.apiBaseUrl}/platform/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username, password }),
    });

    if (!response.ok) {
      let message = 'Invalid username or password.';
      try {
        const body = (await response.json()) as { error?: string; title?: string; detail?: string };
        message = body.error ?? body.detail ?? body.title ?? message;
      } catch {
        // keep default message
      }
      throw new Error(message);
    }

    const body = (await response.json()) as PlatformLoginResponse;
    if (!body.accessToken) {
      throw new Error('Login succeeded but no access token was returned.');
    }

    sessionStorage.setItem(PLATFORM_TOKEN_KEY, body.accessToken);
    sessionStorage.setItem(PLATFORM_USER_KEY, username);
    this._authState.set('authenticated');
  }

  /**
   * @deprecated Prefer {@link platformLogin}. Offline session without an API token.
   * Role guards will reject this session for role-protected routes.
   */
  devLogin(username = 'dev-user'): void {
    if (this.isConfigured()) {
      console.warn('[AuthService] devLogin() called but OIDC IS configured — ignoring.');
      return;
    }
    sessionStorage.setItem(PLATFORM_USER_KEY, username);
    this._authState.set('authenticated');
  }

  /** Clear tokens; best-effort audit logout against the platform API for local JWT sessions. */
  async logout(): Promise<void> {
    const platformToken = sessionStorage.getItem(PLATFORM_TOKEN_KEY);
    if (platformToken && !this.isConfigured()) {
      try {
        await fetch(`${this.config.apiBaseUrl}/platform/auth/logout`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${platformToken}`,
          },
        });
      } catch {
        // Client logout must proceed even if the audit call fails.
      }
    }

    sessionStorage.removeItem(PLATFORM_USER_KEY);
    sessionStorage.removeItem(PLATFORM_TOKEN_KEY);
    sessionStorage.removeItem('auth.devSession');
    sessionStorage.removeItem('auth.devUser');
    sessionStorage.removeItem('auth.returnUrl');

    if (this.isConfigured()) {
      this.oauthService.logOut();
    }

    this._authState.set('unauthenticated');
  }

  /** Returns the raw access token (OIDC or platform JWT), or null. */
  getAccessToken(): string | null {
    const oidcToken = this.oauthService.getAccessToken();
    if (oidcToken) {
      return oidcToken;
    }
    return sessionStorage.getItem(PLATFORM_TOKEN_KEY);
  }

  /**
   * Checks whether the current user has at least one of the specified roles.
   * OIDC: reads `roles` from the ID token.
   * Platform JWT: reads `role` / long-form role claims from the access token payload.
   */
  hasRole(...roles: string[]): boolean {
    const userRoles = this.getRoleNames();
    return roles.some((r) => userRoles.includes(r));
  }

  /**
   * Called by the OIDC callback route to complete the login flow.
   * angular-oauth2-oidc handles the code exchange automatically on
   * loadDiscoveryDocumentAndTryLogin(); this method updates internal state.
   */
  completeLogin(): void {
    if (this.oauthService.hasValidAccessToken()) {
      this._authState.set('authenticated');
    }
  }

  private getRoleNames(): string[] {
    if (this.isConfigured()) {
      const claims = this.oauthService.getIdentityClaims() as Record<string, unknown> | null;
      if (!claims) return [];
      return normalizeClaimRoles(claims['roles'] ?? claims['role']);
    }

    const token = sessionStorage.getItem(PLATFORM_TOKEN_KEY);
    if (!token) return [];

    const payload = decodeJwtPayload(token);
    if (!payload) return [];

    return [
      ...normalizeClaimRoles(payload['role']),
      ...normalizeClaimRoles(payload['roles']),
      ...normalizeClaimRoles(payload[MS_ROLE_CLAIM]),
    ];
  }
}

function normalizeClaimRoles(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string');
  }
  if (typeof value === 'string' && value.length > 0) {
    return [value];
  }
  return [];
}

/** Decode JWT payload without verifying signature (UI role checks only; API validates). */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isProduction(): boolean {
  // Angular sets this at build time; fall back to hostname check.
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (globalThis as any)['ngDevMode'] === false;
  } catch {
    return window.location.hostname !== 'localhost';
  }
}
