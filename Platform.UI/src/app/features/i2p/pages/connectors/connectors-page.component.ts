import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AuthService } from '../../../../core/auth/auth.service';
import { AccountSettingsService } from '../../../../core/account/account-settings.service';
import { ApiError } from '../../../../core/http/api-error';
import { DisplayTimePipe } from '../../../../core/time/display-time.pipe';
import { RelativeTimePipe } from '../../../../core/time/relative-time.pipe';
import { ErrorStateComponent } from '../../../../shared/state/error-state.component';
import { LoadingStateComponent } from '../../../../shared/state/loading-state.component';
import { UnauthorizedStateComponent } from '../../../../shared/state/unauthorized-state.component';
import { IntegrationApiService } from '../../data/integration-api.service';
import {
  ApiConnectorListItemDto,
  ConfiguredConnectorListItemDto,
  ConnectorActionName,
  ConnectorActionResultDto,
  ConnectorActionSource,
  ConnectorTypeDto,
  HttpApiConnectorListItemDto,
  PagedResultDto,
} from '../../data/integration.models';
import { ConfigureConnectorDialogComponent } from './configure-connector-dialog.component';
import { ConnectorTreeViewComponent } from './connector-tree-view.component';
import { ConnectorIconComponent, ConnectorIconName, connectorTypeIcon } from './connector-icon.component';

type PageState = 'loading' | 'loaded' | 'error' | 'unauthorized';
type PageTab = 'instances' | 'catalog';

interface CatalogGroup {
  category: string;
  icon: ConnectorIconName;
  types: ConnectorTypeDto[];
}

interface ToastMessage {
  id: number;
  kind: 'success' | 'error' | 'info';
  title: string;
  message: string;
  icon: ConnectorIconName;
}

interface InstanceRow {
  key: string;
  id: string;
  actionSource: ConnectorActionSource;
  instanceId: string;
  label: string;
  type: string;
  typeKey: string;
  state: string;
  driver: string;
  readWrite: string;
  createdAtUtc: string;
  link: (string | undefined)[];
  source: string;
}

