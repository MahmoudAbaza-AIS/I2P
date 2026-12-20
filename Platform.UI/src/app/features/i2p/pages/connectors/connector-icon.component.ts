import { Component, Input } from '@angular/core';

export type ConnectorIconName =
  | 'plug'
  | 'catalog'
  | 'plus'
  | 'upload'
  | 'eye'
  | 'check'
  | 'lock'
  | 'chip'
  | 'message'
  | 'database'
  | 'api'
  | 'soap'
  | 'file'
  | 'enterprise'
  | 'code'
  | 'close'
  | 'back'
  | 'format'
  | 'test'
  | 'start'
  | 'stop';

const PATHS: Record<ConnectorIconName, string> = {
  plug: 'M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v5',
  catalog: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  plus: 'M12 5v14M5 12h14',
  upload: 'M12 16V4M7 9l5-5 5 5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
  chip: 'M7 7h10v10H7zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3',
  message: 'M4 5h16v11H9l-5 4V5ZM8 9h8M8 12h5',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3ZM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  api: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z',
  soap: 'M4 4h16v16H4zM8 9h8M8 12h8M8 15h5',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  enterprise: 'M4 21V5l8-3v19M12 9h8v12M2 21h20M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  format: 'M4 6h16M4 12h10M4 18h13',
  test: 'M9 3h6M10 3v5l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 14h9',
  start: 'M8 5v14l11-7z',
  stop: 'M6 6h12v12H6z',
};

export function connectorTypeIcon(type: string, category: string): ConnectorIconName {
  if (type === 'rest') return 'api';
  if (type === 'soap') return 'soap';
  if (type === 'grpc' || type === 'xml-webservice') return 'code';
  switch (category) {
    case 'Industrial Protocol':
      return 'chip';
    case 'Messaging':
      return 'message';
    case 'Database':
      return 'database';
    case 'API / File':
      return 'file';
    case 'Enterprise Integration':
      return 'enterprise';
    default:
      return 'api';
  }
}

@Component({
  selector: 'app-connector-icon',
  standalone: true,
  template: `
    <svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path [attr.d]="path()" />
    </svg>
  `,
  styles: [`
    :host { display: inline-flex; align-items: center; justify-content: center; line-height: 0; }
    .icon { width: 1em; height: 1em; }
  `],
})
export class ConnectorIconComponent {
  @Input() name: ConnectorIconName = 'plug';

  protected path(): string {
    return PATHS[this.name] ?? PATHS.plug;
  }
}
