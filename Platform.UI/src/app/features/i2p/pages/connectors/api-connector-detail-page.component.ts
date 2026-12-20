import {
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoModule } from '@jsverse/transloco';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ApiError } from '../../../../core/http/api-error';
import { DisplayTimePipe } from '../../../../core/time/display-time.pipe';
import { RelativeTimePipe } from '../../../../core/time/relative-time.pipe';
import { EmptyStateComponent } from '../../../../shared/state/empty-state.component';
import { ErrorStateComponent } from '../../../../shared/state/error-state.component';
import { LoadingStateComponent } from '../../../../shared/state/loading-state.component';
import { UnauthorizedStateComponent } from '../../../../shared/state/unauthorized-state.component';
import { IntegrationApiService } from '../../data/integration-api.service';
import { ApiConnectorDetailDto, ApiOperationDto } from '../../data/integration.models';

type PageState = 'loading' | 'loaded' | 'error' | 'unauthorized' | 'notfound';

@Component({
  selector: 'app-api-connector-detail-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    TranslocoModule,
    TableModule,
    TagModule,
    DisplayTimePipe,
    RelativeTimePipe,
    LoadingStateComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    UnauthorizedStateComponent,
  ],
  template: `
    <div class="page-header">
      <p class="back-link">
        <a routerLink="/i2p/connectors">{{ 'i2p.connectors.api.detail.back' | transloco }}</a>
      </p>
      <h1 class="page-title">
        {{ connector()?.label ?? ('i2p.connectors.api.detail.title' | transloco) }}
      </h1>
      <p class="page-subtitle">{{ 'i2p.connectors.api.detail.subtitle' | transloco }}</p>
    </div>

    @switch (pageState()) {
      @case ('loading') {
        <app-loading-state [label]="'i2p.connectors.api.detail.loading' | transloco" />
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
      @case ('notfound') {
        <app-empty-state
          [heading]="'i2p.connectors.api.detail.notFound.heading' | transloco"
          [message]="'i2p.connectors.api.detail.notFound.message' | transloco"
        />
      }
      @case ('loaded') {
        @if (connector(); as c) {
          <dl class="meta-grid">
            <div>
              <dt>{{ 'i2p.connectors.api.col.version' | transloco }}</dt>
              <dd>{{ c.openApiVersion }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.api.detail.fileName' | transloco }}</dt>
              <dd>{{ c.fileName }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.api.detail.format' | transloco }}</dt>
              <dd>{{ c.format }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.api.col.operations' | transloco }}</dt>
              <dd>{{ c.operationCount }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.api.col.createdAt' | transloco }}</dt>
              <dd [attr.title]="c.createdAtUtc | displayTime">{{ c.createdAtUtc | relativeTime }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.api.detail.createdBy' | transloco }}</dt>
              <dd>{{ c.createdBy }}</dd>
            </div>
          </dl>

          <div class="filter-row">
            <label class="form-label" for="method-filter">
              {{ 'i2p.connectors.api.detail.filterMethod' | transloco }}
            </label>
            <select
              id="method-filter"
              class="form-input"
              [(ngModel)]="methodFilter"
              (ngModelChange)="onFilterChange()"
            >
              <option value="">{{ 'i2p.connectors.api.detail.allMethods' | transloco }}</option>
              @for (method of methods(); track method) {
                <option [value]="method">{{ method }}</option>
              }
            </select>
          </div>

          <p-table
            [value]="filteredOperations()"
            [tableStyle]="{ 'min-width': '100%', 'width': '100%' }"            styleClass="p-datatable-striped p-datatable-sm"
            [rowHover]="true"
            role="grid"
            [attr.aria-label]="'i2p.connectors.api.detail.tableAriaLabel' | transloco"
          >
            <ng-template pTemplate="header">
              <tr>
                <th scope="col">{{ 'i2p.connectors.api.detail.col.method' | transloco }}</th>
                <th scope="col">{{ 'i2p.connectors.api.detail.col.path' | transloco }}</th>
                <th scope="col">{{ 'i2p.connectors.api.detail.col.operationId' | transloco }}</th>
                <th scope="col">{{ 'i2p.connectors.api.detail.col.summary' | transloco }}</th>
                <th scope="col">{{ 'i2p.connectors.api.detail.col.query' | transloco }}</th>
              </tr>
            </ng-template>
            <ng-template pTemplate="body" let-row>
              <tr>
                <td [attr.data-label]="'i2p.connectors.api.detail.col.method' | transloco">
                  <p-tag [value]="row.method" severity="info" [rounded]="true" />
                </td>
                <td [attr.data-label]="'i2p.connectors.api.detail.col.path' | transloco"><code>{{ row.path }}</code></td>
                <td [attr.data-label]="'i2p.connectors.api.detail.col.operationId' | transloco">{{ row.operationId || '—' }}</td>
                <td [attr.data-label]="'i2p.connectors.api.detail.col.summary' | transloco">{{ row.summary || '—' }}</td>
                <td [attr.data-label]="'i2p.connectors.api.detail.col.query' | transloco">
                  @if (row.queryParameters?.length) {
                    <ul class="query-list">
                      @for (param of row.queryParameters; track param.name) {
                        <li>
                          <code>{{ param.name }}</code>
                          @if (param.required) {
                            <span class="required">{{ 'i2p.connectors.api.detail.required' | transloco }}</span>
                          }
                        </li>
                      }
                    </ul>
                  } @else {
                    —
                  }
                </td>
              </tr>
            </ng-template>
          </p-table>
        }
      }
    }
  `,
  styles: [`
    .page-header { margin-bottom: 1.25rem; }
    .back-link { margin: 0 0 0.5rem; font-size: 0.875rem; }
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
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
      gap: 0.75rem 1.25rem;
      margin: 0 0 1.25rem;
    }
    .meta-grid dt {
      font-size: 0.75rem;
      color: var(--text-color-secondary);
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    .meta-grid dd {
      margin: 0.15rem 0 0;
      font-weight: 500;
    }
    .filter-row {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      max-width: 16rem;
      margin-bottom: 1rem;
    }
    .form-label { font-size: 0.875rem; font-weight: 500; }
    .form-input {
      padding: 0.45rem 0.6rem;
      border: 1px solid var(--surface-border);
      background: var(--surface-ground);
      color: var(--text-color);
      font: inherit;
    }
    .query-list {
      margin: 0;
      padding-left: 1rem;
      font-size: 0.875rem;
    }
    .required {
      margin-left: 0.35rem;
      color: var(--text-color-secondary);
      font-size: 0.75rem;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.875em;
    }
  `],
})
export class ApiConnectorDetailPageComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly connector = signal<ApiConnectorDetailDto | null>(null);
  protected readonly pageState = signal<PageState>('loading');
  protected readonly errorMessage = signal('');
  protected readonly errorCorrelationId = signal<string | null>(null);
  protected methodFilter = '';
  private readonly filterSignal = signal('');

  protected readonly methods = computed(() => {
    const ops = this.connector()?.operations ?? [];
    return [...new Set(ops.map((o) => o.method))].sort();
  });

  protected readonly filteredOperations = computed(() => {
    const ops = this.connector()?.operations ?? [];
    const filter = this.filterSignal();
    if (!filter) {
      return ops;
    }
    return ops.filter((o: ApiOperationDto) => o.method === filter);
  });

  ngOnInit(): void {
    this.load();
  }

  protected onFilterChange(): void {
    this.filterSignal.set(this.methodFilter);
  }

  protected load(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.pageState.set('notfound');
      return;
    }

    this.pageState.set('loading');
    this.api.getApiConnector(id).subscribe({
      next: (data) => {
        this.connector.set(data);
        this.pageState.set('loaded');
      },
      error: (err: unknown) => {
        if (err instanceof ApiError && err.isNotFound) {
          this.pageState.set('notfound');
        } else if (err instanceof ApiError && (err.isUnauthorized || err.isForbidden)) {
          this.pageState.set('unauthorized');
        } else {
          this.errorMessage.set(
            err instanceof ApiError ? err.message : 'An unexpected error occurred.'
          );
          this.errorCorrelationId.set(
            err instanceof ApiError ? (err.correlationId ?? null) : null
          );
          this.pageState.set('error');
        }
      },
    });
  }
}
