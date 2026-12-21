import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoModule } from '@jsverse/transloco';
import { ConnectorActionName, ConnectorActionSource } from '../../data/integration.models';
import { ConnectorIconComponent, ConnectorIconName, connectorTypeIcon } from './connector-icon.component';

export interface ConnectorTreeRow {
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

interface StateGroup {
  key: string;
  label: string;
  labelKey: string | null;
  rows: ConnectorTreeRow[];
}

interface TypeGroup {
  key: string;
  typeKey: string;
  label: string;
  icon: ConnectorIconName;
  count: number;
  states: StateGroup[];
}

const PRIMARY_STATES = ['Started', 'Stopped', 'Faulted'] as const;

@Component({
  selector: 'app-connector-tree-view',
  standalone: true,
  imports: [RouterLink, TranslocoModule, ConnectorIconComponent],
  template: `
    <div class="tree-toolbar">
      <button type="button" class="btn-link" (click)="expandAll()">
        {{ 'i2p.connectors.center.tree.expandAll' | transloco }}
      </button>
      <button type="button" class="btn-link" (click)="collapseAll()">
        {{ 'i2p.connectors.center.tree.collapseAll' | transloco }}
      </button>
    </div>

    <ul class="tree" role="tree" [attr.aria-label]="'i2p.connectors.center.tree.label' | transloco">
      @for (type of groups(); track type.key; let typeIndex = $index) {
        <li
          role="treeitem"
          [attr.aria-level]="1"
          [attr.aria-expanded]="isExpanded(type.key)"
          [attr.aria-posinset]="typeIndex + 1"
          [attr.aria-setsize]="groups().length"
        >
          <div class="node node--type">
            <button
              type="button"
              class="toggle"
              [class.toggle--open]="isExpanded(type.key)"
              (click)="toggle(type.key)"
              [attr.aria-label]="toggleLabel(type.key) | transloco: { name: type.label }"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
            <span class="type-icon"><app-connector-icon [name]="type.icon" /></span>
            <span class="node-label">{{ type.label }}</span>
            <span class="count">{{ type.count }}</span>
          </div>

          @if (isExpanded(type.key)) {
            <ul role="group" class="branch">
              @for (state of type.states; track state.key; let stateIndex = $index) {
                <li
                  role="treeitem"
                  [attr.aria-level]="2"
                  [attr.aria-expanded]="isExpanded(state.key)"
                  [attr.aria-posinset]="stateIndex + 1"
                  [attr.aria-setsize]="type.states.length"
                >
                  <div class="node node--state">
                    <button
                      type="button"
                      class="toggle"
                      [class.toggle--open]="isExpanded(state.key)"
                      (click)="toggle(state.key)"
                      [attr.aria-label]="toggleLabel(state.key) | transloco: { name: state.labelKey ? (state.labelKey | transloco) : state.label }"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                    </button>
                    <span class="status" [class]="stateClass(stateColorState(state.label))">
                      {{ state.labelKey ? (state.labelKey | transloco) : state.label }}
                    </span>
                    <span class="count">{{ state.rows.length }}</span>
                  </div>

                  @if (isExpanded(state.key)) {
                    <ul role="group" class="branch">
                      @for (row of state.rows; track row.key; let rowIndex = $index) {
                        <li
                          role="treeitem"
                          [attr.aria-level]="3"
                          [attr.aria-posinset]="rowIndex + 1"
                          [attr.aria-setsize]="state.rows.length"
                        >
                          <div class="node node--leaf">
                            <span class="leaf-spacer" aria-hidden="true"></span>
                            <div class="leaf-main">
                              <a
                                class="instance-link"
                                [routerLink]="row.link"
                                [attr.aria-label]="'i2p.connectors.center.actions.viewTooltip' | transloco: { name: row.instanceId }"
                              >{{ row.instanceId }}</a>
                              @if (row.label && row.label !== row.instanceId) {
                                <span class="leaf-label">{{ row.label }}</span>
                              }
                              <span class="leaf-source">{{ row.source }}</span>
                            </div>
                            <span class="status" [class]="stateClass(row.state)">{{ row.state }}</span>
                            <div class="row-actions">
                              @if (canTest) {
                                <button
                                  type="button"
                                  class="btn-primary btn-small icon-action"
                                  [disabled]="busyKeys.has(row.key)"
                                  [attr.aria-label]="('i2p.connectors.center.actions.test' | transloco) + ' ' + row.instanceId"
                                  [attr.title]="'i2p.connectors.center.actions.testTooltip' | transloco: { name: row.instanceId }"
                                  (click)="action.emit({ row, action: 'test' })"
                                >
                                  <app-connector-icon name="test" />
                                </button>
                              }
                              @if (canManage) {
                                <button
                                  type="button"
                                  class="btn-secondary btn-small icon-action"
                                  [disabled]="busyKeys.has(row.key)"
                                  [attr.aria-label]="('i2p.connectors.center.actions.start' | transloco) + ' ' + row.instanceId"
                                  [attr.title]="'i2p.connectors.center.actions.startTooltip' | transloco: { name: row.instanceId }"
                                  (click)="action.emit({ row, action: 'start' })"
                                >
                                  <app-connector-icon name="start" />
                                </button>
                                <button
                                  type="button"
                                  class="btn-danger btn-small icon-action"
                                  [disabled]="busyKeys.has(row.key)"
                                  [attr.aria-label]="('i2p.connectors.center.actions.stop' | transloco) + ' ' + row.instanceId"
                                  [attr.title]="'i2p.connectors.center.actions.stopTooltip' | transloco: { name: row.instanceId }"
                                  (click)="action.emit({ row, action: 'stop' })"
                                >
                                  <app-connector-icon name="stop" />
                                </button>
                              }
                            </div>
                          </div>
                        </li>
                      }
                    </ul>
                  }
                </li>
              }
            </ul>
          }
        </li>
      }
    </ul>
  `,
  styles: [`
    :host { display: block; padding-bottom: 0.75rem; }
    .tree-toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 0.75rem;
      margin-bottom: 0.35rem;
    }
    .btn-link {
      border: 0;
      background: transparent;
      color: var(--primary-color);
      font: inherit;
      font-size: 0.8125rem;
      cursor: pointer;
      padding: 0.2rem;
    }
    .btn-link:hover { text-decoration: underline; }
    .tree, .branch {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .branch {
      margin-inline-start: 1.15rem;
      padding-inline-start: 0.75rem;
      border-inline-start: 1px solid var(--surface-border);
    }
    .node {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      min-height: 2.5rem;
      padding: 0.35rem 0.5rem;
      border-radius: 8px;
    }
    .node:hover { background: var(--surface-hover); }
    .node--type { font-weight: 650; }
    .node--state {
      color: var(--text-color-secondary);
      font-size: 0.875rem;
      font-weight: 600;
    }
    .node--leaf { gap: 0.75rem; }
    .node-label { min-width: 0; overflow-wrap: anywhere; }
    .toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.5rem;
      height: 1.5rem;
      padding: 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text-color-secondary);
      cursor: pointer;
      flex-shrink: 0;
    }
    .toggle:hover { background: var(--surface-hover); color: var(--text-color); }
    .toggle svg {
      width: 1rem;
      height: 1rem;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
      transition: transform 0.15s ease;
    }
    .toggle--open svg { transform: rotate(90deg); }
    :host-context([dir='rtl']) .toggle svg { transform: rotate(180deg); }
    :host-context([dir='rtl']) .toggle--open svg { transform: rotate(90deg); }
    .toggle:focus-visible,
    .btn-link:focus-visible,
    .instance-link:focus-visible,
    .icon-action:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .type-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.75rem;
      height: 1.75rem;
      border-radius: 8px;
      background: color-mix(in srgb, var(--primary-color) 12%, transparent);
      color: var(--primary-color);
      flex-shrink: 0;
    }
    .count {
      min-width: 1.75rem;
      padding: 0.1rem 0.5rem;
      border-radius: 999px;
      text-align: center;
      background: var(--surface-hover);
      color: var(--text-color-secondary);
      font-size: 0.8125rem;
      font-weight: 500;
    }
    .leaf-spacer { width: 1.5rem; flex-shrink: 0; }
    .leaf-main {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .instance-link {
      font-weight: 600;
      color: var(--primary-color);
      text-decoration: none;
      overflow-wrap: anywhere;
    }
    .instance-link:hover { text-decoration: underline; }
    .leaf-label, .leaf-source {
      font-size: 0.75rem;
      color: var(--text-color-secondary);
      overflow-wrap: anywhere;
    }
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
    .row-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      flex-shrink: 0;
    }
    .btn-primary, .btn-secondary, .btn-danger {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      border-radius: 8px;
      font: inherit;
      cursor: pointer;
    }
    .btn-primary { background: var(--primary-color); color: var(--primary-color-text, #fff); }
    .btn-secondary {
      background: transparent;
      border-color: var(--surface-border);
      color: var(--text-color);
    }
    .btn-danger {
      background: color-mix(in srgb, var(--color-danger) 12%, transparent);
      color: var(--color-danger);
    }
    .btn-small { padding: 0.3rem 0.55rem; font-size: 0.8125rem; }
    .icon-action { min-width: 2rem; }
    .icon-action:disabled { opacity: 0.55; cursor: not-allowed; }
    @media (max-width: 640px) {
      .node--leaf { flex-wrap: wrap; }
      .leaf-main { flex-basis: calc(100% - 2.5rem); }
      .node--leaf .status, .node--leaf .row-actions { margin-inline-start: 2.05rem; }
      .branch { margin-inline-start: 0.65rem; padding-inline-start: 0.45rem; }
    }
    @media (prefers-reduced-motion: reduce) {
      .toggle svg { transition: none; }
    }
  `],
})
export class ConnectorTreeViewComponent {
  private readonly collapsed = signal<ReadonlySet<string>>(new Set());
  private currentRows: ConnectorTreeRow[] = [];
  private currentGroups: TypeGroup[] = [];

