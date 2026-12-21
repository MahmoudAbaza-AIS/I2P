import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnInit,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoModule } from '@jsverse/transloco';
import { ApiError } from '../../../../core/http/api-error';
import { IntegrationApiService } from '../../data/integration-api.service';
import { ConnectorTypeDto } from '../../data/integration.models';
import { ConnectorIconComponent, connectorTypeIcon, ConnectorIconName } from './connector-icon.component';

const MAX_UPLOAD_BYTES = 1_048_576;

interface TypeGroup {
  category: string;
  types: ConnectorTypeDto[];
}

@Component({
  selector: 'app-configure-connector-dialog',
  standalone: true,
  imports: [FormsModule, TranslocoModule, ConnectorIconComponent],
  template: `
    <div class="backdrop" (click)="onBackdrop($event)">
      <div
        class="modal"
        [class.modal--expanded]="!!selectedType()"
        role="dialog"
        aria-modal="true"
        aria-labelledby="configure-connector-title"
        aria-describedby="configure-connector-desc"
      >
        <header class="modal-header">
          <div>
            <h2 id="configure-connector-title">
              <app-connector-icon name="plug" />
              {{ 'i2p.connectors.center.dialog.title' | transloco }}
            </h2>
            <p id="configure-connector-desc" class="modal-subtitle">
              {{ 'i2p.connectors.center.dialog.subtitle' | transloco }}
            </p>
          </div>
          <button
            type="button"
            class="icon-button"
            (click)="close()"
            [disabled]="saving()"
            [attr.aria-label]="'i2p.connectors.center.dialog.close' | transloco"
          >
            <app-connector-icon name="close" />
          </button>
        </header>

        <div class="modal-body">
          <div class="form-group">
            <label class="form-label" for="connector-type">
              {{ 'i2p.connectors.center.dialog.type' | transloco }}
            </label>
            <select
              #typeSelect
              id="connector-type"
              class="form-input"
              [ngModel]="selectedType()"
              (ngModelChange)="onTypeChange($event)"
              [disabled]="saving()"
            >
              <option value="" disabled>
                {{ 'i2p.connectors.center.dialog.chooseType' | transloco }}
              </option>
              @for (group of groups(); track group.category) {
                <optgroup [label]="group.category">
                  @for (type of group.types; track type.type) {
                    <option
                      [value]="type.type"
                      [disabled]="!type.configurable"
                      [class.option-disabled]="!type.configurable"
                    >
                      {{ type.displayName }}@if (!type.configurable) {
                        {{ ' ' + ('i2p.connectors.center.dialog.unavailable' | transloco) }}
                      }
                    </option>
                  }
                </optgroup>
              }
            </select>
            <p class="hint">{{ 'i2p.connectors.center.dialog.typeHint' | transloco }}</p>
          </div>

          @if (selectedType(); as type) {
            <section class="expanded" aria-labelledby="type-options-heading">
              <div class="expanded-heading">
                <h3 id="type-options-heading">
                  <span class="type-icon"><app-connector-icon [name]="selectedTypeIcon()" /></span>
                  {{ selectedTypeName() }}
                  {{ 'i2p.connectors.center.dialog.configuration' | transloco }}
                </h3>
                <span class="type-chip">{{ type.toUpperCase() }}</span>
              </div>

              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label" for="connector-label">
                    {{ 'i2p.connectors.center.dialog.label' | transloco }}
                    <span class="required" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="connector-label"
                    class="form-input"
                    type="text"
                    maxlength="200"
                    autocomplete="off"
                    [(ngModel)]="label"
                    [disabled]="saving()"
                    [placeholder]="'i2p.connectors.center.dialog.labelPlaceholder' | transloco"
                  />
                </div>
                <div class="form-group">
                  <label class="form-label" for="connector-instance">
                    {{ 'i2p.connectors.center.dialog.instanceId' | transloco }}
                    <span class="required" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="connector-instance"
                    class="form-input"
                    type="text"
                    maxlength="100"
                    autocomplete="off"
                    spellcheck="false"
                    [(ngModel)]="instanceId"
                    [disabled]="saving()"
                  />
                  <p class="hint">{{ 'i2p.connectors.center.dialog.instanceHint' | transloco }}</p>
                </div>
              </div>

              <div class="form-group">
                <div class="parameters-header">
                  <label class="form-label" for="connector-parameters">
                    {{ 'i2p.connectors.center.dialog.parameters' | transloco }}
                    <span class="required" aria-hidden="true">*</span>
                  </label>
                  <div class="parameters-tools">
                    @if (parametersFormat === 'json' && type !== 'soap') {
                      <button
                        type="button"
                        class="btn-link"
                        (click)="formatJson()"
                        [disabled]="saving() || !parameters.trim()"
                      >
                        <app-connector-icon name="format" />
                        {{ 'i2p.connectors.center.dialog.formatJson' | transloco }}
                      </button>
                    }
                    <label class="upload-button" [class.disabled]="saving()">
                      <input
                        type="file"
                        class="visually-hidden"
                        [accept]="acceptTypes()"
                        (change)="onFileSelected($event)"
                        [disabled]="saving()"
                      />
                      <app-connector-icon name="upload" />
                      {{ 'i2p.connectors.center.dialog.upload' | transloco }}
                    </label>
                  </div>
                </div>

                <div
                  class="drop-zone"
                  [class.drop-zone--active]="dragActive()"
                  (dragover)="onDragOver($event)"
                  (dragleave)="dragActive.set(false)"
                  (drop)="onDrop($event)"
                >
                  <textarea
                    id="connector-parameters"
                    class="form-input parameters"
                    rows="14"
                    spellcheck="false"
                    [(ngModel)]="parameters"
                    (ngModelChange)="onParametersEdited()"
                    [disabled]="saving()"
                    [placeholder]="parametersPlaceholder()"
                    [attr.aria-describedby]="'parameters-help'"
                  ></textarea>
                </div>
                <p id="parameters-help" class="hint">
                  @if (uploadedFileName()) {
                    <app-connector-icon name="file" />
                    {{ 'i2p.connectors.center.dialog.loadedFile' | transloco: { name: uploadedFileName() } }}
                  } @else if (type === 'soap') {
                    {{ 'i2p.connectors.center.dialog.soapHelp' | transloco }}
                  } @else {
                    {{ 'i2p.connectors.center.dialog.restHelp' | transloco }}
                  }
                </p>
              </div>
            </section>
          }

          @if (formError()) {
            <p class="form-error" role="alert">{{ formError() }}</p>
          }
        </div>

        <footer class="modal-footer">
          <button type="button" class="btn-secondary" (click)="close()" [disabled]="saving()">
            {{ 'i2p.connectors.center.dialog.cancel' | transloco }}
          </button>
          <button
            type="button"
            class="btn-primary"
            (click)="submit()"
            [disabled]="saving() || !selectedType()"
          >
            {{ saving()
              ? ('i2p.connectors.center.dialog.submitting' | transloco)
              : ('i2p.connectors.center.dialog.submit' | transloco) }}
            @if (!saving()) {
              <app-connector-icon name="check" />
            }
          </button>
        </footer>
      </div>
    </div>
  `,
  styles: [`
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      background: rgba(15, 23, 42, 0.55);
    }
    .modal {
      width: min(32rem, 100%);
      max-height: calc(100dvh - 2rem);
      display: flex;
      flex-direction: column;
      background: var(--surface-card);
      color: var(--text-color);
      border: 1px solid var(--surface-border);
      border-radius: 12px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.28);
      transition: width 0.22s ease;
    }
    .modal--expanded {
      width: min(52rem, 100%);
    }
    .modal-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      padding: 1.25rem 1.5rem 1rem;
      border-bottom: 1px solid var(--surface-border);
    }
    .modal-header h2 {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0;
      font-size: 1.25rem;
    }
    .modal-header h2 app-connector-icon { color: var(--primary-color); }
    .modal-subtitle {
      margin: 0.3rem 0 0;
      color: var(--text-color-secondary);
      font-size: 0.875rem;
    }
    .icon-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 0;
      background: transparent;
      color: var(--text-color-secondary);
      font-size: 1.25rem;
      line-height: 1;
      cursor: pointer;
      padding: 0.1rem 0.45rem;
      border-radius: 6px;
    }
    .icon-button:hover { background: var(--surface-hover); color: var(--text-color); }
    .modal-body {
      padding: 1.25rem 1.5rem;
      overflow-y: auto;
    }
    .modal-footer {
      display: flex;
      justify-content: flex-end;
      gap: 0.75rem;
      padding: 1rem 1.5rem;
      border-top: 1px solid var(--surface-border);
    }
    .form-group {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      margin-bottom: 1rem;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0 1rem;
    }
    .form-label {
      font-size: 0.875rem;
      font-weight: 600;
    }
    .required { color: var(--color-danger); }
    .form-input {
      width: 100%;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--surface-border);
      border-radius: 8px;
      background: var(--surface-ground);
      color: var(--text-color);
      font: inherit;
    }
    .form-input:focus {
      outline: 2px solid var(--primary-color);
      outline-offset: 1px;
      border-color: var(--primary-color);
    }
    select option:disabled,
    select option.option-disabled {
      color: var(--text-muted);
    }
    .hint {
      display: flex;
      align-items: flex-start;
      gap: 0.35rem;
      margin: 0;
      font-size: 0.8125rem;
      color: var(--text-color-secondary);
    }
    .expanded {
      margin-top: 0.25rem;
      padding-top: 1rem;
      border-top: 1px dashed var(--surface-border);
      animation: reveal 0.22s ease;
    }
    @keyframes reveal {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: none; }
    }
    .expanded-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .expanded-heading h3 {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0;
      font-size: 1rem;
    }
    .type-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2rem;
      height: 2rem;
      border-radius: 8px;
      background: color-mix(in srgb, var(--primary-color) 12%, transparent);
      color: var(--primary-color);
    }
    .type-chip {
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      background: color-mix(in srgb, var(--primary-color) 14%, transparent);
      color: var(--primary-color);
    }
    .parameters-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .parameters-tools {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .btn-link {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      border: 0;
      background: transparent;
      color: var(--primary-color);
      font: inherit;
      font-size: 0.875rem;
      cursor: pointer;
      padding: 0.25rem;
    }
    .btn-link:disabled { opacity: 0.5; cursor: not-allowed; }
    .upload-button {
      display: inline-flex;
      align-items: center;
      padding: 0.35rem 0.8rem;
      border: 1px solid var(--surface-border);
      border-radius: 8px;
      background: var(--surface-section);
      font-size: 0.875rem;
      cursor: pointer;
      gap: 0.35rem;
    }
    .upload-button:hover { background: var(--surface-hover); }
    .upload-button.disabled { opacity: 0.6; cursor: not-allowed; }
    .upload-button:focus-within {
      outline: 2px solid var(--focus-ring-color);
      outline-offset: 2px;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .drop-zone {
      border-radius: 8px;
    }
    .drop-zone--active .parameters {
      border-color: var(--primary-color);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary-color) 20%, transparent);
    }
    .parameters {
      min-height: 16rem;
      resize: vertical;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.8125rem;
      line-height: 1.5;
      tab-size: 2;
    }
    .form-error {
      margin: 0;
      padding: 0.65rem 0.8rem;
      border-radius: 8px;
      border-inline-start: 3px solid var(--color-danger);
      background: color-mix(in srgb, var(--color-danger) 10%, transparent);
      color: var(--color-danger);
      font-size: 0.875rem;
    }
    .btn-primary, .btn-secondary {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      border: 1px solid transparent;
      border-radius: 8px;
      padding: 0.55rem 1rem;
      font: inherit;
      cursor: pointer;
    }
    .btn-primary {
      background: var(--primary-color);
      color: var(--primary-color-text, #fff);
    }
    .btn-secondary {
      background: transparent;
      border-color: var(--surface-border);
      color: var(--text-color);
    }
    .btn-primary:disabled, .btn-secondary:disabled, .icon-button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    @media (max-width: 640px) {
      .form-grid { grid-template-columns: 1fr; }
      .modal-header, .modal-body, .modal-footer { padding-inline: 1rem; }
      .backdrop { padding: 0.5rem; }
      .modal { max-height: calc(100dvh - 1rem); }
      .modal-footer { flex-wrap: wrap; }
      .modal-footer .btn-primary,
      .modal-footer .btn-secondary { flex: 1 1 auto; justify-content: center; }
      .parameters { min-height: 12rem; }
    }
    @media (prefers-reduced-motion: reduce) {
      .modal, .expanded { transition: none; animation: none; }
    }
  `],
})
export class ConfigureConnectorDialogComponent implements OnInit {
  private readonly api = inject(IntegrationApiService);
  private readonly host = inject(ElementRef<HTMLElement>);

