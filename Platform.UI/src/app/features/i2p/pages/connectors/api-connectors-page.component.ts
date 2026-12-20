import {
  Component,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoModule } from '@jsverse/transloco';
import { TableModule } from 'primeng/table';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { AuthService } from '../../../../core/auth/auth.service';
import { ApiError } from '../../../../core/http/api-error';
import { DisplayTimePipe } from '../../../../core/time/display-time.pipe';
import { RelativeTimePipe } from '../../../../core/time/relative-time.pipe';
import { EmptyStateComponent } from '../../../../shared/state/empty-state.component';
import { ErrorStateComponent } from '../../../../shared/state/error-state.component';
import { LoadingStateComponent } from '../../../../shared/state/loading-state.component';
import { UnauthorizedStateComponent } from '../../../../shared/state/unauthorized-state.component';
import { IntegrationApiService } from '../../data/integration-api.service';
import { ApiConnectorListItemDto } from '../../data/integration.models';

type PageState = 'loading' | 'loaded' | 'empty' | 'error' | 'unauthorized';

const DEFAULT_PAGE_SIZE = 20;

@Component({
  selector: 'app-api-connectors-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    TranslocoModule,
    TableModule,
    PaginatorModule,
    DisplayTimePipe,
    RelativeTimePipe,
    LoadingStateComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    UnauthorizedStateComponent,
  ],
  template: `
    <div class="page-header">
      <div class="page-header-row">
        <div>
          <h1 class="page-title">{{ 'i2p.connectors.api.title' | transloco }}</h1>
          <p class="page-subtitle">{{ 'i2p.connectors.api.subtitle' | transloco }}</p>
        </div>
        @if (canImport()) {
          <button
            type="button"
            class="btn-primary"
            (click)="showImport.set(true)"
          >
            {{ 'i2p.connectors.api.import.action' | transloco }}
          </button>
        }
      </div>
      <p class="security-note" role="note">
        {{ 'i2p.connectors.api.securityNote' | transloco }}
      </p>
    </div>

    @if (showImport()) {
      <section class="import-panel" aria-labelledby="import-heading">
        <h2 id="import-heading" class="import-title">
          {{ 'i2p.connectors.api.import.heading' | transloco }}
        </h2>
        <p class="import-help">{{ 'i2p.connectors.api.import.help' | transloco }}</p>

        <div class="form-group">
          <label class="form-label" for="connector-label">
            {{ 'i2p.connectors.api.import.label' | transloco }}
          </label>
          <input
            id="connector-label"
            class="form-input"
            type="text"
            [(ngModel)]="importLabel"
            maxlength="200"
            autocomplete="off"
          />
        </div>

        <div class="form-group">
          <label class="form-label" for="connector-file">
            {{ 'i2p.connectors.api.import.file' | transloco }}
          </label>
          <input
            id="connector-file"
            class="form-input"
            type="file"
            accept=".json,.yaml,.yml,application/json,text/yaml,application/x-yaml"
            (change)="onFileSelected($event)"
          />
        </div>

        @if (importError()) {
          <p class="form-error" role="alert">{{ importError() }}</p>
        }

        <div class="import-actions">
          <button
            type="button"
            class="btn-primary"
            [disabled]="importing()"
            (click)="submitImport()"
          >
            {{ importing()
              ? ('i2p.connectors.api.import.submitting' | transloco)
              : ('i2p.connectors.api.import.submit' | transloco) }}
          </button>
          <button
            type="button"
            class="btn-secondary"
            [disabled]="importing()"
            (click)="cancelImport()"
          >
            {{ 'i2p.connectors.api.import.cancel' | transloco }}
          </button>
        </div>
      </section>
    }

    @switch (pageState()) {
      @case ('loading') {
        <app-loading-state [label]="'i2p.connectors.api.loading' | transloco" />
      }
      @case ('error') {
        <app-error-state
          [heading]="'common.error.heading' | transloco"
          [message]="errorMessage()"
          [correlationId]="errorCorrelationId()"
          (retry)="loadPage(currentPage(), currentPageSize())"
        />
      }
      @case ('unauthorized') {
        <app-unauthorized-state />
      }
      @case ('empty') {
        <app-empty-state
          [heading]="'i2p.connectors.api.empty.heading' | transloco"
          [message]="'i2p.connectors.api.empty.message' | transloco"
        />
      }
      @case ('loaded') {
        <p-table
          [value]="items()"
          [tableStyle]="{ 'min-width': '100%', 'width': '100%' }"
          styleClass="p-datatable-striped p-datatable-sm"
          [rowHover]="true"
          role="grid"
          [attr.aria-label]="'i2p.connectors.api.tableAriaLabel' | transloco"
        >
          <ng-template pTemplate="header">
            <tr>
              <th scope="col">{{ 'i2p.connectors.api.col.label' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.api.col.version' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.api.col.operations' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.api.col.createdAt' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template pTemplate="body" let-row>
            <tr>
              <td [attr.data-label]="'i2p.connectors.api.col.label' | transloco">
                <a [routerLink]="['/i2p/connectors/api', row.id]">{{ row.label }}</a>
              </td>
              <td [attr.data-label]="'i2p.connectors.api.col.version' | transloco">{{ row.openApiVersion }}</td>
              <td [attr.data-label]="'i2p.connectors.api.col.operations' | transloco">{{ row.operationCount }}</td>
              <td [attr.data-label]="'i2p.connectors.api.col.createdAt' | transloco"><span [attr.title]="row.createdAtUtc | displayTime">{{ row.createdAtUtc | relativeTime }}</span></td>
            </tr>
          </ng-template>
        </p-table>

        <p-paginator
          [rows]="currentPageSize()"
          [totalRecords]="totalCount()"
          [first]="(currentPage() - 1) * currentPageSize()"
          (onPageChange)="onPageChange($event)"
          [attr.aria-label]="'i2p.connectors.api.paginatorAriaLabel' | transloco"
        />
      }
    }
  `,
  styles: [`
    .page-header { margin-bottom: 1.5rem; }
    .page-header-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      flex-wrap: wrap;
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
    .security-note {
      margin: 0.75rem 0 0;
      font-size: 0.8125rem;
      color: var(--text-color-secondary);
    }
    .import-panel {
      margin-bottom: 1.5rem;
      padding: 1rem;
      border: 1px solid var(--surface-border);
      background: var(--surface-card);
    }
    .import-title {
      margin: 0 0 0.35rem;
      font-size: 1.125rem;
    }
    .import-help {
      margin: 0 0 1rem;
      color: var(--text-color-secondary);
      font-size: 0.875rem;
    }
    .form-group {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      margin-bottom: 0.85rem;
    }
    .form-label {
      font-size: 0.875rem;
      font-weight: 500;
    }
    .form-input {
      padding: 0.5rem 0.65rem;
      border: 1px solid var(--surface-border);
      background: var(--surface-ground);
      color: var(--text-color);
      font: inherit;
    }
    .form-input:focus {
      outline: 2px solid var(--primary-color);
      outline-offset: 1px;
    }
    .form-error {
      color: var(--red-500, #c62828);
      font-size: 0.875rem;
      margin: 0 0 0.75rem;
    }
    .import-actions {
      display: flex;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .btn-primary, .btn-secondary {
      border: 1px solid transparent;
      padding: 0.5rem 0.9rem;
      font: inherit;
      cursor: pointer;
    }
    .btn-primary {
      background: var(--primary-color);
      color: var(--primary-color-text, #fff);
    }
    .btn-primary:disabled, .btn-secondary:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .btn-secondary {
      background: transparent;
      border-color: var(--surface-border);
      color: var(--text-color);
    }
  `],
})
export class ApiConnectorsPageComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly items = signal<ApiConnectorListItemDto[]>([]);
  protected readonly pageState = signal<PageState>('loading');
  protected readonly errorMessage = signal('');
  protected readonly errorCorrelationId = signal<string | null>(null);
  protected readonly currentPage = signal(1);
  protected readonly currentPageSize = signal(DEFAULT_PAGE_SIZE);
  protected readonly totalCount = signal(0);

  protected readonly showImport = signal(false);
  protected readonly importing = signal(false);
  protected readonly importError = signal<string | null>(null);
  protected importLabel = '';
  private selectedFile: File | null = null;

  ngOnInit(): void {
    this.loadPage(1, DEFAULT_PAGE_SIZE);
  }

  protected canImport(): boolean {
    return this.auth.hasRole('Integration.Admin', 'Administrator');
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedFile = input.files?.[0] ?? null;
  }

  protected cancelImport(): void {
    this.showImport.set(false);
    this.importError.set(null);
    this.importLabel = '';
    this.selectedFile = null;
  }

  protected submitImport(): void {
    this.importError.set(null);
    if (!this.importLabel.trim()) {
      this.importError.set('Label is required.');
      return;
    }
    if (!this.selectedFile) {
      this.importError.set('Select an OpenAPI JSON or YAML file.');
      return;
    }

    this.importing.set(true);
    this.api.importApiConnector(this.importLabel.trim(), this.selectedFile).subscribe({
      next: (result) => {
        this.importing.set(false);
        void this.router.navigate(['/i2p/connectors/api', result.id]);
      },
      error: (err: unknown) => {
        this.importing.set(false);
        if (err instanceof ApiError) {
          if (err.isForbidden || err.isUnauthorized) {
            this.importError.set(
              'You do not have permission to import API definitions.'
            );
          } else {
            this.importError.set(err.message);
          }
        } else {
          this.importError.set('Import failed. Check storage availability and try again.');
        }
      },
    });
  }

  protected onPageChange(event: PaginatorState): void {
    const pageSize = event.rows ?? DEFAULT_PAGE_SIZE;
    const page = Math.floor((event.first ?? 0) / pageSize) + 1;
    this.loadPage(page, pageSize);
  }

  protected loadPage(page: number, pageSize: number): void {
    this.pageState.set('loading');
    this.currentPage.set(page);
    this.currentPageSize.set(pageSize);

    this.api.listApiConnectors(page, pageSize).subscribe({
      next: (data) => {
        this.items.set(data.items);
        this.totalCount.set(data.totalCount);
        this.pageState.set(data.items.length === 0 ? 'empty' : 'loaded');
      },
      error: (err: unknown) => {
        if (err instanceof ApiError && (err.isUnauthorized || err.isForbidden)) {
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
