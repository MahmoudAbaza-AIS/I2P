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
import {
  CreateHttpApiConnectorDraftRequest,
  HttpApiConnectorListItemDto,
} from '../../data/integration.models';

type PageState = 'loading' | 'loaded' | 'empty' | 'error' | 'unauthorized';

const DEFAULT_PAGE_SIZE = 20;

@Component({
  selector: 'app-http-api-instances-page',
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
          <h1 class="page-title">{{ 'i2p.connectors.httpApi.title' | transloco }}</h1>
          <p class="page-subtitle">{{ 'i2p.connectors.httpApi.subtitle' | transloco }}</p>
        </div>
        @if (canManage()) {
          <button type="button" class="btn-primary" (click)="showWizard.set(true)">
            {{ 'i2p.connectors.httpApi.create' | transloco }}
          </button>
        }
      </div>
      <p class="security-note" role="note">
        {{ 'i2p.connectors.httpApi.securityNote' | transloco }}
      </p>
    </div>

    @if (showWizard()) {
      <section class="wizard-panel" aria-labelledby="wizard-heading">
        <h2 id="wizard-heading" class="wizard-title">
          {{ 'i2p.connectors.httpApi.wizard.title' | transloco }}
        </h2>
        <p class="wizard-help">{{ 'i2p.connectors.httpApi.wizard.help' | transloco }}</p>

        <div class="form-group">
          <label class="form-label" for="inst-name">{{ 'i2p.connectors.httpApi.wizard.name' | transloco }}</label>
          <input id="inst-name" class="form-input" type="text" [(ngModel)]="draft.name" maxlength="200" />
        </div>
        <div class="form-group">
          <label class="form-label" for="inst-source">{{ 'i2p.connectors.httpApi.wizard.source' | transloco }}</label>
          <select id="inst-source" class="form-input" [(ngModel)]="draft.sourceKind">
            <option value="Manual">{{ 'i2p.connectors.httpApi.wizard.manual' | transloco }}</option>
            <option value="OpenApiCatalog">{{ 'i2p.connectors.httpApi.wizard.catalog' | transloco }}</option>
          </select>
        </div>
        @if (draft.sourceKind === 'OpenApiCatalog') {
          <div class="form-group">
            <label class="form-label" for="inst-catalog">{{ 'i2p.connectors.httpApi.wizard.catalogId' | transloco }}</label>
            <input id="inst-catalog" class="form-input" type="text" [(ngModel)]="catalogId" />
          </div>
        }
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="inst-method">{{ 'i2p.connectors.httpApi.wizard.method' | transloco }}</label>
            <input id="inst-method" class="form-input" type="text" [(ngModel)]="draft.operationMethod" readonly />
          </div>
          <div class="form-group grow">
            <label class="form-label" for="inst-path">{{ 'i2p.connectors.httpApi.wizard.path' | transloco }}</label>
            <input id="inst-path" class="form-input" type="text" [(ngModel)]="draft.operationPath" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="inst-url">{{ 'i2p.connectors.httpApi.wizard.destinationUrl' | transloco }}</label>
          <input id="inst-url" class="form-input" type="url" [(ngModel)]="draft.destinationUrl" />
        </div>
        <div class="form-group">
          <label class="form-label" for="inst-auth">{{ 'i2p.connectors.httpApi.wizard.authScheme' | transloco }}</label>
          <select id="inst-auth" class="form-input" [(ngModel)]="draft.authScheme">
            <option value="None">None</option>
            <option value="BearerToken">BearerToken</option>
            <option value="ApiKeyHeader">ApiKeyHeader</option>
            <option value="OAuth2ClientCredentials">OAuth2ClientCredentials</option>
          </select>
        </div>
        @if (draft.authScheme !== 'None') {
          <div class="form-group">
            <label class="form-label" for="inst-cred">{{ 'i2p.connectors.httpApi.wizard.credentialRef' | transloco }}</label>
            <input id="inst-cred" class="form-input" type="text" [(ngModel)]="draft.credentialSecretReference" />
          </div>
        }
        @if (draft.authScheme === 'ApiKeyHeader') {
          <div class="form-group">
            <label class="form-label" for="inst-hdr">{{ 'i2p.connectors.httpApi.wizard.apiKeyHeader' | transloco }}</label>
            <input id="inst-hdr" class="form-input" type="text" [(ngModel)]="draft.apiKeyHeaderName" />
          </div>
        }
        @if (draft.authScheme === 'OAuth2ClientCredentials') {
          <div class="form-group">
            <label class="form-label" for="inst-token">{{ 'i2p.connectors.httpApi.wizard.tokenEndpoint' | transloco }}</label>
            <input id="inst-token" class="form-input" type="url" [(ngModel)]="draft.tokenEndpointUrl" />
          </div>
        }
        <div class="form-group">
          <label class="form-label" for="inst-net">{{ 'i2p.connectors.httpApi.wizard.networkPath' | transloco }}</label>
          <select id="inst-net" class="form-input" [(ngModel)]="draft.networkPathKind">
            <option value="PublicHttps">PublicHttps</option>
            <option value="ProvisionedCustomerRoute">ProvisionedCustomerRoute</option>
          </select>
        </div>
        @if (draft.networkPathKind === 'ProvisionedCustomerRoute') {
          <div class="form-group">
            <label class="form-label" for="inst-route">{{ 'i2p.connectors.httpApi.wizard.provisionedRouteId' | transloco }}</label>
            <input id="inst-route" class="form-input" type="text" [(ngModel)]="draft.provisionedRouteId" />
          </div>
        }

        @if (wizardError()) {
          <p class="form-error" role="alert">{{ wizardError() }}</p>
        }
        <div class="wizard-actions">
          <button type="button" class="btn-primary" [disabled]="saving()" (click)="submitWizard()">
            {{ saving()
              ? ('i2p.connectors.httpApi.wizard.submitting' | transloco)
              : ('i2p.connectors.httpApi.wizard.submit' | transloco) }}
          </button>
          <button type="button" class="btn-secondary" [disabled]="saving()" (click)="cancelWizard()">
            {{ 'i2p.connectors.httpApi.wizard.cancel' | transloco }}
          </button>
        </div>
      </section>
    }

    @switch (pageState()) {
      @case ('loading') {
        <app-loading-state [label]="'i2p.connectors.httpApi.loading' | transloco" />
      }
      @case ('unauthorized') {
        <app-unauthorized-state />
      }
      @case ('error') {
        <app-error-state
          [message]="errorMessage()"
          [correlationId]="errorCorrelationId()"
          (retry)="loadPage(currentPage(), currentPageSize())"
        />
      }
      @case ('empty') {
        <app-empty-state
          [heading]="'i2p.connectors.httpApi.empty.heading' | transloco"
          [message]="'i2p.connectors.httpApi.empty.message' | transloco"
        />
      }
      @case ('loaded') {
        <p-table
          [value]="items()"
          [attr.aria-label]="'i2p.connectors.httpApi.tableAriaLabel' | transloco"
        >
          <ng-template pTemplate="header">
            <tr>
              <th scope="col">{{ 'i2p.connectors.httpApi.col.name' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.httpApi.col.status' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.httpApi.col.host' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.httpApi.col.auth' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.httpApi.col.network' | transloco }}</th>
              <th scope="col">{{ 'i2p.connectors.httpApi.col.createdAt' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template pTemplate="body" let-row>
            <tr>
              <td [attr.data-label]="'i2p.connectors.httpApi.col.name' | transloco">
                <a [routerLink]="['/i2p/connectors/http-api', row.id]">{{ row.name }}</a>
              </td>
              <td [attr.data-label]="'i2p.connectors.httpApi.col.status' | transloco"><span class="status-badge">{{ row.status }}</span></td>
              <td [attr.data-label]="'i2p.connectors.httpApi.col.host' | transloco">{{ row.destinationHost }}</td>
              <td [attr.data-label]="'i2p.connectors.httpApi.col.auth' | transloco">{{ row.authScheme }}</td>
              <td [attr.data-label]="'i2p.connectors.httpApi.col.network' | transloco">{{ row.networkPathKind }}</td>
              <td [attr.data-label]="'i2p.connectors.httpApi.col.createdAt' | transloco"><span [attr.title]="row.createdAtUtc | displayTime">{{ row.createdAtUtc | relativeTime }}</span></td>
            </tr>
          </ng-template>
        </p-table>
        <p-paginator
          [rows]="currentPageSize()"
          [totalRecords]="totalCount()"
          [first]="(currentPage() - 1) * currentPageSize()"
          (onPageChange)="onPageChange($event)"
          [attr.aria-label]="'i2p.connectors.httpApi.paginatorAriaLabel' | transloco"
        />
      }
    }
  `,
  styles: `
    .page-header { margin-bottom: 1.25rem; }
    .page-header-row { display: flex; justify-content: space-between; gap: 1rem; align-items: flex-start; flex-wrap: wrap; }
    .page-title { margin: 0 0 0.35rem; font-size: 1.5rem; }
    .page-subtitle { margin: 0; color: var(--text-color-secondary); font-size: 0.9375rem; }
    .security-note { margin: 0.75rem 0 0; font-size: 0.8125rem; color: var(--text-color-secondary); }
    .wizard-panel { margin-bottom: 1.5rem; padding: 1rem; border: 1px solid var(--surface-border); background: var(--surface-card); }
    .wizard-title { margin: 0 0 0.35rem; font-size: 1.125rem; }
    .wizard-help { margin: 0 0 1rem; color: var(--text-color-secondary); font-size: 0.875rem; }
    .form-row { display: flex; gap: 0.75rem; flex-wrap: wrap; }
    .form-group { display: flex; flex-direction: column; gap: 0.35rem; margin-bottom: 0.85rem; }
    .form-group.grow { flex: 1 1 12rem; }
    .form-label { font-size: 0.875rem; font-weight: 500; }
    .form-input { padding: 0.5rem 0.65rem; border: 1px solid var(--surface-border); background: var(--surface-ground); color: var(--text-color); font: inherit; }
    .form-error { color: var(--red-500, #c62828); font-size: 0.875rem; }
    .wizard-actions { display: flex; gap: 0.75rem; flex-wrap: wrap; }
    .btn-primary, .btn-secondary { border: 1px solid transparent; padding: 0.5rem 0.9rem; font: inherit; cursor: pointer; }
    .btn-primary { background: var(--primary-color); color: var(--primary-color-text, #fff); }
    .btn-secondary { background: transparent; border-color: var(--surface-border); color: var(--text-color); }
    .btn-primary:disabled, .btn-secondary:disabled { opacity: 0.6; cursor: not-allowed; }
    .status-badge { font-size: 0.8125rem; }
  `,
})
export class HttpApiInstancesPageComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly items = signal<HttpApiConnectorListItemDto[]>([]);
  protected readonly pageState = signal<PageState>('loading');
  protected readonly errorMessage = signal('');
  protected readonly errorCorrelationId = signal<string | null>(null);
  protected readonly currentPage = signal(1);
  protected readonly currentPageSize = signal(DEFAULT_PAGE_SIZE);
  protected readonly totalCount = signal(0);
  protected readonly showWizard = signal(false);
  protected readonly saving = signal(false);
  protected readonly wizardError = signal<string | null>(null);
  protected catalogId = '';
  protected draft: CreateHttpApiConnectorDraftRequest = this.emptyDraft();

  ngOnInit(): void {
    this.loadPage(1, DEFAULT_PAGE_SIZE);
  }

  protected canManage(): boolean {
    return this.auth.hasRole('Integration.Admin', 'Administrator');
  }

  protected cancelWizard(): void {
    this.showWizard.set(false);
    this.wizardError.set(null);
    this.draft = this.emptyDraft();
    this.catalogId = '';
  }

  protected submitWizard(): void {
    this.wizardError.set(null);
    if (!this.draft.name.trim() || !this.draft.destinationUrl.trim()) {
      this.wizardError.set('Name and destination URL are required.');
      return;
    }

    const body: CreateHttpApiConnectorDraftRequest = {
      ...this.draft,
      name: this.draft.name.trim(),
      destinationUrl: this.draft.destinationUrl.trim(),
      operationPath: this.draft.operationPath.trim() || '/',
      apiConnectorId:
        this.draft.sourceKind === 'OpenApiCatalog' && this.catalogId.trim()
          ? this.catalogId.trim()
          : null,
      credentialSecretReference: this.draft.authScheme === 'None'
        ? null
        : this.draft.credentialSecretReference?.trim() || null,
      apiKeyHeaderName: this.draft.authScheme === 'ApiKeyHeader'
        ? this.draft.apiKeyHeaderName?.trim() || null
        : null,
      tokenEndpointUrl: this.draft.authScheme === 'OAuth2ClientCredentials'
        ? this.draft.tokenEndpointUrl?.trim() || null
        : null,
      provisionedRouteId: this.draft.networkPathKind === 'ProvisionedCustomerRoute'
        ? this.draft.provisionedRouteId?.trim() || null
        : null,
      queryParameters: [],
    };

    this.saving.set(true);
    this.api.createHttpApiConnectorDraft(body).subscribe({
      next: (result) => {
        this.saving.set(false);
        void this.router.navigate(['/i2p/connectors/http-api', result.id]);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        if (err instanceof ApiError) {
          this.wizardError.set(err.message);
        } else {
          this.wizardError.set('Create failed.');
        }
      },
    });
  }

  protected onPageChange(event: PaginatorState): void {
    const page = Math.floor((event.first ?? 0) / (event.rows ?? DEFAULT_PAGE_SIZE)) + 1;
    const pageSize = event.rows ?? DEFAULT_PAGE_SIZE;
    this.loadPage(page, pageSize);
  }

  protected loadPage(page: number, pageSize: number): void {
    this.pageState.set('loading');
    this.currentPage.set(page);
    this.currentPageSize.set(pageSize);
    this.api.listHttpApiConnectors(page, pageSize).subscribe({
      next: (result) => {
        this.items.set(result.items);
        this.totalCount.set(result.totalCount);
        this.pageState.set(result.items.length === 0 ? 'empty' : 'loaded');
      },
      error: (err: unknown) => {
        if (err instanceof ApiError) {
          this.errorMessage.set(err.message);
          this.errorCorrelationId.set(err.correlationId ?? null);
          this.pageState.set(err.isUnauthorized || err.isForbidden ? 'unauthorized' : 'error');
        } else {
          this.errorMessage.set('Failed to load HTTP API instances.');
          this.pageState.set('error');
        }
      },
    });
  }

  private emptyDraft(): CreateHttpApiConnectorDraftRequest {
    return {
      name: '',
      sourceKind: 'Manual',
      apiConnectorId: null,
      operationMethod: 'GET',
      operationPath: '/',
      destinationUrl: '',
      queryParameters: [],
      authScheme: 'None',
      credentialSecretReference: null,
      apiKeyHeaderName: null,
      tokenEndpointUrl: null,
      networkPathKind: 'PublicHttps',
      provisionedRouteId: null,
    };
  }
}
