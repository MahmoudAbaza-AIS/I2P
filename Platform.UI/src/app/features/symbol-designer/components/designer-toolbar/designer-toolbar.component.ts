import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  ViewEncapsulation,
  computed,
  inject,
} from '@angular/core';
import { TranslocoModule } from '@jsverse/transloco';
import { TEXT_PLACEHOLDER_ROLES } from '../../models/symbol-part.model';
import { Backdrop, SymbolDesignerStore } from '../../state/symbol-designer.store';
import { DesignerIconComponent } from '../designer-icon/designer-icon.component';

@Component({
  selector: 'app-designer-toolbar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './designer-toolbar.component.css',
  imports: [TranslocoModule, DesignerIconComponent],
  template: `
    <div
      #toolbar
      class="sd-toolbar"
      role="toolbar"
      [attr.aria-label]="'symbolDesigner.toolbar.label' | transloco"
    >
      <div #line class="sd-toolbar__line">
      <div
        class="sd-toolbar__group sd-toolbar__group--file"
        role="group"
        [attr.aria-label]="'symbolDesigner.toolbar.file' | transloco"
      >
        <label class="sd-btn sd-btn--primary" [title]="'symbolDesigner.toolbar.import' | transloco">
          <app-designer-icon name="import" />
          <span>{{ 'symbolDesigner.toolbar.import' | transloco }}</span>
          <input
            class="sd-visually-hidden"
            type="file"
            accept=".svg,image/svg+xml"
            (change)="onFile($event)"
          />
        </label>
        <button
          type="button"
          class="sd-btn"
          [disabled]="!store.hasDocument() || store.exporting()"
          [title]="'symbolDesigner.toolbar.exportHint' | transloco"
          (click)="store.exportFile()"
        >
          <app-designer-icon name="export" />
          <span>{{ 'symbolDesigner.toolbar.export' | transloco }}</span>
        </button>
      </div>

      <div
        class="sd-toolbar__group"
        role="group"
        [attr.aria-label]="'symbolDesigner.toolbar.history' | transloco"
      >
        <button
          type="button"
          class="sd-btn sd-btn--icon"
          [disabled]="!store.canUndo()"
          (click)="store.undo()"
          [attr.aria-label]="'symbolDesigner.toolbar.undo' | transloco"
          [title]="('symbolDesigner.toolbar.undo' | transloco) + ' (' + undoKeys + ')'"
        >
          <app-designer-icon name="undo" />
        </button>
        <button
          type="button"
          class="sd-btn sd-btn--icon"
          [disabled]="!store.canRedo()"
          (click)="store.redo()"
          [attr.aria-label]="'symbolDesigner.toolbar.redo' | transloco"
          [title]="('symbolDesigner.toolbar.redo' | transloco) + ' (' + redoKeys + ')'"
        >
          <app-designer-icon name="redo" />
        </button>
      </div>

      <div
        class="sd-toolbar__group sd-toolbar__group--add"
        role="group"
        [attr.aria-label]="'symbolDesigner.toolbar.add' | transloco"
      >
        @for (role of roles; track role) {
          <button
            type="button"
            class="sd-btn"
            [disabled]="!store.hasDocument()"
            (click)="store.addText(role)"
            [title]="
              'symbolDesigner.toolbar.addHint'
                | transloco: { role: ('symbolDesigner.roles.' + role | transloco) }
            "
          >
            <app-designer-icon name="plus" />
            <span>{{ 'symbolDesigner.roles.' + role | transloco }}</span>
          </button>
        }
      </div>

      <div
        class="sd-toolbar__group sd-toolbar__group--arrange"
        role="group"
        [attr.aria-label]="'symbolDesigner.toolbar.arrange' | transloco"
      >
        <button
          type="button"
          class="sd-btn"
          [disabled]="!store.canGroup()"
          (click)="store.group()"
          [title]="'symbolDesigner.toolbar.groupHint' | transloco"
        >
          <app-designer-icon name="group" /><span>{{
            'symbolDesigner.toolbar.group' | transloco
          }}</span>
        </button>
        <button
          type="button"
          class="sd-btn"
          [disabled]="!store.canUngroup()"
          (click)="store.ungroup()"
          [title]="'symbolDesigner.toolbar.ungroup' | transloco"
        >
          <app-designer-icon name="ungroup" /><span>{{
            'symbolDesigner.toolbar.ungroup' | transloco
          }}</span>
        </button>
        <button
          type="button"
          class="sd-btn"
          [disabled]="!store.canGroupAll()"
          (click)="store.groupAll()"
          [title]="'symbolDesigner.toolbar.groupAllHint' | transloco"
        >
          <app-designer-icon name="layers" /><span>{{
            'symbolDesigner.toolbar.groupAll' | transloco
          }}</span>
        </button>
        <button
          type="button"
          class="sd-btn sd-btn--danger"
          [disabled]="!store.canDelete()"
          (click)="store.deleteSelected()"
          [title]="('symbolDesigner.toolbar.delete' | transloco) + ' (Delete)'"
        >
          <app-designer-icon name="trash" /><span>{{
            'symbolDesigner.toolbar.delete' | transloco
          }}</span>
        </button>
      </div>

      <div
        class="sd-toolbar__group sd-toolbar__group--end"
        role="group"
        [attr.aria-label]="'symbolDesigner.toolbar.view' | transloco"
      >
        <button
          type="button"
          class="sd-btn sd-btn--icon"
          [disabled]="!store.hasDocument()"
          (click)="store.zoomOut()"
          [attr.aria-label]="'symbolDesigner.toolbar.zoomOut' | transloco"
          [title]="'symbolDesigner.toolbar.zoomOut' | transloco"
        >
          <app-designer-icon name="zoomOut" />
        </button>
        <output
          class="sd-toolbar__zoom sd-ltr"
          [attr.aria-label]="'symbolDesigner.toolbar.zoomLevel' | transloco"
          >{{ zoomPercent() }}%</output
        >
        <button
          type="button"
          class="sd-btn sd-btn--icon"
          [disabled]="!store.hasDocument()"
          (click)="store.zoomIn()"
          [attr.aria-label]="'symbolDesigner.toolbar.zoomIn' | transloco"
          [title]="'symbolDesigner.toolbar.zoomIn' | transloco"
        >
          <app-designer-icon name="zoomIn" />
        </button>
        <button
          type="button"
          class="sd-btn sd-btn--icon"
          [disabled]="!store.hasDocument()"
          (click)="store.resetView()"
          [attr.aria-label]="'symbolDesigner.toolbar.resetView' | transloco"
          [title]="'symbolDesigner.toolbar.resetView' | transloco"
        >
          <app-designer-icon name="fit" />
        </button>
        <label class="sd-toolbar__backdrop">
          <span class="sd-visually-hidden">{{
            'symbolDesigner.toolbar.backdrop' | transloco
          }}</span>
          <select
            class="sd-input"
            [value]="store.backdrop()"
            (change)="onBackdrop($event)"
            [title]="'symbolDesigner.toolbar.backdrop' | transloco"
          >
            @for (b of backdrops; track b) {
              <option [value]="b" [selected]="store.backdrop() === b">
                {{ 'symbolDesigner.backdrop.' + b | transloco }}
              </option>
            }
          </select>
        </label>
      </div>
      </div>
    </div>
  `,
})
export class DesignerToolbarComponent implements AfterViewInit, OnDestroy {
  @ViewChild('toolbar', { static: true }) private readonly toolbarRef!: ElementRef<HTMLElement>;
  @ViewChild('line', { static: true }) private readonly lineRef!: ElementRef<HTMLElement>;
  private resizeObserver: ResizeObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private frame = 0;