  @Input() types: ConnectorTypeDto[] = [];
  @Input() existingInstanceIds: string[] = [];
  @Input() initialType = '';
  @Output() closed = new EventEmitter<void>();
  @Output() saved = new EventEmitter<string>();

  @ViewChild('typeSelect') private typeSelect?: ElementRef<HTMLSelectElement>;

  protected readonly groups = signal<TypeGroup[]>([]);
  protected readonly selectedType = signal('');
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly uploadedFileName = signal<string | null>(null);
  protected readonly dragActive = signal(false);

  protected label = '';
  protected instanceId = '';
  protected parameters = '';
  protected parametersFormat = 'json';

  private previouslyFocused: HTMLElement | null = null;
  private autoInstanceId = '';

  ngOnInit(): void {
    this.previouslyFocused = document.activeElement as HTMLElement | null;
    const order: string[] = [];
    const byCategory = new Map<string, ConnectorTypeDto[]>();
    for (const type of this.types) {
      if (!byCategory.has(type.category)) {
        byCategory.set(type.category, []);
        order.push(type.category);
      }
      byCategory.get(type.category)!.push(type);
    }
    this.groups.set(order.map((category) => ({ category, types: byCategory.get(category)! })));
    if (this.initialType) {
      this.onTypeChange(this.initialType);
    }
    setTimeout(() => {
      if (this.selectedType()) {
        (this.host.nativeElement.querySelector('#connector-label') as HTMLElement | null)?.focus();
      } else {
        this.typeSelect?.nativeElement.focus();
      }
    });
  }

