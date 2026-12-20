import {
  Component,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { TranslocoModule } from '@jsverse/transloco';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { IntegrationApiService } from '../../data/integration-api.service';
import { PlatformHealthComponentDto, PlatformHealthDto } from '../../data/integration.models';
import { ApiError } from '../../../../core/http/api-error';
import { StatusLabelPipe } from '../../../../core/i18n/status-label.pipe';
import { RelativeTimePipe } from '../../../../core/time/relative-time.pipe';
import { LoadingStateComponent } from '../../../../shared/state/loading-state.component';
import { ErrorStateComponent } from '../../../../shared/state/error-state.component';
import { UnauthorizedStateComponent } from '../../../../shared/state/unauthorized-state.component';

/** Page states:
 *  loading      – waiting for API response
 *  loaded       – full details available (Platform.Health.Read granted)
 *  overallOnly  – 403 fallback; only overall status via /health/live
 *  error        – network / 5xx; retry offered
 *  unauthorized – 401
 */
type PageState = 'loading' | 'loaded' | 'overallOnly' | 'error' | 'unauthorized';

type Severity = 'success' | 'danger' | 'warn' | 'info' | 'secondary';

/** Map backend component names to display-friendly labels. */
const COMPONENT_LABEL: Record<string, string> = {
  ScadaPlatform: 'SCADA Platform',
  AlarmService: 'Alarm Service',
  KpiService: 'KPI Service',
};

@Component({
  selector: 'app-platform-health-page',
  standalone: true,
  imports: [
    TranslocoModule,
    TagModule,
    TableModule,
    StatusLabelPipe,
    RelativeTimePipe,
    LoadingStateComponent,
    ErrorStateComponent,
    UnauthorizedStateComponent,
  ],
  template: `
    <div class="page-header">
      <h1 class="page-title">{{ 'i2p.platformHealth.title' | transloco }}</h1>
      <p class="page-subtitle">{{ 'i2p.platformHealth.subtitle' | transloco }}</p>
    </div>

    @switch (pageState()) {
      @case ('loading') {
        <app-loading-state [label]="'i2p.platformHealth.loading' | transloco" />
      }

      @case ('error') {
        <app-error-state
          [heading]="'common.error.heading' | transloco"
          [message]="errorMessage()"
          [correlationId]="errorCorrelationId()"
          (retry)="load()"
        />
      }

      @case ('unauthorized') {
        <app-unauthorized-state />
      }

      @case ('overallOnly') {
        <div class="overall-status-card" role="status">
          <span class="overall-label">{{ 'i2p.platformHealth.overallStatus' | transloco }}</span>
          <p-tag
            styleClass="status-tag"
            [value]="overallStatus() | statusLabel"
            [severity]="getOverallSeverity(overallStatus())"
            [rounded]="true"
          />
        </div>
        <p class="permission-notice">
          {{ 'i2p.platformHealth.permissionRequired' | transloco }}
        </p>
      }

      @case ('loaded') {
        <div class="overall-status-card" role="status">
          <span class="overall-label">{{ 'i2p.platformHealth.overallStatus' | transloco }}</span>
          <p-tag
            styleClass="status-tag"
            [value]="overallStatus() | statusLabel"
            [severity]="getOverallSeverity(overallStatus())"
            [rounded]="true"
          />
          @if (checkedAt()) {
            <span class="checked-at">{{ 'i2p.platformHealth.checkedAt' | transloco }} {{ checkedAt() | relativeTime }}</span>
          }
        </div>

        <p-table
          [value]="components()"
          [tableStyle]="{ 'min-width': '100%', 'width': '100%' }"
          styleClass="p-datatable-striped p-datatable-sm"
          [rowHover]="true"
          role="grid"
          [attr.aria-label]="'i2p.platformHealth.tableAriaLabel' | transloco"
        >
          <ng-template pTemplate="header">
            <tr>
              <th scope="col">{{ 'i2p.platformHealth.col.component' | transloco }}</th>
              <th scope="col">{{ 'i2p.platformHealth.col.status' | transloco }}</th>
              <th scope="col">{{ 'i2p.platformHealth.col.detail' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template pTemplate="body" let-row>
            <tr>
              <td [attr.data-label]="'i2p.platformHealth.col.component' | transloco">{{ getLabel(row) }}</td>
              <td [attr.data-label]="'i2p.platformHealth.col.status' | transloco">
                <p-tag
                  styleClass="status-tag"
                  [value]="row.status | statusLabel"
                  [severity]="getComponentSeverity(row)"
                  [rounded]="true"
                />
              </td>
              <td [attr.data-label]="'i2p.platformHealth.col.detail' | transloco">{{ row.detail ?? '—' }}</td>
            </tr>
          </ng-template>
        </p-table>
      }
    }
  `,
  styles: [`
    .page-header {
      margin-bottom: 1.5rem;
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

    .overall-status-card {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
      padding: 1rem 1.25rem;
      margin-bottom: 1.5rem;
      background: var(--surface-card);
      border: 1px solid var(--surface-border);
      border-radius: 8px;
    }

    .overall-label {
      font-weight: 600;
      color: var(--text-color);
      font-size: 1rem;
    }

    .checked-at {
      margin-inline-start: auto;
      font-size: 0.8125rem;
      color: var(--text-color-secondary);
    }

    .permission-notice {
      color: var(--text-color-secondary);
      font-size: 0.875rem;
      margin-top: 0.5rem;
    }
  `],
})
export class PlatformHealthPageComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);

  protected readonly components = signal<PlatformHealthComponentDto[]>([]);
  protected readonly pageState = signal<PageState>('loading');
  protected readonly errorMessage = signal<string>('');
  protected readonly errorCorrelationId = signal<string | null>(null);
  protected readonly overallStatus = signal<string>('');
  protected readonly checkedAt = signal<string>('');

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.pageState.set('loading');
    this.api.getPlatformHealth().subscribe({
      next: (data: PlatformHealthDto) => {
        this.overallStatus.set(data.status);
        this.checkedAt.set(data.checkedAtUtc);
        this.components.set(data.components);
        this.pageState.set('loaded');
      },
      error: (err: unknown) => {
        if (err instanceof ApiError) {
          if (err.isUnauthorized) {
            this.pageState.set('unauthorized');
            return;
          }
          if (err.isForbidden) {
            // Fall back to anonymous liveness probe for overall status only
            this.loadOverallOnly();
            return;
          }
        }
        this.errorMessage.set(
          err instanceof ApiError ? err.message : 'An unexpected error occurred.'
        );
        this.errorCorrelationId.set(err instanceof ApiError ? (err.correlationId ?? null) : null);
        this.pageState.set('error');
      },
    });
  }

  private loadOverallOnly(): void {
    this.api.getOverallLiveness().subscribe({
      next: (data) => {
        this.overallStatus.set(data.status ?? 'Unknown');
        this.pageState.set('overallOnly');
      },
      error: () => {
        // Even the liveness probe failed — show overallOnly with unknown status
        this.overallStatus.set('Unknown');
        this.pageState.set('overallOnly');
      },
    });
  }

  protected getLabel(row: PlatformHealthComponentDto): string {
    return COMPONENT_LABEL[row.name] ?? row.name;
  }

  protected getOverallSeverity(status: string): Severity {
    return this.statusToSeverity(status);
  }

  protected getComponentSeverity(row: PlatformHealthComponentDto): Severity {
    if (row.status === 'NotAvailable') return 'info';
    return this.statusToSeverity(row.status);
  }

  private statusToSeverity(status: string): Severity {
    switch (status.toLowerCase()) {
      case 'healthy': return 'success';
      case 'degraded': return 'warn';
      case 'unhealthy': return 'danger';
      default: return 'secondary';
    }
  }
}
