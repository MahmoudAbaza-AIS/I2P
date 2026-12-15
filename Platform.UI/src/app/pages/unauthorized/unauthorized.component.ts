import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoModule } from '@jsverse/transloco';

/**
 * Standalone page shown when the user lacks permission to access a resource.
 * Reached by:
 *  - PlatformApiClient on 403 (direct navigation — future, reserved)
 *  - roleGuard when the user lacks the required role
 *
 * This is a full-page variant of UnauthorizedStateComponent; that component
 * remains available for in-page "section not available" use cases.
 */
@Component({
  selector: 'app-unauthorized',
  standalone: true,
  imports: [TranslocoModule],
  template: `
    <div class="unauthorized-page" role="main">
      <div class="unauthorized-card">
        <div class="unauthorized-icon" aria-hidden="true">🔒</div>
        <h1 class="unauthorized-heading">{{ 'auth.unauthorized.heading' | transloco }}</h1>
        <p class="unauthorized-message">{{ 'auth.unauthorized.message' | transloco }}</p>
        <div class="unauthorized-actions">
          <button type="button" class="btn-primary" (click)="goBack()">
            {{ 'auth.unauthorized.goBack' | transloco }}
          </button>
          <button type="button" class="btn-secondary" (click)="goHome()">
            {{ 'auth.unauthorized.goHome' | transloco }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .unauthorized-page {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100dvh;
      padding: 2rem;
      background: var(--surface-ground);
    }

    .unauthorized-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      padding: 3rem 2.5rem;
      background: var(--surface-card);
      border: 1px solid var(--surface-border);
      border-radius: 12px;
      max-width: 480px;
      width: 100%;
      text-align: center;
    }

    .unauthorized-icon {
      font-size: 3.5rem;
    }

    .unauthorized-heading {
      margin: 0;
      font-size: 1.75rem;
      font-weight: 700;
      color: var(--text-color);
    }

    .unauthorized-message {
      margin: 0;
      color: var(--text-color-secondary);
      font-size: 1rem;
      line-height: 1.6;
      max-width: 36ch;
    }

    .unauthorized-actions {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
      justify-content: center;
      margin-top: 0.5rem;
    }

    .btn-primary,
    .btn-secondary {
      padding: 0.625rem 1.5rem;
      border: none;
      border-radius: 6px;
      font-size: 0.9375rem;
      font-weight: 500;
      cursor: pointer;
      transition: opacity 0.15s;

      &:hover { opacity: 0.85; }
    }

    .btn-primary {
      background: var(--primary-color);
      color: var(--primary-color-text);
    }

    .btn-secondary {
      background: var(--surface-section);
      color: var(--text-color);
      border: 1px solid var(--surface-border);
    }
  `],
})
export class UnauthorizedComponent {
  private readonly router = inject(Router);

  protected goBack(): void {
    window.history.back();
  }

  protected goHome(): void {
    void this.router.navigate(['/']);
  }
}
