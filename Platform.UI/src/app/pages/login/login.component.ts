import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoModule } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';

/**
 * Login page — I2P-11
 *
 * Behaviour
 * ─────────
 *  OIDC configured (IdP present):
 *    Show a "Continue to sign in" button (and optionally username/password
 *    for display only).  On submit → store returnUrl in sessionStorage,
 *    then call AuthService.login() which starts the Authorization Code + PKCE
 *    flow.  Credentials are always collected by the identity provider.
 *
 *  OIDC NOT configured (local development / Docker):
 *    ⚠ LOCAL / DEVELOPMENT ONLY — documented as such.
 *    Show username + password fields.  On submit → AuthService.platformLogin()
 *    against POST /api/v1/platform/auth/login, store the JWT, then navigate.
 *
 * Return-URL flow
 * ───────────────
 *  authGuard writes `auth.returnUrl` into sessionStorage when it redirects
 *  here.  This component also reads the `returnUrl` query param as a fallback.
 *  CallbackComponent reads and clears `auth.returnUrl` after the IdP redirect.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, TranslocoModule],
  template: `
    <div class="login-page" role="main">
      <div class="login-card">
        <div class="login-brand" aria-hidden="true">
          <img class="login-brand__light" src="brand/advansys-logo.svg" alt="" width="210" height="43" />
          <img class="login-brand__inverse" src="brand/advansys-logo-inverse.png" alt="" width="210" height="53" />
        </div>
        <h1 class="login-heading">{{ 'auth.login.heading' | transloco }}</h1>

        @if (auth.isConfigured()) {
          <!-- OIDC mode: IdP collects credentials ─────────────────────── -->
          <p class="login-oidc-note">{{ 'auth.login.oidcNote' | transloco }}</p>
          <form class="login-form" (ngSubmit)="submitOidc()">
            <div class="form-group">
              <label class="form-label" for="login-username">
                {{ 'auth.login.username' | transloco }}
              </label>
              <input
                id="login-username"
                type="text"
                class="form-input"
                [(ngModel)]="username"
                name="username"
                [attr.aria-label]="'auth.login.username' | transloco"
                disabled
                [placeholder]="'auth.login.oidcUsernamePlaceholder' | transloco"
              />
            </div>
            <div class="form-group">
              <label class="form-label" for="login-password">
                {{ 'auth.login.password' | transloco }}
              </label>
              <input
                id="login-password"
                type="password"
                class="form-input"
                name="password"
                disabled
                [placeholder]="'auth.login.oidcPasswordPlaceholder' | transloco"
              />
            </div>
            <p class="login-oidc-hint">{{ 'auth.login.oidcHint' | transloco }}</p>
            <button type="submit" class="btn-primary login-btn">
              {{ 'auth.login.continueBtn' | transloco }}
            </button>
          </form>

        } @else {
          <!-- Dev login (OIDC not configured) — DEVELOPMENT ONLY ───────── -->
          <div class="dev-banner" role="status">
            ⚠️ {{ 'auth.login.devModeBanner' | transloco }}
          </div>
          <form class="login-form" (ngSubmit)="submitDev()">
            <div class="form-group">
              <label class="form-label" for="dev-username">
                {{ 'auth.login.username' | transloco }}
              </label>
              <input
                id="dev-username"
                type="text"
                class="form-input"
                [(ngModel)]="username"
                name="username"
                required
                [placeholder]="'auth.login.usernamePlaceholder' | transloco"
              />
            </div>
            <div class="form-group">
              <label class="form-label" for="dev-password">
                {{ 'auth.login.password' | transloco }}
              </label>
              <input
                id="dev-password"
                type="password"
                class="form-input"
                [(ngModel)]="devPassword"
                name="password"
                required
                [placeholder]="'auth.login.passwordPlaceholder' | transloco"
              />
            </div>
            @if (devError()) {
              <p class="form-error" role="alert">{{ devError() }}</p>
            }
            <button type="submit" class="btn-primary login-btn" [disabled]="submitting()">
              {{ 'auth.login.loginBtn' | transloco }}
            </button>
          </form>
        }
      </div>
    </div>
  `,
  styles: [`
    .login-page {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100dvh;
      padding: clamp(0.75rem, 4vw, 2rem);
      background: var(--surface-ground);
    }

    .login-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      padding: clamp(1.5rem, 5vw, 2.5rem) clamp(1rem, 4vw, 2.25rem);
      background: var(--surface-card);
      border: 1px solid var(--surface-border);
      border-top: 4px solid var(--surface-inverse, #001d51);
      border-radius: var(--radius-lg, 8px);
      box-shadow: var(--shadow-raised, 0 4px 14px rgb(0 29 81 / 0.06));
      max-width: 440px;
      width: 100%;
    }

    .login-brand {
      display: flex;
      justify-content: center;
      margin-bottom: 0.15rem;
    }

    .login-brand img {
      display: block;
      width: 210px;
      height: auto;
      max-width: 100%;
    }

    .login-brand img.login-brand__inverse {
      display: none;
    }

    :host-context([data-theme='dark']) .login-brand img.login-brand__light,
    :host-context([data-theme='high-contrast']) .login-brand img.login-brand__light {
      display: none;
    }

    :host-context([data-theme='dark']) .login-brand img.login-brand__inverse,
    :host-context([data-theme='high-contrast']) .login-brand img.login-brand__inverse {
      display: block;
    }

    .login-heading {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 600;
      letter-spacing: -0.015em;
      color: var(--heading-color, var(--text-color));
      text-align: center;
    }

    .login-oidc-note {
      margin: 0;
      color: var(--text-color-secondary);
      font-size: 0.9375rem;
      text-align: center;
      line-height: 1.5;
    }

    .login-oidc-hint {
      margin: 0;
      font-size: 0.8125rem;
      color: var(--text-color-secondary);
      font-style: italic;
      text-align: center;
    }

    .dev-banner {
      width: 100%;
      padding: 0.625rem 1rem;
      background: var(--color-warning-surface, color-mix(in srgb, var(--color-warning) 15%, transparent));
      border: 1px solid var(--color-warning-border, var(--color-warning));
      border-radius: 6px;
      font-size: 0.8125rem;
      color: var(--text-color);
      text-align: center;
    }

    .login-form {
      display: flex;
      flex-direction: column;
      gap: 1rem;
      width: 100%;
    }

    .form-group {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
    }

    .form-label {
      font-size: 0.875rem;
      font-weight: 500;
      color: var(--text-color);
    }

    .form-input {
      padding: 0.5rem 0.75rem;
      border: 1px solid var(--surface-border);
      border-radius: var(--radius-md, 6px);
      background: var(--surface-section);
      color: var(--text-color);
      font-size: 0.9375rem;
      transition: border-color 0.15s;

      &:focus {
        outline: var(--focus-ring-width, 2px) solid var(--focus-ring-color, var(--primary-color));
        outline-offset: 1px;
        border-color: var(--primary-color);
      }

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    }

    .form-error {
      margin: 0;
      font-size: 0.875rem;
      color: var(--color-danger, #ef4444);
    }

    .login-btn {
      width: 100%;
      padding: 0.75rem;
      border: none;
      border-radius: var(--radius-sm, 4px);
      background: var(--primary-color);
      color: var(--primary-color-text);
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 0.15s;
      margin-top: 0.5rem;

      &:hover:not(:disabled) { background: var(--primary-hover, var(--primary-color)); }
      &:disabled { opacity: 0.6; cursor: not-allowed; }
    }
  `],
})
export class LoginComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected username = '';
  protected devPassword = '';
  protected readonly submitting = signal(false);
  protected readonly devError = signal<string | null>(null);

  private returnUrl = '/';

  ngOnInit(): void {
    // Prefer query param; fall back to sessionStorage value saved by authGuard
    this.returnUrl =
      this.route.snapshot.queryParamMap.get('returnUrl') ??
      sessionStorage.getItem('auth.returnUrl') ??
      '/';
  }

  /** OIDC mode: hand off to IdP. */
  protected submitOidc(): void {
    // Store returnUrl so CallbackComponent can navigate there after the OIDC redirect
    sessionStorage.setItem('auth.returnUrl', this.returnUrl);
    this.auth.login();
  }

  /**
   * Local / Docker mode (OIDC not configured): authenticate via Platform.I2P login API.
   * Issues a JWT (Sprint-1 residual until IdP/BFF is wired).
   */
  protected async submitDev(): Promise<void> {
    if (!this.username.trim()) {
      this.devError.set('Username is required.');
      return;
    }
    if (!this.devPassword) {
      this.devError.set('Password is required.');
      return;
    }

    this.submitting.set(true);
    this.devError.set(null);

    try {
      await this.auth.platformLogin(this.username.trim(), this.devPassword);
      sessionStorage.removeItem('auth.returnUrl');
      await this.router.navigateByUrl(this.returnUrl, { replaceUrl: true });
    } catch (err) {
      this.devError.set(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      this.submitting.set(false);
    }
  }
}