  protected selectedTypeName(): string {
    return this.types.find((t) => t.type === this.selectedType())?.displayName ?? '';
  }

  protected selectedTypeIcon(): ConnectorIconName {
    const type = this.types.find((t) => t.type === this.selectedType());
    return connectorTypeIcon(this.selectedType(), type?.category ?? '');
  }

  protected acceptTypes(): string {
    return this.selectedType() === 'soap'
      ? '.xml,.wsdl,text/xml,application/xml'
      : '.json,.yaml,.yml,application/json,text/yaml,application/x-yaml';
  }

  protected parametersPlaceholder(): string {
    if (this.selectedType() === 'soap') {
      return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Body>\n    <endpoint>https://example.com/service</endpoint>\n  </soap:Body>\n</soap:Envelope>';
    }
    return '{\n  "baseUrl": "https://api.example.com",\n  "healthPath": "/health"\n}';
  }

  protected onTypeChange(value: string): void {
    const type = this.types.find((t) => t.type === value);
    if (!type?.configurable) {
      return;
    }

    const previous = this.selectedType();
    this.selectedType.set(type.type);
    this.formError.set(null);

    if (!this.instanceId.trim() || this.instanceId === this.autoInstanceId) {
      this.autoInstanceId = this.nextInstanceId(type.type);
      this.instanceId = this.autoInstanceId;
    }

    if (previous && previous !== type.type) {
      this.uploadedFileName.set(null);
    }
  }