  @Input()
  set rows(value: ConnectorTreeRow[]) {
    this.currentRows = value ?? [];
    this.currentGroups = this.buildGroups(this.currentRows);
  }

  @Input() canTest = false;
  @Input() canManage = false;
  @Input() busyKeys: ReadonlySet<string> = new Set();

  @Output() action = new EventEmitter<{ row: ConnectorTreeRow; action: ConnectorActionName }>();

  protected groups(): TypeGroup[] {
    return this.currentGroups;
  }

  protected isExpanded(key: string): boolean {
    return !this.collapsed().has(key);
  }

  protected toggle(key: string): void {
    this.collapsed.update((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  protected expandAll(): void {
    this.collapsed.set(new Set());
  }

  protected collapseAll(): void {
    const keys = new Set<string>();
    for (const type of this.currentGroups) {
      keys.add(type.key);
      for (const state of type.states) {
        keys.add(state.key);
      }
    }
    this.collapsed.set(keys);
  }

  protected toggleLabel(key: string): string {
    return this.isExpanded(key)
      ? 'i2p.connectors.center.tree.collapse'
      : 'i2p.connectors.center.tree.expand';
  }

  /** Maps a state group name to a state that uses the same badge color in the table. */
  protected stateColorState(group: string): string {
    return group === 'Started' ? 'Connected' : group;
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

  private stateGroupName(state: string): string {
    switch (state) {
      case 'Connected':
      case 'Active':
      case 'Enabled':
      case 'Started':
        return 'Started';
      case 'Faulted':
        return 'Faulted';
      case 'Stopped':
      case 'Disabled':
      default:
        // Connectors that have not been started, including Configured, Imported, and Draft,
        // belong with the stopped connectors.
        return 'Stopped';
    }
  }

  private stateLabelKey(group: string): string | null {
    switch (group) {
      case 'Started':
        return 'i2p.connectors.center.tree.started';
      case 'Stopped':
        return 'i2p.connectors.center.tree.stopped';
      case 'Faulted':
        return 'i2p.connectors.center.tree.faulted';
      default:
        return null;
    }
  }

  private buildGroups(rows: ConnectorTreeRow[]): TypeGroup[] {
    const types = new Map<string, TypeGroup>();
    for (const row of rows) {
      let type = types.get(row.typeKey);
      if (!type) {
        type = {
          key: `type:${row.typeKey}`,
          typeKey: row.typeKey,
          label: row.type,
          icon: connectorTypeIcon(row.typeKey, ''),
          count: 0,
          states: PRIMARY_STATES.map((name) => ({
            key: `type:${row.typeKey}:state:${name}`,
            label: name,
            labelKey: this.stateLabelKey(name),
            rows: [],
          })),
        };
        types.set(row.typeKey, type);
      }
      type.count++;

      const groupName = this.stateGroupName(row.state);
      const state = type.states.find((item) => item.label === groupName);
      state?.rows.push(row);
    }

    return [...types.values()].sort((a, b) => a.label.localeCompare(b.label));
  }
}
