import { Component } from '@angular/core';
import { TranslocoModule } from '@jsverse/transloco';

/**
 * Executive Overview — I2P-32
 *
 * High-level operational overview page (Sprint 1 placeholder).
 * Platform services are not yet deployed; all widgets show "Not available"
 * rather than fake KPIs.  Live data will be wired in a future sprint.
 *
 * Route: /executive
 * Required role: any authenticated user (or unconfigured mode)
 */

interface ExecutiveWidget {
  key: string;
  icon: string;
}

const WIDGETS: ExecutiveWidget[] = [
  { key: 'production',      icon: '🏭' },
  { key: 'availability',    icon: '📶' },
  { key: 'oee',             icon: '⚙️' },
  { key: 'energy',          icon: '⚡' },
  { key: 'activeAlarms',    icon: '🔔' },
  { key: 'equipmentStatus', icon: '🔧' },
  { key: 'plantStatus',     icon: '🌿' },
];

@Component({
  selector: 'app-executive-overview',
  standalone: true,
  imports: [TranslocoModule],
  template: `
    <div class="page-header">
      <h1 class="page-title">{{ 'executive.title' | transloco }}</h1>
      <p class="page-subtitle">{{ 'executive.subtitle' | transloco }}</p>
    </div>

    <div class="widget-grid" role="list" [attr.aria-label]="'executive.title' | transloco">
      @for (widget of widgets; track widget.key) {
        <div class="widget-card" role="listitem">
          <div class="widget-icon" aria-hidden="true">{{ widget.icon }}</div>
          <h2 class="widget-title">{{ 'executive.widgets.' + widget.key | transloco }}</h2>
          <div class="widget-status not-available">
            <span class="status-icon" aria-hidden="true">🚧</span>
            <span>{{ 'executive.notAvailable' | transloco }}</span>
          </div>
          <p class="widget-note">{{ 'executive.notAvailableNote' | transloco }}</p>
        </div>
      }
    </div>
  `,
  styles: [`
    .page-header {
      margin-bottom: 2rem;
    }

    .page-title {
      margin: 0 0 0.25rem;
      font-size: 1.5rem;
      font-weight: 700;
      color: var(--text-color);
    }

    .page-subtitle {
      margin: 0;
      color: var(--text-color-secondary);
      font-size: 0.9375rem;
    }

    .widget-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
      gap: 1.25rem;
    }

    .widget-card {
      display: flex;
      flex-direction: column;
      gap: 0.625rem;
      padding: 1.5rem;
      background: var(--surface-card);
      border: 1px solid var(--surface-border);
      border-radius: 10px;
      transition: box-shadow 0.15s;

      &:hover {
        box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
      }
    }

    .widget-icon {
      font-size: 2rem;
    }

    .widget-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 600;
      color: var(--text-color);
    }

    .widget-status {
      display: flex;
      align-items: center;
      gap: 0.375rem;
      font-size: 0.9375rem;
      font-weight: 500;

      &.not-available {
        color: var(--text-color-secondary);
      }
    }

    .status-icon {
      font-size: 1rem;
    }

    @media (min-width: 1920px) {
      .widget-grid {
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
        gap: 1.5rem;
      }

      .page-title {
        font-size: 1.875rem;
      }
    }

    .widget-note {
      margin: 0;
      font-size: 0.8125rem;
      color: var(--text-color-secondary);
      line-height: 1.4;
    }
  `],
})
export class ExecutiveOverviewPage {
  protected readonly widgets: ExecutiveWidget[] = WIDGETS;
}