@Component({
  selector: 'app-connectors-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    TranslocoModule,
    DisplayTimePipe,
    RelativeTimePipe,
    LoadingStateComponent,
    ErrorStateComponent,
    UnauthorizedStateComponent,
    ConfigureConnectorDialogComponent,
    ConnectorTreeViewComponent,
    ConnectorIconComponent,
  ],
  template: `
    <div class="page-header">
      <h1 class="page-title">
        <app-connector-icon name="plug" />
        {{ 'i2p.connectors.center.title' | transloco }}
      </h1>
      <p class="page-subtitle">{{ 'i2p.connectors.center.subtitle' | transloco }}</p>
    </div>

    @switch (pageState()) {
      @case ('loading') {
        <app-loading-state [label]="'i2p.connectors.center.loading' | transloco" />
      }
      @case ('unauthorized') {
        <app-unauthorized-state />
      }
      @case ('error') {
        <app-error-state
          [heading]="'common.error.heading' | transloco"
          [message]="errorMessage()"
          [correlationId]="errorCorrelationId()"
          (retry)="load()"
        />
      }
      @case ('loaded') {
        <div class="toolbar">
          @if (canManage()) {
            <button type="button" class="btn-primary" (click)="openDialog()">
              <app-connector-icon name="plus" />
              {{ 'i2p.connectors.center.configure' | transloco }}
            </button>
          }
          @if (successMessage()) {
            <span class="success" role="status">
              <app-connector-icon name="check" />
              {{ successMessage() }}
            </span>
          }
        </div>

        <div class="tabs" role="tablist" [attr.aria-label]="'i2p.connectors.center.tabsLabel' | transloco">
          <button
            type="button"
            role="tab"
            id="tab-instances"
            class="tab"
            [class.tab--active]="activeTab() === 'instances'"
            [attr.aria-selected]="activeTab() === 'instances'"
            aria-controls="panel-instances"
            [tabindex]="activeTab() === 'instances' ? 0 : -1"
            (click)="activeTab.set('instances')"
            (keydown)="onTabKeydown($event)"
          >
            <app-connector-icon name="plug" />
            {{ 'i2p.connectors.center.instances' | transloco }}
            <span class="count">{{ rows().length }}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="tab-catalog"
            class="tab"
            [class.tab--active]="activeTab() === 'catalog'"
            [attr.aria-selected]="activeTab() === 'catalog'"
            aria-controls="panel-catalog"
            [tabindex]="activeTab() === 'catalog' ? 0 : -1"
            (click)="activeTab.set('catalog')"
            (keydown)="onTabKeydown($event)"
          >
            <app-connector-icon name="catalog" />
            {{ 'i2p.connectors.center.catalog' | transloco }}
            <span class="count">{{ types().length }}</span>
          </button>
        </div>

        @if (activeTab() === 'instances') {
        <section
          id="panel-instances"
          class="card"
          role="tabpanel"
          aria-labelledby="tab-instances"
        >
          <div class="card-heading">
            <h2 id="instances-heading">
              <app-connector-icon name="plug" />
              {{ 'i2p.connectors.center.instances' | transloco }}
            </h2>
            <span class="count">{{ rows().length }}</span>
            <div class="view-switch" role="group" [attr.aria-label]="'i2p.connectors.center.tree.viewMode' | transloco">
              <button
                type="button"
                class="view-option"
                [class.view-option--active]="instanceView() === 'list'"
                [attr.aria-pressed]="instanceView() === 'list'"
                (click)="selectView('list')"
              >
                <app-connector-icon name="format" />
                {{ 'i2p.connectors.center.tree.listView' | transloco }}
              </button>
              <button
                type="button"
                class="view-option"
                [class.view-option--active]="instanceView() === 'tree'"
                [attr.aria-pressed]="instanceView() === 'tree'"
                (click)="selectView('tree')"
              >
                <app-connector-icon name="catalog" />
                {{ 'i2p.connectors.center.tree.treeView' | transloco }}
              </button>
            </div>
          </div>

          @if (rows().length === 0) {
            <div class="empty">
              <span class="empty-icon"><app-connector-icon name="plug" /></span>
              <p class="empty-title">{{ 'i2p.connectors.center.empty.heading' | transloco }}</p>
              <p>{{ 'i2p.connectors.center.empty.message' | transloco }}</p>
            </div>
          } @else if (instanceView() === 'tree') {
            <app-connector-tree-view
              [rows]="rows()"
              [canTest]="canTest()"
              [canManage]="canManage()"
              [busyKeys]="busyRows()"
              (action)="runAction($event.row, $event.action)"
            />
          } @else {
            <div class="table-wrap">
              <table class="table" [attr.aria-label]="'i2p.connectors.center.instances' | transloco">
                <thead>
                  <tr>
                    <th scope="col">{{ 'i2p.connectors.center.col.instance' | transloco }}</th>
                    <th scope="col">{{ 'i2p.connectors.center.col.label' | transloco }}</th>
                    <th scope="col">{{ 'i2p.connectors.center.col.type' | transloco }}</th>
                    <th scope="col">{{ 'i2p.connectors.center.col.state' | transloco }}</th>
                    <th scope="col" class="col-wide">{{ 'i2p.connectors.center.col.driver' | transloco }}</th>
                    <th scope="col">{{ 'i2p.connectors.center.col.readWrite' | transloco }}</th>
                    <th scope="col" class="col-wide">{{ 'i2p.connectors.center.col.created' | transloco }}</th>
                    <th scope="col">{{ 'i2p.connectors.center.col.actions' | transloco }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of rows(); track row.key) {
                    <tr>
                      <td [attr.data-label]="'i2p.connectors.center.col.instance' | transloco">
                        <span class="cell-value">
                          <a
                            class="instance-link has-tooltip"
                            [routerLink]="row.link"
                            [attr.aria-label]="('i2p.connectors.center.actions.viewTooltip' | transloco: { name: row.instanceId })"
                            [attr.data-tooltip]="'i2p.connectors.center.actions.viewTooltip' | transloco: { name: row.instanceId }"
                          >{{ row.instanceId }}</a>
                          <span class="source">{{ row.source }}</span>
                        </span>
                      </td>
                      <td [attr.data-label]="'i2p.connectors.center.col.label' | transloco">
                        <span class="cell-value">{{ row.label }}</span>
                      </td>
                      <td [attr.data-label]="'i2p.connectors.center.col.type' | transloco">
                        <span class="type-cell cell-value">
                          <span class="type-icon"><app-connector-icon [name]="iconFor(row.typeKey)" /></span>
                          {{ row.type }}
                        </span>
                      </td>
                      <td [attr.data-label]="'i2p.connectors.center.col.state' | transloco">
                        <span class="status" [class]="stateClass(row.state)">{{ row.state }}</span>
                      </td>
                      <td class="col-wide" [attr.data-label]="'i2p.connectors.center.col.driver' | transloco">
                        <span class="cell-value">{{ row.driver }}</span>
                      </td>
                      <td [attr.data-label]="'i2p.connectors.center.col.readWrite' | transloco">
                        <span class="cell-value">{{ row.readWrite }}</span>
                      </td>
                      <td class="col-wide" [attr.data-label]="'i2p.connectors.center.col.created' | transloco">
                        <span class="cell-value" [attr.title]="row.createdAtUtc | displayTime">{{ row.createdAtUtc | relativeTime }}</span>
                      </td>
                      <td [attr.data-label]="'i2p.connectors.center.col.actions' | transloco">
                        <div class="row-actions">
                          @if (canTest()) {
                            <button
                              type="button"
                              class="btn-primary btn-small icon-action has-tooltip"
                              [disabled]="isBusy(row)"
                              [attr.aria-label]="('i2p.connectors.center.actions.test' | transloco) + ' ' + row.instanceId"
                              [attr.data-tooltip]="'i2p.connectors.center.actions.testTooltip' | transloco: { name: row.instanceId }"
                              (click)="runAction(row, 'test')"
                            >
                              <app-connector-icon name="test" />
                            </button>
                          }
                          @if (canManage()) {
                            <button
                              type="button"
                              class="btn-secondary btn-small icon-action has-tooltip"
                              [disabled]="isBusy(row)"
                              [attr.aria-label]="('i2p.connectors.center.actions.start' | transloco) + ' ' + row.instanceId"
                              [attr.data-tooltip]="'i2p.connectors.center.actions.startTooltip' | transloco: { name: row.instanceId }"
                              (click)="runAction(row, 'start')"
                            >
                              <app-connector-icon name="start" />
                            </button>
                            <button
                              type="button"
                              class="btn-danger btn-small icon-action has-tooltip"
                              [disabled]="isBusy(row)"
                              [attr.aria-label]="('i2p.connectors.center.actions.stop' | transloco) + ' ' + row.instanceId"
                              [attr.data-tooltip]="'i2p.connectors.center.actions.stopTooltip' | transloco: { name: row.instanceId }"
                              (click)="runAction(row, 'stop')"
                            >
                              <app-connector-icon name="stop" />
                            </button>
                          }
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
        }

        @if (activeTab() === 'catalog') {
        <section
          id="panel-catalog"
          class="catalog-panel"
          role="tabpanel"
          aria-labelledby="tab-catalog"
        >
          <div class="catalog-toolbar">
            <div>
              <h2 class="catalog-title">
                <app-connector-icon name="catalog" />
                {{ 'i2p.connectors.center.catalog' | transloco }}
              </h2>
              <p class="catalog-note">{{ 'i2p.connectors.center.catalogNote' | transloco }}</p>
            </div>
            <label class="search">
              <span class="visually-hidden">{{ 'i2p.connectors.center.search' | transloco }}</span>
              <input
                type="search"
                class="search-input"
                [placeholder]="'i2p.connectors.center.search' | transloco"
                [ngModel]="catalogQuery()"
                (ngModelChange)="catalogQuery.set($event)"
              />
            </label>
          </div>

          <div class="filters" role="group" [attr.aria-label]="'i2p.connectors.center.filterCategory' | transloco">
            <button
              type="button"
              class="filter"
              [class.filter--active]="categoryFilter() === ''"
              [attr.aria-pressed]="categoryFilter() === ''"
              (click)="categoryFilter.set('')"
            >
              {{ 'i2p.connectors.center.allCategories' | transloco }}
            </button>
            @for (group of allGroups(); track group.category) {
              <button
                type="button"
                class="filter"
                [class.filter--active]="categoryFilter() === group.category"
                [attr.aria-pressed]="categoryFilter() === group.category"
                (click)="categoryFilter.set(group.category)"
              >
                <app-connector-icon [name]="group.icon" />
                {{ group.category }}
              </button>
            }
          </div>

          @if (visibleGroups().length === 0) {
            <div class="card empty">
              <p class="empty-title">{{ 'i2p.connectors.center.noMatches' | transloco }}</p>
            </div>
          }

          @for (group of visibleGroups(); track group.category) {
            <section class="catalog-group" [attr.aria-labelledby]="'group-' + group.category">
              <h3 class="group-title" [id]="'group-' + group.category">
                <app-connector-icon [name]="group.icon" />
                {{ group.category }}
                <span class="count">{{ group.types.length }}</span>
              </h3>
              <div class="catalog-grid">
                @for (type of group.types; track type.type) {
                  <article
                    class="type-card"
                    [class.type-card--available]="type.configurable"
                    [class.type-card--unavailable]="!type.configurable"
                  >
                    <div class="type-card-head">
                      <span class="type-icon type-icon--large">
                        <app-connector-icon [name]="typeIcon(type)" />
                      </span>
                      <div class="type-card-title">
                        <span class="type-name">{{ type.displayName }}</span>
                        <span class="type-category">{{ type.category }}</span>
                      </div>
                    </div>
                    <dl class="type-meta">
                      <div>
                        <dt>{{ 'i2p.connectors.center.col.productionDriver' | transloco }}</dt>
                        <dd>{{ type.productionDriver
                          ? ('i2p.connectors.center.yes' | transloco)
                          : ('i2p.connectors.center.frameworkAdapter' | transloco) }}</dd>
                      </div>
                      <div>
                        <dt>{{ 'i2p.connectors.center.col.read' | transloco }}</dt>
                        <dd>{{ type.readSupported
                          ? ('i2p.connectors.center.yes' | transloco)
                          : ('i2p.connectors.center.no' | transloco) }}</dd>
                      </div>
                      <div>
                        <dt>{{ 'i2p.connectors.center.col.write' | transloco }}</dt>
                        <dd>{{ type.writeSupported
                          ? ('i2p.connectors.center.yes' | transloco)
                          : ('i2p.connectors.center.no' | transloco) }}</dd>
                      </div>
                    </dl>
                    <div class="type-card-footer">
                      @if (type.configurable) {
                        <span class="status good">
                          <app-connector-icon name="check" />
                          {{ 'i2p.connectors.center.available' | transloco }}
                        </span>
                      } @else {
                        <span class="status muted">
                          <app-connector-icon name="lock" />
                          {{ 'i2p.connectors.center.comingSoon' | transloco }}
                        </span>
                      }
                      @if (type.configurable && canManage()) {
                        <button type="button" class="btn-primary btn-small card-action" (click)="openDialog(type.type)">
                          <app-connector-icon name="plus" />
                          {{ 'i2p.connectors.center.configureType' | transloco }}
                        </button>
                      }
                    </div>
                  </article>
                }
              </div>
            </section>
          }
        </section>
        }
      }
    }

    <div class="toast-region" aria-live="polite" aria-atomic="false">
      @for (toast of toasts(); track toast.id) {
        <div
          class="toast"
          [class.toast--success]="toast.kind === 'success'"
          [class.toast--error]="toast.kind === 'error'"
          [class.toast--info]="toast.kind === 'info'"
          [attr.role]="toast.kind === 'error' ? 'alert' : 'status'"
        >
          <span class="toast-icon">
            <app-connector-icon [name]="toast.icon" />
          </span>
          <div class="toast-body">
            <strong class="toast-title">{{ toast.title }}</strong>
            <span class="toast-message">{{ toast.message }}</span>
          </div>
          <button
            type="button"
            class="toast-close"
            (click)="dismissToast(toast.id)"
            [attr.aria-label]="'i2p.connectors.center.actions.dismiss' | transloco"
          >
            <app-connector-icon name="close" />
          </button>
        </div>
      }
    </div>

    @if (dialogOpen()) {
      <app-configure-connector-dialog
        [types]="types()"
        [existingInstanceIds]="existingInstanceIds()"
        [initialType]="initialType()"
        (closed)="dialogOpen.set(false)"
        (saved)="onSaved($event)"
      />
    }
  `,
  styles: [`
    .page-header { margin-bottom: 1.25rem; }
    .page-title {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      margin: 0 0 0.3rem;
      font-size: 1.5rem;
      font-weight: 700;
    }
    .page-title app-connector-icon { color: var(--primary-color); }
    .page-subtitle { margin: 0; color: var(--text-color-secondary); }
    .toolbar {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .btn-primary, .btn-secondary {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      border: 1px solid transparent;
      border-radius: 8px;
      padding: 0.55rem 1rem;
      font: inherit;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-primary {
      background: var(--primary-color);
      color: var(--primary-color-text, #fff);
      font-weight: 600;
    }
    .btn-primary:hover { filter: brightness(1.08); }
    .btn-secondary {
      background: transparent;
      border-color: var(--surface-border);
      color: var(--text-color);
    }
    .btn-secondary:hover { background: var(--surface-hover); }
    .btn-small { padding: 0.3rem 0.7rem; font-size: 0.8125rem; }
    .pill {
      padding: 0.4rem 0.8rem;
      border: 1px solid var(--surface-border);
      border-radius: 999px;
      background: var(--surface-card);
      color: var(--text-color-secondary);
      font-size: 0.8125rem;
    }
    .success {
      color: var(--color-success);
      font-size: 0.875rem;
      font-weight: 500;
    }
    .card {
      background: var(--surface-card);
      border: 1px solid var(--surface-border);
      border-radius: 12px;
      padding: 1rem 1.25rem 0.5rem;
    }
    .section { margin-top: 1.25rem; }
    .card-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
      margin-bottom: 0.5rem;
    }
    .card-heading h2 { margin: 0; font-size: 1.0625rem; }
    .view-switch {
      display: inline-flex;
      margin-inline-start: auto;
      padding: 0.2rem;
      gap: 0.2rem;
      border: 1px solid var(--surface-border);
      border-radius: 10px;
      background: var(--surface-ground);
    }
    .view-option {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.35rem 0.7rem;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--text-color-secondary);
      font: inherit;
      font-size: 0.8125rem;
      font-weight: 600;
      cursor: pointer;
    }
    .view-option:hover { color: var(--text-color); background: var(--surface-hover); }
    .view-option--active {
      background: var(--surface-card);
      color: var(--primary-color);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
    }
    .view-option:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 1px;
    }
    .count {
      min-width: 1.75rem;
      padding: 0.1rem 0.5rem;
      border-radius: 999px;
      text-align: center;
      background: var(--surface-hover);
      color: var(--text-color-secondary);
      font-size: 0.8125rem;
    }
    .catalog-note { margin: 0.25rem 0 0; color: var(--text-color-secondary); font-size: 0.8125rem; }
    .tabs {
      display: flex;
      gap: 0.25rem;
      margin-bottom: 1rem;
      border-bottom: 1px solid var(--surface-border);
    }
    .tab {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: -1px;
      padding: 0.7rem 1rem;
      border: 0;
      border-bottom: 2px solid transparent;
      background: transparent;
      color: var(--text-color-secondary);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .tab:hover { color: var(--text-color); }
    .tab--active {
      color: var(--primary-color);
      border-bottom-color: var(--primary-color);
    }
    .tab .count { font-weight: 500; }
    .card-heading h2, .catalog-title, .group-title {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }
    .success { display: inline-flex; align-items: center; gap: 0.35rem; }
    .type-cell { display: inline-flex; align-items: center; gap: 0.5rem; white-space: nowrap; }
    .type-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.75rem;
      height: 1.75rem;
      border-radius: 8px;
      background: color-mix(in srgb, var(--primary-color) 12%, transparent);
      color: var(--primary-color);
      font-size: 1rem;
      flex-shrink: 0;
    }
    .type-icon--large {
      width: 2.4rem;
      height: 2.4rem;
      font-size: 1.25rem;
    }
    .empty-icon {
      display: inline-flex;
      margin-bottom: 0.5rem;
      font-size: 1.75rem;
      color: var(--text-muted);
    }
    .catalog-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 1rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .catalog-title { margin: 0; font-size: 1.0625rem; }
    .search-input {
      min-width: 16rem;
      padding: 0.55rem 0.8rem;
      border: 1px solid var(--surface-border);
      border-radius: 8px;
      background: var(--surface-card);
      color: var(--text-color);
      font: inherit;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 1.25rem;
    }
    .filter {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.35rem 0.75rem;
      border: 1px solid var(--surface-border);
      border-radius: 999px;
      background: var(--surface-card);
      color: var(--text-color-secondary);
      font: inherit;
      font-size: 0.8125rem;
      cursor: pointer;
    }
    .filter:hover { background: var(--surface-hover); color: var(--text-color); }
    .filter--active {
      border-color: var(--primary-color);
      background: color-mix(in srgb, var(--primary-color) 12%, transparent);
      color: var(--primary-color);
      font-weight: 600;
    }
    .catalog-group { margin-bottom: 1.5rem; }
    .group-title {
      margin: 0 0 0.75rem;
      font-size: 0.9375rem;
      color: var(--text-color);
    }
    .catalog-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
      gap: 0.85rem;
    }
    .type-card {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
      padding: 1rem;
      border: 1px solid var(--surface-border);
      border-radius: 12px;
      background: var(--surface-card);
    }
    .type-card--available {
      border-color: color-mix(in srgb, var(--primary-color) 55%, var(--surface-border));
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--primary-color) 18%, transparent);
    }
    .type-card--unavailable .type-icon {
      background: var(--surface-hover);
      color: var(--text-color-secondary);
    }
    .type-card--unavailable .type-name { color: var(--text-color-secondary); }
    .type-card-head {
      display: flex;
      align-items: center;
      gap: 0.7rem;
    }
    .type-card-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-top: auto;
      padding-top: 0.75rem;
      border-top: 1px solid var(--surface-border);
    }
    .type-card-title {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .type-category { font-size: 0.75rem; color: var(--text-color-secondary); }
    .type-card .status {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
    }
    .type-meta {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.5rem;
      margin: 0;
    }
    .type-meta dt {
      font-size: 0.6875rem;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--text-color-secondary);
    }
    .type-meta dd { margin: 0.15rem 0 0; font-size: 0.8125rem; }
    .card-action { margin-inline-start: auto; }
    .catalog-grid {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr));
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    @media (max-width: 640px) {
      .search-input { min-width: 0; width: 100%; }
      .tab { padding-inline: 0.65rem; }
    }
    .table-wrap { overflow-x: auto; }
    .table {
      width: 100%;
      border-collapse: collapse;
      min-width: 44rem;
    }
    @media (max-width: 1100px) and (min-width: 769px) {
      .table { min-width: 0; }
      .table .col-wide { display: none; }
    }
    @media (max-width: 768px) {
      .card { padding: 0.85rem; }
      .table-wrap { overflow: visible; }
      .table { min-width: 0; }
      .table, .table tbody, .table tr, .table td { display: block; width: 100%; }
      .table thead {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .table tbody tr {
        margin-bottom: 0.75rem;
        padding: 0.5rem 0.75rem;
        border: 1px solid var(--surface-border);
        border-radius: 10px;
        background: var(--surface-ground);
      }
      .table tbody tr:last-child { margin-bottom: 0.5rem; }
      .table td,
      .table td.col-wide {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 0.45rem 0;
        border-bottom: 1px solid var(--surface-border);
        text-align: end;
      }
      .table td:last-child { border-bottom: 0; }
      .table td::before {
        content: attr(data-label);
        flex: 0 0 auto;
        color: var(--text-color-secondary);
        font-size: 0.75rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        text-align: start;
      }
      .table td .cell-value {
        min-width: 0;
        overflow-wrap: anywhere;
        text-align: end;
      }
      .table td .type-cell {
        justify-content: flex-end;
        white-space: normal;
      }
      .tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .tab {
        justify-content: center;
        text-align: center;
        padding-inline: 0.5rem;
        font-size: 0.875rem;
      }
      .catalog-grid { grid-template-columns: minmax(0, 1fr); }
      .catalog-toolbar .search { width: 100%; }
    }
    .table th, .table td {
      padding: 0.7rem 0.65rem;
      border-bottom: 1px solid var(--surface-border);
      text-align: start;
      font-size: 0.875rem;
      vertical-align: middle;
    }
    .table th {
      color: var(--text-color-secondary);
      font-weight: 600;
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      white-space: nowrap;
    }
    .table tbody tr:hover { background: var(--surface-hover); }
    .table tbody tr:last-child td { border-bottom: 0; }
    .instance-link {
      display: block;
      font-weight: 600;
      color: var(--primary-color);
      text-decoration: none;
    }
    .instance-link:hover { text-decoration: underline; }
    .source {
      display: block;
      margin-top: 0.1rem;
      font-size: 0.75rem;
      color: var(--text-color-secondary);
    }
    .type-name { font-weight: 500; }
    .row-available { background: color-mix(in srgb, var(--primary-color) 5%, transparent); }
    .status {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      white-space: nowrap;
    }
    .good { background: color-mix(in srgb, var(--color-success) 16%, transparent); color: var(--color-success); }
    .warn { background: color-mix(in srgb, var(--color-warning) 18%, transparent); color: color-mix(in srgb, var(--color-warning) 80%, var(--text-color)); }
    .bad { background: color-mix(in srgb, var(--color-danger) 16%, transparent); color: var(--color-danger); }
    .info { background: color-mix(in srgb, var(--color-info) 14%, transparent); color: var(--color-info); }
    .muted { background: var(--surface-hover); color: var(--text-color-secondary); }
    .empty {
      padding: 2rem 1rem;
      text-align: center;
      color: var(--text-color-secondary);
    }
    .empty p { margin: 0.25rem 0; }
    .empty-title { color: var(--text-color); font-weight: 600; }
  `],
})
export class ConnectorsPageComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);
  private readonly auth = inject(AuthService);
  private readonly accountSettings = inject(AccountSettingsService);
  private viewChosenByUser = false;
  private readonly transloco = inject(TranslocoService);
  private toastSequence = 0;
  private readonly toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

  protected readonly toasts = signal<ToastMessage[]>([]);
  protected readonly busyRows = signal<ReadonlySet<string>>(new Set());

  protected readonly pageState = signal<PageState>('loading');
  protected readonly types = signal<ConnectorTypeDto[]>([]);
  protected readonly rows = signal<InstanceRow[]>([]);
  protected readonly errorMessage = signal('');
  protected readonly errorCorrelationId = signal<string | null>(null);
  protected readonly dialogOpen = signal(false);
  protected readonly successMessage = signal<string | null>(null);
  protected readonly activeTab = signal<PageTab>('instances');
  protected readonly instanceView = signal<'list' | 'tree'>('list');
  protected readonly initialType = signal('');
  protected readonly catalogQuery = signal('');
  protected readonly categoryFilter = signal('');

  protected readonly allGroups = computed<CatalogGroup[]>(() => this.groupTypes(this.types()));

  protected readonly visibleGroups = computed<CatalogGroup[]>(() => {
    const query = this.catalogQuery().trim().toLowerCase();
    const category = this.categoryFilter();
    const filtered = this.types().filter((type) => {
      const matchesCategory = !category || type.category === category;
      const matchesQuery =
        !query ||
        type.displayName.toLowerCase().includes(query) ||
        type.category.toLowerCase().includes(query) ||
        type.type.toLowerCase().includes(query);
      return matchesCategory && matchesQuery;
    });
    return this.groupTypes(filtered);
  });

  protected readonly existingInstanceIds = computed(() =>
    this.rows().map((row) => row.instanceId)
  );

  constructor() {
    effect(() => {
      const preferredView = this.accountSettings.connectorView();
      if (preferredView && !this.viewChosenByUser) {
        this.instanceView.set(preferredView);
      }
    });
  }

  ngOnInit(): void {
    this.load();
  }

  protected selectView(view: 'list' | 'tree'): void {
    this.viewChosenByUser = true;
    this.instanceView.set(view);
  }

  protected canManage(): boolean {
    return this.auth.hasRole('Integration.Admin', 'Administrator');
  }

  protected canTest(): boolean {
    return this.auth.hasRole('Integration.Operator', 'Integration.Admin', 'Administrator');
  }

  protected isBusy(row: InstanceRow): boolean {
    return this.busyRows().has(row.key);
  }

  protected runAction(row: InstanceRow, action: ConnectorActionName): void {
    if (this.isBusy(row)) {
      return;
    }

    this.busyRows.update((rows) => new Set(rows).add(row.key));
    const actionLabel = this.transloco.translate(`i2p.connectors.center.actions.${action}`);

    this.api.runConnectorAction(row.actionSource, row.id, action).subscribe({
      next: (result) => {
        this.clearBusy(row.key);
        this.rows.update((rows) =>
          rows.map((item) => (item.key === row.key ? { ...item, state: result.state } : item))
        );
        this.showActionToast(row, action, actionLabel, result);
      },
      error: (err: unknown) => {
        this.clearBusy(row.key);
        const detail =
          err instanceof ApiError
            ? err.isForbidden
              ? this.transloco.translate('i2p.connectors.center.actions.forbidden')
              : err.message
            : this.transloco.translate('i2p.connectors.center.actions.requestFailed');
        this.pushToast({
          kind: 'error',
          title: this.transloco.translate('i2p.connectors.center.actions.failedTitle', {
            action: actionLabel,
            name: row.instanceId,
          }),
          message: detail,
          icon: this.actionIcon(action),
        });
      },
    });
  }

  protected dismissToast(id: number): void {
    const timer = this.toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.toastTimers.delete(id);
    }
    this.toasts.update((items) => items.filter((item) => item.id !== id));
  }

  private clearBusy(key: string): void {
    this.busyRows.update((rows) => {
      const next = new Set(rows);
      next.delete(key);
      return next;
    });
  }

  private actionIcon(action: ConnectorActionName): ConnectorIconName {
    return action;
  }

  private showActionToast(
    row: InstanceRow,
    action: ConnectorActionName,
    actionLabel: string,
    result: ConnectorActionResultDto
  ): void {
    const informational = result.code === 'already-started' || result.code === 'already-stopped';
    const titleKey = result.succeeded
      ? informational
        ? 'i2p.connectors.center.actions.infoTitle'
        : 'i2p.connectors.center.actions.successTitle'
      : 'i2p.connectors.center.actions.failedTitle';

    const codeKey = `i2p.connectors.center.actions.codes.${result.code}`;
    const translated = this.transloco.translate(codeKey, { name: row.instanceId });
    const summary = translated === codeKey ? '' : translated;
    const repeatedDetail = ['started', 'stopped', 'already-started', 'already-stopped'].includes(result.code);
    const detail = repeatedDetail ? '' : result.message?.trim() ?? '';
    const message = [summary, detail && detail !== summary ? detail : '']
      .filter(Boolean)
      .join(' ')
      .concat(result.state ? ` · ${this.transloco.translate('i2p.connectors.center.col.state')}: ${result.state}` : '');

    this.pushToast({
      kind: result.succeeded ? (informational ? 'info' : 'success') : 'error',
      title: this.transloco.translate(titleKey, { action: actionLabel, name: row.instanceId }),
      message,
      icon: result.succeeded && !informational ? 'check' : this.actionIcon(action),
    });
  }

  private pushToast(toast: Omit<ToastMessage, 'id'>): void {
    const id = ++this.toastSequence;
    this.toasts.update((items) => [...items.slice(-3), { ...toast, id }]);
    const duration = toast.kind === 'error' ? 9000 : 6000;
    this.toastTimers.set(
      id,
      setTimeout(() => this.dismissToast(id), duration)
    );
  }

  protected openDialog(type = ''): void {
    this.successMessage.set(null);
    this.initialType.set(type);
    this.dialogOpen.set(true);
  }

  protected onTabKeydown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      return;
    }
    event.preventDefault();
    const rtl = document.documentElement.dir === 'rtl';
    let next: PageTab;
    if (event.key === 'Home') {
      next = 'instances';
    } else if (event.key === 'End') {
      next = 'catalog';
    } else {
      const forward = event.key === 'ArrowRight' ? !rtl : rtl;
      next = forward
        ? (this.activeTab() === 'instances' ? 'catalog' : 'instances')
        : (this.activeTab() === 'catalog' ? 'instances' : 'catalog');
    }
    this.activeTab.set(next);
    document.getElementById(next === 'instances' ? 'tab-instances' : 'tab-catalog')?.focus();
  }

  protected typeIcon(type: ConnectorTypeDto): ConnectorIconName {
    return connectorTypeIcon(type.type, type.category);
  }

  protected iconFor(typeKey: string): ConnectorIconName {
    const type = this.types().find((t) => t.type === typeKey);
    return type ? connectorTypeIcon(type.type, type.category) : 'api';
  }

  private groupTypes(types: ConnectorTypeDto[]): CatalogGroup[] {
    const groups: CatalogGroup[] = [];
    const ordered = [...types].sort((a, b) => Number(b.configurable) - Number(a.configurable));
    for (const type of ordered) {
      let group = groups.find((g) => g.category === type.category);
      if (!group) {
        group = {
          category: type.category,
          icon: connectorTypeIcon('', type.category),
          types: [],
        };
        groups.push(group);
      }
      group.types.push(type);
    }
    return groups.sort(
      (a, b) =>
        Number(b.types.some((t) => t.configurable)) - Number(a.types.some((t) => t.configurable))
    );
  }

  protected onSaved(instanceId: string): void {
    this.dialogOpen.set(false);
    this.activeTab.set('instances');
    this.successMessage.set(`Connector '${instanceId}' was configured.`);
    this.load(false);
  }

  protected stateClass(state: string): string {
    switch (state) {
      case 'Active':
      case 'Connected':
      case 'Enabled':
      case 'Approved':
      case 'Configured':
      case 'Imported':
        return 'good';
      case 'Faulted':
      case 'Disabled':
        return 'bad';
      case 'Stopped':
        return 'muted';
      case 'PendingApproval':
      case 'Draft':
        return 'warn';
      default:
        return 'info';
    }
  }

  protected load(showLoading = true): void {
    if (showLoading) {
      this.pageState.set('loading');
    }

    const emptyPage = <T>(): PagedResultDto<T> => ({
      items: [],
      page: 1,
      pageSize: 0,
      totalCount: 0,
    });

    forkJoin({
      types: this.api.listConnectorTypes(),
      configured: this.api.listConfiguredConnectors(),
      catalog: this.api.listApiConnectors(1, 500).pipe(catchError(() => of(emptyPage<ApiConnectorListItemDto>()))),
      http: this.api.listHttpApiConnectors(1, 500).pipe(catchError(() => of(emptyPage<HttpApiConnectorListItemDto>()))),
    }).subscribe({
      next: ({ types, configured, catalog, http }) => {
        this.types.set(types);
        const rest = types.find((t) => t.type === 'rest');
        const restDriver = rest?.productionDriver ? 'Production' : 'Framework/Demo';

        const rows: InstanceRow[] = [
          ...configured.map((item: ConfiguredConnectorListItemDto): InstanceRow => ({
            key: `configured-${item.id}`,
            id: item.id,
            actionSource: 'configured',
            instanceId: item.instanceId,
            label: item.label,
            type: item.typeDisplayName,
            typeKey: item.type,
            state: item.state,
            driver: item.driver,
            readWrite: `${item.readSupported ? 'Yes' : 'No'}/${item.writeSupported ? 'Yes' : 'No'}`,
            createdAtUtc: item.createdAtUtc,
            link: ['/i2p/connectors/instances', item.id],
            source: 'Configuration',
          })),
          ...http.items.map((item): InstanceRow => ({
            key: `http-${item.id}`,
            id: item.id,
            actionSource: 'http-api',
            instanceId: item.name,
            label: item.name,
            type: 'REST API',
            typeKey: 'rest',
            state: item.status,
            driver: restDriver,
            readWrite: 'Yes/No',
            createdAtUtc: item.createdAtUtc,
            link: ['/i2p/connectors/http-api', item.id],
            source: 'HTTP API instance',
          })),
          ...catalog.items.map((item): InstanceRow => ({
            key: `catalog-${item.id}`,
            id: item.id,
            actionSource: 'catalog',
            instanceId: item.label,
            label: item.label,
            type: 'REST API',
            typeKey: 'rest',
            state: item.state || 'Imported',
            driver: 'OpenAPI catalog',
            readWrite: 'Yes/No',
            createdAtUtc: item.createdAtUtc,
            link: ['/i2p/connectors/api', item.id],
            source: `OpenAPI ${item.openApiVersion} · ${item.operationCount} operations`,
          })),
        ];

        rows.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
        this.rows.set(rows);
        this.pageState.set('loaded');
      },
      error: (err: unknown) => {
        if (err instanceof ApiError && (err.isUnauthorized || err.isForbidden)) {
          this.pageState.set('unauthorized');
          return;
        }
        this.errorMessage.set(
          err instanceof ApiError ? err.message : 'Connectors could not be loaded.'
        );
        this.errorCorrelationId.set(err instanceof ApiError ? err.correlationId ?? null : null);
        this.pageState.set('error');
      },
    });
  }
}
