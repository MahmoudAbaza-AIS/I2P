import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoModule } from '@jsverse/transloco';
import { ApiError } from '../../../../core/http/api-error';
import { DisplayTimePipe } from '../../../../core/time/display-time.pipe';
import { RelativeTimePipe } from '../../../../core/time/relative-time.pipe';
import { EmptyStateComponent } from '../../../../shared/state/empty-state.component';
import { ErrorStateComponent } from '../../../../shared/state/error-state.component';
import { LoadingStateComponent } from '../../../../shared/state/loading-state.component';
import { UnauthorizedStateComponent } from '../../../../shared/state/unauthorized-state.component';
import { IntegrationApiService } from '../../data/integration-api.service';
import { ConfiguredConnectorDetailDto } from '../../data/integration.models';
import { ConnectorIconComponent, ConnectorIconName, connectorTypeIcon } from './connector-icon.component';

type PageState = 'loading' | 'loaded' | 'error' | 'unauthorized' | 'notfound';

@Component({
  selector: 'app-configured-connector-detail-page',
  standalone: true,
  imports: [
    RouterLink,
    TranslocoModule,
    DisplayTimePipe,
    RelativeTimePipe,
    LoadingStateComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    UnauthorizedStateComponent,
    ConnectorIconComponent,
  ],
  template: `
    <p class="back-link">
      <a routerLink="/i2p/connectors">
        <app-connector-icon name="back" class="back-icon" />
        {{ 'shell.sections.connectors' | transloco }}
      </a>
    </p>

    @switch (pageState()) {
      @case ('loading') {
        <app-loading-state [label]="'i2p.connectors.center.detail.loading' | transloco" />
      }
      @case ('unauthorized') {
        <app-unauthorized-state />
      }
      @case ('notfound') {
        <app-empty-state
          [heading]="'i2p.connectors.center.detail.notFound' | transloco"
          [message]="'i2p.connectors.center.detail.notFoundMessage' | transloco"
        />
      }
      @case ('error') {
        <app-error-state
          [message]="errorMessage()"
          [correlationId]="errorCorrelationId()"
          (retry)="load()"
        />
      }
      @case ('loaded') {
        @if (connector(); as c) {
          <div class="page-header">
            <h1 class="page-title">
              <span class="type-icon"><app-connector-icon [name]="typeIcon(c.type)" /></span>
              {{ c.label }}
            </h1>
            <p class="page-subtitle">{{ c.typeDisplayName }} · {{ c.instanceId }}</p>
          </div>

          <dl class="meta">
            <div>
              <dt>{{ 'i2p.connectors.center.col.instance' | transloco }}</dt>
              <dd>{{ c.instanceId }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.center.col.label' | transloco }}</dt>
              <dd>{{ c.label }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.center.col.type' | transloco }}</dt>
              <dd>{{ c.typeDisplayName }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.center.col.state' | transloco }}</dt>
              <dd><span class="status"><app-connector-icon name="check" /> {{ c.state }}</span></dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.center.detail.format' | transloco }}</dt>
              <dd>{{ c.parametersFormat.toUpperCase() }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.center.col.created' | transloco }}</dt>
              <dd [attr.title]="c.createdAtUtc | displayTime">{{ c.createdAtUtc | relativeTime }}</dd>
            </div>
            <div>
              <dt>{{ 'i2p.connectors.center.detail.createdBy' | transloco }}</dt>
              <dd>{{ c.createdBy }}</dd>
            </div>
          </dl>

          <section class="card" aria-labelledby="parameters-heading">
            <h2 id="parameters-heading">
              <app-connector-icon name="code" />
              {{ 'i2p.connectors.center.dialog.parameters' | transloco }}
            </h2>
            <p class="note">
              <app-connector-icon name="lock" />
              {{ 'i2p.connectors.center.detail.redaction' | transloco }}
            </p>
            <pre class="parameters">{{ c.parameters }}</pre>
          </section>
        }
      }
    }
  `,
  styles: [`
    .back-link { margin: 0 0 0.75rem; font-size: 0.875rem; }
    .back-link a { display: inline-flex; align-items: center; gap: 0.3rem; }
    :host-context([dir='rtl']) .back-icon { transform: scaleX(-1); }
    .page-header { margin-bottom: 1.25rem; }
    .page-title {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      margin: 0 0 0.3rem;
      font-size: 1.5rem;
    }
    .type-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2.4rem;
      height: 2.4rem;
      border-radius: 10px;
      background: color-mix(in srgb, var(--primary-color) 12%, transparent);
      color: var(--primary-color);
      font-size: 1.25rem;
    }
    .page-subtitle { margin: 0; color: var(--text-color-secondary); }
    .meta {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr));
      gap: 0.75rem 1.25rem;
      margin: 0 0 1.25rem;
      padding: 1rem 1.25rem;
      border: 1px solid var(--surface-border);
      border-radius: 12px;
      background: var(--surface-card);
    }
    .meta dt { font-size: 0.75rem; color: var(--text-color-secondary); text-transform: uppercase; letter-spacing: 0.03em; }
    .meta dd { margin: 0.2rem 0 0; font-weight: 500; word-break: break-word; }
    .status {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
      font-size: 0.75rem;
      background: color-mix(in srgb, var(--color-success) 16%, transparent);
      color: var(--color-success);
    }
    .card {
      padding: 1rem 1.25rem;
      border: 1px solid var(--surface-border);
      border-radius: 12px;
      background: var(--surface-card);
    }
    .card h2 {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      margin: 0 0 0.25rem;
      font-size: 1.0625rem;
    }
    .note {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      margin: 0 0 0.75rem;
      color: var(--text-color-secondary);
      font-size: 0.8125rem;
    }
    .parameters {
      margin: 0;
      padding: 1rem;
      max-height: 32rem;
      overflow: auto;
      white-space: pre-wrap;
      word-break: break-word;
      border: 1px solid var(--surface-border);
      border-radius: 8px;
      background: var(--surface-ground);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
  `],
})
export class ConfiguredConnectorDetailPageComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly connector = signal<ConfiguredConnectorDetailDto | null>(null);
  protected readonly pageState = signal<PageState>('loading');
  protected readonly errorMessage = signal('');
  protected readonly errorCorrelationId = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  protected typeIcon(type: string): ConnectorIconName {
    return connectorTypeIcon(type, type === 'soap' || type === 'rest' ? 'API / Web Service' : '');
  }

  protected load(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.pageState.set('notfound');
      return;
    }

    this.pageState.set('loading');
    this.api.getConfiguredConnector(id).subscribe({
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
          this.errorMessage.set(err instanceof ApiError ? err.message : 'The connector could not be loaded.');
          this.errorCorrelationId.set(err instanceof ApiError ? err.correlationId ?? null : null);
          this.pageState.set('error');
        }
      },
    });
  }
}