  protected onParametersEdited(): void {
    this.parametersFormat = this.detectFormat(this.parameters);
  }

  protected formatJson(): void {
    try {
      this.parameters = JSON.stringify(JSON.parse(this.parameters), null, 2);
      this.parametersFormat = 'json';
      this.formError.set(null);
    } catch {
      this.formError.set('Parameters must be valid JSON before they can be formatted.');
    }
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      void this.loadFile(file);
    }
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(true);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file && !this.saving()) {
      void this.loadFile(file);
    }
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close();
    }
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }

    if (event.key === 'Tab') {
      this.trapFocus(event);
    }
  }

  protected close(): void {
    if (this.saving()) {
      return;
    }
    this.previouslyFocused?.focus?.();
    this.closed.emit();
  }

  protected submit(): void {
    this.formError.set(null);
    const type = this.selectedType();
    if (!type) {
      this.formError.set('Choose a connector type.');
      return;
    }
    if (!this.label.trim()) {
      this.formError.set('Label is required.');
      return;
    }
    const instanceId = this.instanceId.trim();
    if (!instanceId) {
      this.formError.set('Instance ID is required.');
      return;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(instanceId)) {
      this.formError.set(
        'Instance ID may contain letters, digits, dots, underscores, and hyphens, and must start with a letter or digit.'
      );
      return;
    }
    if (
      this.existingInstanceIds.some(
        (id) => id.toLowerCase() === instanceId.toLowerCase()
      )
    ) {
      this.formError.set(`Connector instance '${instanceId}' already exists.`);
      return;
    }
    if (!this.parameters.trim()) {
      this.formError.set(
        type === 'soap'
          ? 'Parameters are required. Enter XML or upload a file.'
          : 'Parameters are required. Enter JSON or upload a file.'
      );
      return;
    }

    const format = this.detectFormat(this.parameters);
    const validationError = this.validateParameters(type, this.parameters, format);
    if (validationError) {
      this.formError.set(validationError);
      return;
    }

    let content = this.parameters;
    if (format === 'json' && type !== 'soap') {
      content = JSON.stringify(JSON.parse(this.parameters), null, 2);
    }

    this.saving.set(true);
    this.api
      .createConfiguredConnector({
        instanceId,
        label: this.label.trim(),
        type,
        parameters: content,
        parametersFormat: type === 'soap' ? 'xml' : format,
      })
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.previouslyFocused?.focus?.();
          this.saved.emit(result.instanceId);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          if (err instanceof ApiError) {
            const details = this.validationDetails(err);
            if (err.isForbidden || err.isUnauthorized) {
              this.formError.set('You do not have permission to configure connectors.');
            } else {
              this.formError.set(details || err.message);
            }
          } else {
            this.formError.set('The connector could not be saved. Try again.');
          }
        },
      });
  }

  private validationDetails(err: ApiError): string {
    const body = err.body as { errors?: { errorMessage?: string }[] } | null;
    const messages = body?.errors
      ?.map((e) => e.errorMessage)
      .filter((m): m is string => !!m);
    if (messages?.length) {
      return [...new Set(messages)].join(' ');
    }
    return err.validationErrors.map((e) => e.errorMessage).join(' ');
  }

  private async loadFile(file: File): Promise<void> {
    this.formError.set(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      this.formError.set('The uploaded file must be 1 MiB or smaller.');
      return;
    }

    const name = file.name.toLowerCase();
    const allowed =
      this.selectedType() === 'soap'
        ? ['.xml', '.wsdl']
        : ['.json', '.yaml', '.yml'];
    if (!allowed.some((ext) => name.endsWith(ext))) {
      this.formError.set(`Unsupported file type. Choose one of: ${allowed.join(', ')}.`);
      return;
    }

    let text: string;
    try {
      text = await file.text();
    } catch {
      this.formError.set('The uploaded file could not be read.');
      return;
    }

    if (!text.trim()) {
      this.formError.set('The uploaded file is empty.');
      return;
    }

    const format = name.endsWith('.xml') || name.endsWith('.wsdl')
      ? 'xml'
      : name.endsWith('.yaml') || name.endsWith('.yml')
        ? 'yaml'
        : 'json';

    if (format === 'json') {
      try {
        text = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        this.parameters = text;
        this.parametersFormat = format;
        this.uploadedFileName.set(file.name);
        this.formError.set('The uploaded file is not valid JSON. Its contents are shown so you can correct them.');
        return;
      }
    }

    this.parameters = text;
    this.parametersFormat = format;
    this.uploadedFileName.set(file.name);
  }

  private detectFormat(content: string): string {
    const trimmed = content.trimStart();
    if (trimmed.startsWith('<')) {
      return 'xml';
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return 'json';
    }
    if (this.parametersFormat === 'yaml') {
      return 'yaml';
    }
    return this.selectedType() === 'rest' && /openapi|swagger/i.test(content) ? 'yaml' : 'json';
  }

  private validateParameters(type: string, content: string, format: string): string | null {
    if (type === 'soap') {
      if (!content.trimStart().startsWith('<')) {
        return 'SOAP parameters must be valid XML.';
      }
      const doc = new DOMParser().parseFromString(content, 'application/xml');
      return doc.querySelector('parsererror') ? 'SOAP parameters must be valid XML.' : null;
    }
    if (format === 'json') {
      try {
        const parsed = JSON.parse(content);
        if (parsed === null || typeof parsed !== 'object') {
          return 'Parameters JSON must be an object or an array.';
        }
        return null;
      } catch {
        return 'Parameters must be valid JSON.';
      }
    }
    if (format === 'xml') {
      if (type !== 'soap') {
        return 'REST API parameters must be JSON or YAML.';
      }
      const doc = new DOMParser().parseFromString(content, 'application/xml');
      return doc.querySelector('parsererror') ? 'SOAP parameters must be valid XML.' : null;
    }
    if (format === 'yaml' && type === 'rest') {
      return /openapi|swagger/i.test(content) ? null : 'YAML parameters must contain an OpenAPI definition.';
    }
    return 'Parameters format is not supported for this connector type.';
  }

  private nextInstanceId(type: string): string {
    const used = new Set(this.existingInstanceIds.map((id) => id.toLowerCase()));
    for (let n = 1; n < 1000; n++) {
      const candidate = `${type}-${String(n).padStart(2, '0')}`;
      if (!used.has(candidate)) {
        return candidate;
      }
    }
    return `${type}-${Date.now()}`;
  }

  private trapFocus(event: KeyboardEvent): void {
    const root = this.host.nativeElement.querySelector('.modal') as HTMLElement | null;
    if (!root) {
      return;
    }
    const focusable = Array.from(
      root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => !el.hasAttribute('disabled'));
    if (focusable.length === 0) {
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