  protected readonly store = inject(SymbolDesignerStore);
  protected readonly roles = TEXT_PLACEHOLDER_ROLES;
  protected readonly backdrops: readonly Backdrop[] = ['theme', 'inverse', 'checker'];
  protected readonly zoomPercent = computed(() => Math.round(this.store.viewport().zoom * 100));
  protected readonly undoKeys = 'Ctrl+Z';
  protected readonly redoKeys = 'Ctrl+Y';

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void this.store.importFile(file);
    input.value = '';
  }

  protected onBackdrop(event: Event): void {
    this.store.backdrop.set((event.target as HTMLSelectElement).value as Backdrop);
  }

  ngAfterViewInit(): void {
    this.fitToOneLine();
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(() => this.scheduleFit());
    this.resizeObserver.observe(this.toolbarRef.nativeElement);
    this.resizeObserver.observe(this.lineRef.nativeElement);
    for (const group of Array.from(this.lineRef.nativeElement.children)) {
      this.resizeObserver.observe(group);
    }
    // Language changes replace the button text, which changes the row width.
    this.mutationObserver = new MutationObserver(() => this.scheduleFit());
    this.mutationObserver.observe(this.lineRef.nativeElement, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
  }

  private scheduleFit(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.fitToOneLine();
    });
  }

  /** Shrink the toolbar row when its controls are wider than the space available. */
  private fitToOneLine(): void {
    const toolbar = this.toolbarRef.nativeElement;
    const line = this.lineRef.nativeElement;
    const style = getComputedStyle(toolbar);
    const available =
      toolbar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);

    line.style.setProperty('zoom', '1');
    line.style.width = 'max-content';
    const groups = Array.from(line.children) as HTMLElement[];
    const gap = parseFloat(getComputedStyle(line).columnGap) || 0;
    const groupsWidth =
      groups.reduce((sum, group) => sum + group.getBoundingClientRect().width, 0) +
      gap * Math.max(0, groups.length - 1);
    const needed = Math.ceil(Math.max(line.scrollWidth, line.offsetWidth, groupsWidth));
    const scale = available > 0 && needed > available ? (available / needed) * 0.995 : 1;
    // Give the row the full available width when it fits, so the view controls
    // stay aligned to the end. Use an explicit width so zoom cannot stretch it.
    line.style.width = `${scale < 1 ? needed : Math.max(needed, available)}px`;
    line.style.setProperty('zoom', scale.toFixed(4));
  }
}
