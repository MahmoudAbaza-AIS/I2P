import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoModule } from '@jsverse/transloco';
import { AuthService } from '../../../../core/auth/auth.service';
import { ApiError } from '../../../../core/http/api-error';
import { DisplayTimePipe } from '../../../../core/time/display-time.pipe';
import { EmptyStateComponent } from '../../../../shared/state/empty-state.component';
import { ErrorStateComponent } from '../../../../shared/state/error-state.component';
import { LoadingStateComponent } from '../../../../shared/state/loading-state.component';
import { UnauthorizedStateComponent } from '../../../../shared/state/unauthorized-state.component';
import { IntegrationApiService } from '../../data/integration-api.service';
import {
  HttpApiConnectorDetailDto,
  HttpApiConnectorTestResultDto,
  UpdateHttpApiConnectorDraftRequest,
} from '../../data/integration.models';

type PageState = 'loading' | 'loaded' | 'error' | 'unauthorized' | 'notfound';

@Component({
  selector: 'app-http-api-instance-detail-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    TranslocoModule,
    DisplayTimePipe,
    LoadingStateComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    UnauthorizedStateComponent,
  ],
  template: `
    <p class="back-link">
      <a routerLink="/i2p/connectors">{{ 'i2p.connectors.httpApi.detail.back' | transloco }}</a>
    </p>
    <div class="page-header">
      <h1 class="page-title">
        {{ instance()?.name ?? ('i2p.connectors.httpApi.detail.title' | transloco) }}
      </h1>
      <p class="page-subtitle">{{ 'i2p.connectors.httpApi.detail.subtitle' | transloco }}</p>
    </div>

    @switch (pageState()) {
      @case ('loading') {
        <app-loading-state [label]="'i2p.connectors.httpApi.detail.loading' | transloco" />
      }
      @case ('unauthorized') {
        <app-unauthorized-state />
      }
      @case ('error') {
        <app-error-state
          [message]="errorMessage()"
          [correlationId]="errorCorrelationId()"
          (retry)="reload()"
        />
      }
      @case ('notfound') {
        <app-empty-state
          [heading]="'i2p.connectors.httpApi.detail.notFound.heading' | transloco"
          [message]="'i2p.connectors.httpApi.detail.notFound.message' | transloco"
        />
      }
      @case ('loaded') {
        @if (instance(); as row) {
          <dl class="meta">
            <div><dt>Status</dt><dd>{{ row.status }}</dd></div>
            <div><dt>Source</dt><dd>{{ row.sourceKind }}</dd></div>
            <div><dt>Method</dt><dd>{{ row.httpMethod }}</dd></div>
            <div><dt>Path</dt><dd>{{ row.operationPath }}</dd></div>
            <div><dt>Destination</dt><dd>{{ row.destinationUrl }}</dd></div>
            <div><dt>Auth</dt><dd>{{ row.authScheme }}</dd></div>
            <div><dt>Network</dt><dd>{{ row.networkPathKind }}</dd></div>
            <div><dt>{{ 'i2p.connectors.httpApi.detail.lastTest' | transloco }}</dt>
              <dd>
                @if (row.lastTestedAtUtc) {
                  {{ row.lastTestStatusCode }} · {{ row.lastTestedAtUtc | displayTime }}
                  · {{ row.lastTestSucceeded ? 'ok' : 'failed' }}
                } @else {
                  —
                }
              </dd>
            </div>
          </dl>

          @if (canManage() && (row.status === 'Draft' || row.status === 'Approved' || row.status === 'Disabled' || row.status === 'Active')) {
            <section class="edit-panel" aria-label="Edit draft">
              <div class="form-group">
                <label class="form-label" for="edit-name">Name</label>
                <input id="edit-name" class="form-input" type="text" [(ngModel)]="edit.name" />
              </div>
              <div class="form-group">
                <label class="form-label" for="edit-url">Destination URL</label>
                <input id="edit-url" class="form-input" type="url" [(ngModel)]="edit.destinationUrl" />
              </div>
              <div class="form-group">
                <label class="form-label" for="edit-auth">Auth scheme</label>
                <select id="edit-auth" class="form-input" [(ngModel)]="edit.authScheme">
                  <option value="None">None</option>
                  <option value="BearerToken">BearerToken</option>
                  <option value="ApiKeyHeader">ApiKeyHeader</option>
                  <option value="OAuth2ClientCredentials">OAuth2ClientCredentials</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="edit-cred">Credential secret reference</label>
                <input id="edit-cred" class="form-input" type="text" [(ngModel)]="edit.credentialSecretReference" />
              </div>
              <div class="form-group">
                <label class="form-label" for="edit-net">Network path</label>
                <select id="edit-net" class="form-input" [(ngModel)]="edit.networkPathKind">
                  <option value="PublicHttps">PublicHttps</option>
                  <option value="ProvisionedCustomerRoute">ProvisionedCustomerRoute</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="edit-route">Provisioned route ID</label>
                <input id="edit-route" class="form-input" type="text" [(ngModel)]="edit.provisionedRouteId" />
              </div>
              <button type="button" class="btn-secondary" [disabled]="busy()" (click)="saveDraft()">
                {{ 'i2p.connectors.httpApi.detail.save' | transloco }}
              </button>
            </section>
          }

          <div class="actions">
            @if (canManage() && row.status === 'Draft') {
              <button type="button" class="btn-primary" [disabled]="busy()" (click)="requestApproval()">
                {{ 'i2p.connectors.httpApi.detail.requestApproval' | transloco }}
              </button>
            }
            @if (canApprove() && row.status === 'PendingApproval') {
              <button type="button" class="btn-primary" [disabled]="busy()" (click)="approve()">
                {{ 'i2p.connectors.httpApi.detail.approve' | transloco }}
              </button>
              <button type="button" class="btn-secondary" [disabled]="busy()" (click)="reject()">
                {{ 'i2p.connectors.httpApi.detail.reject' | transloco }}
              </button>
            }
            @if (canTest() && (row.status === 'Approved' || row.status === 'Active')) {
              <button type="button" class="btn-primary" [disabled]="busy()" (click)="test()">
                {{ 'i2p.connectors.httpApi.detail.test' | transloco }}
              </button>
            }
            @if (canActivate() && row.status === 'Approved') {
              <button type="button" class="btn-primary" [disabled]="busy()" (click)="activate()">
                {{ 'i2p.connectors.httpApi.detail.activate' | transloco }}
              </button>
            }
            @if (canManage() && (row.status === 'Approved' || row.status === 'Active')) {
              <button type="button" class="btn-secondary" [disabled]="busy()" (click)="deactivate()">
                {{ 'i2p.connectors.httpApi.detail.deactivate' | transloco }}
              </button>
            }
          </div>

          @if (actionError()) {
            <p class="form-error" role="alert">{{ actionError() }}</p>
          }

          @if (testResult(); as tr) {
            <section class="preview" aria-labelledby="preview-heading">
              <h2 id="preview-heading">{{ 'i2p.connectors.httpApi.detail.mappingPreview' | transloco }}</h2>
              <p>HTTP {{ tr.statusCode }} · {{ tr.contentType || 'n/a' }} · {{ tr.responseBytes }} bytes · {{ tr.succeeded ? 'ok' : 'failed' }}</p>
              @if (tr.message) {
                <p>{{ tr.message }}</p>
              }
              <pre class="outline">{{ tr.mappingOutline || '—' }}</pre>
            </section>
          } @else if (row.lastTestMappingOutline) {
            <section class="preview" aria-labelledby="preview-heading">
              <h2 id="preview-heading">{{ 'i2p.connectors.httpApi.detail.mappingPreview' | transloco }}</h2>
              <pre class="outline">{{ row.lastTestMappingOutline }}</pre>
            </section>
          }
        }
      }
    }
  `,
  styles: `
    .back-link { margin-bottom: 0.75rem; }
    .page-header { margin-bottom: 1rem; }
    .page-title { margin: 0 0 0.35rem; font-size: 1.5rem; }
    .page-subtitle { margin: 0; color: var(--text-color-secondary); }
    .meta { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr)); gap: 0.75rem 1.25rem; margin: 0 0 1.25rem; }
    .meta dt { font-size: 0.75rem; color: var(--text-color-secondary); }
    .meta dd { margin: 0.15rem 0 0; word-break: break-all; }
    .edit-panel { margin-bottom: 1rem; padding: 1rem; border: 1px solid var(--surface-border); }
    .form-group { display: flex; flex-direction: column; gap: 0.35rem; margin-bottom: 0.75rem; }
    .form-label { font-size: 0.875rem; font-weight: 500; }
    .form-input { padding: 0.5rem 0.65rem; border: 1px solid var(--surface-border); background: var(--surface-ground); color: var(--text-color); font: inherit; }
    .actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-bottom: 1rem; }
    .btn-primary, .btn-secondary { border: 1px solid transparent; padding: 0.5rem 0.9rem; font: inherit; cursor: pointer; }
    .btn-primary { background: var(--primary-color); color: var(--primary-color-text, #fff); }
    .btn-secondary { background: transparent; border-color: var(--surface-border); color: var(--text-color); }
    .btn-primary:disabled, .btn-secondary:disabled { opacity: 0.6; cursor: not-allowed; }
    .form-error { color: var(--red-500, #c62828); }
    .preview { margin-top: 1rem; }
    .outline { white-space: pre-wrap; font-size: 0.8125rem; padding: 0.75rem; border: 1px solid var(--surface-border); background: var(--surface-ground); overflow: auto; max-height: 24rem; }
  `,
})
export class HttpApiInstanceDetailPageComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  protected readonly pageState = signal<PageState>('loading');
  protected readonly instance = signal<HttpApiConnectorDetailDto | null>(null);
  protected readonly errorMessage = signal('');
  protected readonly errorCorrelationId = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly testResult = signal<HttpApiConnectorTestResultDto | null>(null);
  protected edit: UpdateHttpApiConnectorDraftRequest = this.emptyEdit();
  private id = '';

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') ?? '';
    this.reload();
  }

  protected canManage(): boolean {
    return this.auth.hasRole('Integration.Admin', 'Administrator');
  }

  protected canApprove(): boolean {
    return this.auth.hasRole('Integration.Admin', 'Administrator');
  }

  protected canActivate(): boolean {
    return this.auth.hasRole('Integration.Admin', 'Administrator');
  }

  protected canTest(): boolean {
    return this.auth.hasRole(
      'Integration.Operator',
      'Integration.Admin',
      'Administrator'
    );
  }

  protected reload(): void {
    this.pageState.set('loading');
    this.api.getHttpApiConnector(this.id).subscribe({
      next: (row) => {
        this.instance.set(row);
        this.edit = {
          name: row.name,
          operationMethod: row.operationMethod,
          operationPath: row.operationPath,
          destinationUrl: row.destinationUrl,
          queryParameters: row.queryParameters,
          authScheme: row.authScheme,
          credentialSecretReference: row.credentialSecretReference ?? null,
          apiKeyHeaderName: row.apiKeyHeaderName ?? null,
          tokenEndpointUrl: row.tokenEndpointUrl ?? null,
          networkPathKind: row.networkPathKind,
          provisionedRouteId: row.provisionedRouteId ?? null,
        };
        this.pageState.set('loaded');
      },
      error: (err: unknown) => this.handleLoadError(err),
    });
  }

  protected saveDraft(): void {
    this.runAction(() =>
      this.api.updateHttpApiConnectorDraft(this.id, {
        ...this.edit,
        name: this.edit.name.trim(),
        destinationUrl: this.edit.destinationUrl.trim(),
        operationPath: this.edit.operationPath.trim() || '/',
        credentialSecretReference: this.edit.authScheme === 'None'
          ? null
          : this.edit.credentialSecretReference?.trim() || null,
        apiKeyHeaderName: this.edit.authScheme === 'ApiKeyHeader'
          ? this.edit.apiKeyHeaderName?.trim() || null
          : null,
        tokenEndpointUrl: this.edit.authScheme === 'OAuth2ClientCredentials'
          ? this.edit.tokenEndpointUrl?.trim() || null
          : null,
        provisionedRouteId: this.edit.networkPathKind === 'ProvisionedCustomerRoute'
          ? this.edit.provisionedRouteId?.trim() || null
          : null,
      })
    );
  }

  protected requestApproval(): void {
    this.runAction(() => this.api.requestHttpApiConnectorApproval(this.id));
  }

  protected approve(): void {
    this.runAction(() => this.api.approveHttpApiConnector(this.id));
  }

  protected reject(): void {
    this.runAction(() => this.api.rejectHttpApiConnector(this.id));
  }

  protected activate(): void {
    this.runAction(() => this.api.activateHttpApiConnector(this.id));
  }

  protected deactivate(): void {
    this.runAction(() => this.api.deactivateHttpApiConnector(this.id));
  }

  protected test(): void {
    this.actionError.set(null);
    this.busy.set(true);
    this.api.testHttpApiConnector(this.id).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.testResult.set(result);
        this.reload();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.actionError.set(err instanceof ApiError ? err.message : 'Test failed.');
      },
    });
  }

  private runAction(action: () => import('rxjs').Observable<unknown>): void {
    this.actionError.set(null);
    this.busy.set(true);
    action().subscribe({
      next: () => {
        this.busy.set(false);
        this.reload();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.actionError.set(err instanceof ApiError ? err.message : 'Action failed.');
      },
    });
  }

  private handleLoadError(err: unknown): void {
    if (err instanceof ApiError) {
      this.errorMessage.set(err.message);
      this.errorCorrelationId.set(err.correlationId ?? null);
      if (err.isNotFound) {
        this.pageState.set('notfound');
      } else if (err.isUnauthorized || err.isForbidden) {
        this.pageState.set('unauthorized');
      } else {
        this.pageState.set('error');
      }
    } else {
      this.errorMessage.set('Failed to load instance.');
      this.pageState.set('error');
    }
  }

  private emptyEdit(): UpdateHttpApiConnectorDraftRequest {
    return {
      name: '',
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
