import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@jsverse/transloco';
import { filter, map, merge } from 'rxjs';
import { StatusMessage, SymbolCommand } from '../models/symbol-command.model';
import { FILL_DIRECTIONS, FillSegment } from '../models/symbol-fill.model';
import {
  EditTransform,
  SymbolElementRole,
  SymbolPart,
  TextPlaceholderRole,
} from '../models/symbol-part.model';
import { SymbolDocument, SymbolLibraryEntry } from '../models/symbol.model';
import { ImportErrorCode, SvgImportService } from '../services/svg-import.service';
import { SymbolBreakdownService, allocatePartId } from '../services/symbol-breakdown.service';
import {
  FillPatch,
  autoFill,
  editableColor,
  isFillGroup,
  modesOf,
  readFill,
  totalPercent,
} from '../services/symbol-fill.service';
import {
  NO_GEOMETRY,
  StylePatch,
  SymbolEditService,
  SymbolGeometry,
} from '../services/symbol-edit.service';
import { SymbolExportService } from '../services/symbol-export.service';
import { SymbolHistoryService } from '../services/symbol-history.service';
import { SymbolLibraryService } from '../services/symbol-library.service';
import { saveFile } from '../utils/file';
import { PartNameTranslator, formatPartLabel } from '../utils/part-naming';
import { DEFAULT_VIEWPORT, Viewport, ZOOM_STEP, pan, zoomAt } from '../utils/viewport';

export type LoadState = 'idle' | 'loading' | 'ready' | 'error';
export type LoadError = ImportErrorCode | 'loadFailed';
export type Backdrop = 'theme' | 'inverse' | 'checker';
export type StatusTone = 'info' | 'warn';

/** Library folders whose bars and charts open ready to fill; other folders are left as drawn. */
const FILL_CATEGORIES: Readonly<Record<string, 'chart' | 'bars'>> = {
  'chart-parts': 'chart',
  charts: 'chart',
  'kpi-cards': 'bars',
};

export interface ImportedSymbol {
  readonly id: string;
  readonly name: string;
  readonly source: string;
}

/**
 * Feature state for one designer page (provided by the page component, so the
 * session survives language/theme switches and is discarded on navigation).
 * Components read signals and call intent methods; all edits go through
 * commands + history.
 */
@Injectable()
export class SymbolDesignerStore {
  private readonly document = inject(DOCUMENT);
  private readonly transloco = inject(TranslocoService);
  private readonly importer = inject(SvgImportService);
  private readonly breakdownService = inject(SymbolBreakdownService);
  private readonly edits = inject(SymbolEditService);
  private readonly exporter = inject(SymbolExportService);
  private readonly library = inject(SymbolLibraryService);
  readonly history = inject(SymbolHistoryService);

  // ── Document ───────────────────────────────────────────────────────────
  readonly doc = signal<SymbolDocument | null>(null);
  /** Bumped after every DOM mutation; derived views depend on it. */
  readonly revision = signal(0);
  readonly breakdown = computed(() => {
    this.revision();
    const doc = this.doc();
    return doc ? this.breakdownService.build(doc) : null;
  });
  readonly roots = computed<readonly SymbolPart[]>(() => this.breakdown()?.roots ?? []);
  readonly partCount = computed(() => this.breakdown()?.flat.length ?? 0);
  readonly hasDocument = computed(() => this.doc() !== null);

  /**
   * Bumps when the UI language changes or its translations finish loading, so
   * translated part names refresh (Transloco translates synchronously from loaded files).
   */
  private readonly i18nVersion = toSignal(
    merge(
      this.transloco.langChanges$,
      this.transloco.events$.pipe(filter((e) => e.type === 'translationLoadSuccess')),
    ).pipe(map((_, i) => i + 1)),
    { initialValue: 0 },
  );
  /** Translated automatic names, cached per label for the current language. */
  private readonly partNameCache = computed(() => {
    this.i18nVersion();
    return new Map<string, string>();
  });
  private readonly translatePartName: PartNameTranslator = (key, params) =>
    this.transloco.translate(`symbolDesigner.partNames.${key}`, params);

  /** Display name of a part: its user-given name, else its automatic name in the UI language. */
  partName(part: SymbolPart): string {
    if (!part.label) return part.name;
    const cache = this.partNameCache();
    const key = JSON.stringify(part.label);
    let name = cache.get(key);
    if (name === undefined) {
      name = formatPartLabel(part.label, this.translatePartName);
      cache.set(key, name);
    }
    return name;
  }

  readonly symbolName = signal('');
  readonly loadState = signal<LoadState>('idle');
  readonly loadError = signal<LoadError | null>(null);
  readonly activeSource = signal<string | null>(null);
  readonly imported = signal<readonly ImportedSymbol[]>([]);
  /** A save dialog / write is in progress (one export at a time). */
  readonly exporting = signal(false);

  // ── Selection ──────────────────────────────────────────────────────────
  readonly selection = signal<readonly string[]>([]);
  readonly hoveredId = signal<string | null>(null);
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly primaryId = computed(() => this.selection()[0] ?? null);
  readonly selectedElements = computed(() => {
    const b = this.breakdown();
    return b
      ? this.selection()
          .map((id) => b.byId.get(id))
          .filter((e): e is Element => !!e)
      : [];
  });
  readonly primaryElement = computed(() => this.selectedElements()[0] ?? null);
  readonly primaryPart = computed(() => {
    const el = this.primaryElement();
    return el ? (this.breakdown()?.partOf.get(el) ?? null) : null;
  });
  readonly properties = computed(() => {
    this.revision();
    const doc = this.doc();
    const el = this.primaryElement();
    return doc && el ? this.edits.readProperties(doc, el) : null;
  });

  /** Level settings of the selected fillable part, else null. */
  readonly fill = computed(() => {
    this.revision();
    const doc = this.doc();
    const el = this.primaryElement();
    if (!doc || !el || !isFillGroup(el)) return null;
    const spec = readFill(el);
    return {
      ...spec,
      segments: spec.segments.map((s) => ({ ...s, swatch: editableColor(doc, s.color) })),
      valueSwatch: editableColor(doc, spec.valueColor),
      total: totalPercent(spec),
      modes: modesOf(doc, el),
      directions: FILL_DIRECTIONS[spec.mode],
    };
  });

  // ── Capabilities ───────────────────────────────────────────────────────
  /** Icons, illustrations and other non-data folders never offer fill. */
  private readonly fillOffered = signal(true);
  /** The selected shapes read as a gauge and can be turned into a fillable part. */
  readonly canFill = computed(() => {
    this.revision();
    const doc = this.doc();
    return !!doc && this.fillOffered() && this.edits.suggestsFill(doc, this.selectedElements());
  });
  readonly canUndo = this.history.canUndo;
  readonly canRedo = this.history.canRedo;
  readonly isDirty = computed(() => this.history.size() > 0);
  readonly canGroup = computed(() => this.edits.canGroup(this.selectedElements()));
  readonly canUngroup = computed(() => this.edits.canUngroup(this.selectedElements()));
  readonly canGroupAll = computed(() => {
    this.revision();
    const doc = this.doc();
    return !!doc && this.edits.canGroupAll(doc);
  });
  readonly canDelete = computed(() => this.selection().length > 0);

  // ── View ───────────────────────────────────────────────────────────────
  readonly viewport = signal<Viewport>(DEFAULT_VIEWPORT);
  readonly backdrop = signal<Backdrop>('theme');
  readonly applyToChildren = signal(true);
  readonly status = signal<StatusMessage>({ key: 'symbolDesigner.status.empty' });
  readonly statusTone = signal<StatusTone>('info');
  /** Set by the canvas: live SVG geometry and current size. */
  geometry: SymbolGeometry = NO_GEOMETRY;
  canvasSize = { width: 0, height: 0 };

  private importCounter = 0;
  private dragCounter = 0;

  // ── Loading ────────────────────────────────────────────────────────────

  /** Ask before discarding edits (switching symbol). */
  private confirmDiscard(): boolean {
    if (!this.isDirty()) return true;
    const view = this.document.defaultView;
    return !view || view.confirm(this.transloco.translate('symbolDesigner.confirmDiscard'));
  }

  openLibraryEntry(entry: SymbolLibraryEntry): void {
    if (this.activeSource() === entry.url || !this.confirmDiscard()) return;
    this.loadState.set('loading');
    this.loadError.set(null);
    this.activeSource.set(entry.url);
    this.library.load(entry).subscribe({
      next: (source) => {
        if (this.activeSource() === entry.url)
          this.loadSource(source, entry.name, entry.url, FILL_CATEGORIES[entry.category] ?? 'none');
      },
      error: () => {
        if (this.activeSource() !== entry.url) return;
        this.fail('loadFailed');
      },
    });
  }

  async importFile(file: File): Promise<void> {
    const invalid = this.importer.validateFile(file);
    if (invalid) {
      this.setStatus({ key: `symbolDesigner.errors.${invalid}` }, 'warn');
      return;
    }
    if (!this.confirmDiscard()) return;
    const source = await file.text();
    const name = file.name.replace(/\.svg$/i, '');
    const id = `import:${++this.importCounter}`;
    if (this.loadSource(source, name, id)) {
      this.imported.update((list) => [{ id, name, source }, ...list]);
    }
  }

  openImported(item: ImportedSymbol): void {
    if (this.activeSource() === item.id || !this.confirmDiscard()) return;
    this.loadSource(item.source, item.name, item.id);
  }

  private loadSource(
    source: string,
    name: string,
    sourceId: string,
    fill: 'chart' | 'bars' | 'none' = 'bars',
  ): boolean {
    const result = this.importer.parse(source);
    if (!result.ok) {
      this.activeSource.set(sourceId);
      this.fail(result.error);
      return false;
    }
    const doc = this.breakdownService.createDocument(result.root);
    // Part of opening, not an edit: it is not on the undo stack.
    if (fill !== 'none') {
      this.breakdownService.build(doc);
      autoFill(doc, fill === 'chart', () => allocatePartId(doc, 'fill'));
    }
    this.fillOffered.set(fill !== 'none');
    this.doc.set(doc);
    this.history.clear();
    this.selection.set([]);
    this.hoveredId.set(null);
    this.expanded.set(new Set());
    this.viewport.set(DEFAULT_VIEWPORT);
    this.symbolName.set(name);
    this.activeSource.set(sourceId);
    this.loadState.set('ready');
    this.loadError.set(null);
    this.bump();
    this.setStatus({ key: 'symbolDesigner.status.imported', params: { name } });
    return true;
  }

  private fail(error: LoadError): void {
    this.doc.set(null);
    this.history.clear();
    this.selection.set([]);
    this.loadState.set('error');
    this.loadError.set(error);
    this.setStatus({ key: `symbolDesigner.errors.${error}` }, 'warn');
  }

  // ── Selection ──────────────────────────────────────────────────────────

  /** POC selection rules: plain click selects one, Ctrl/Cmd toggles. */
  select(id: string, additive = false): void {
    if (additive) {
      const current = this.selection();
      this.selection.set(current.includes(id) ? current.filter((v) => v !== id) : [...current, id]);
    } else {
      this.selection.set([id]);
    }
    this.revealInTree(id);
  }

  clearSelection(): void {
    this.selection.set([]);
  }

  toggleExpanded(id: string): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Expand all ancestor groups so the part's tree row is visible. */
  private revealInTree(id: string): void {
    const b = this.breakdown();
    if (!b) return;
    const ancestors: string[] = [];
    for (let p = b.partOf.get(b.byId.get(id)!)?.parentId; p;) {
      ancestors.push(p);
      p = b.partOf.get(b.byId.get(p)!)?.parentId ?? null;
    }
    if (ancestors.every((a) => this.expanded().has(a))) return;
    this.expanded.update((set) => new Set([...set, ...ancestors]));
  }

  // ── Command plumbing ───────────────────────────────────────────────────

  private bump(): void {
    this.revision.update((r) => r + 1);
  }

  private setStatus(status: StatusMessage, tone: StatusTone = 'info'): void {
    this.status.set(status);
    this.statusTone.set(tone);
  }

  private run(cmd: SymbolCommand | null): void {
    const doc = this.doc();
    if (!doc || !cmd) return;
    this.history.execute(doc, cmd);
    this.afterChange(cmd);
  }

  private afterChange(cmd: SymbolCommand, applied = true): void {
    this.bump();
    const b = this.breakdown();
    if (applied && cmd.selectAfter) this.selection.set(cmd.selectAfter);
    // Drop ids that no longer exist (deleted, or undone creations).
    if (b) this.selection.update((ids) => ids.filter((id) => b.byId.has(id)));
    if (cmd.status) this.setStatus(cmd.status);
  }

  undo(): void {
    const doc = this.doc();
    const cmd = doc ? this.history.undo(doc) : null;
    if (cmd) {
      this.afterChange({ ops: [] }, false);
      this.setStatus({ key: 'symbolDesigner.status.undone' });
    }
  }

  redo(): void {
    const doc = this.doc();
    const cmd = doc ? this.history.redo(doc) : null;
    if (cmd) {
      this.afterChange({ ops: [], selectAfter: cmd.selectAfter });
      this.setStatus({ key: 'symbolDesigner.status.redone' });
    }
  }

  private withPrimary(fn: (doc: SymbolDocument, el: Element) => SymbolCommand | null): void {
    const doc = this.doc();
    const el = this.primaryElement();
    if (doc && el) this.run(fn(doc, el));
  }

  private withPart(
    id: string,
    fn: (doc: SymbolDocument, el: Element) => SymbolCommand | null,
  ): void {
    const doc = this.doc();
    const el = this.breakdown()?.byId.get(id);
    if (doc && el) this.run(fn(doc, el));
  }

  // ── Edit intents ───────────────────────────────────────────────────────

  /** Properties apply to the primary selection (POC behaviour). */
  setStyle(patch: StylePatch): void {
    this.withPrimary((doc, el) => this.edits.setStyle(doc, [el], patch, this.applyToChildren()));
  }

  setText(text: string): void {
    this.withPrimary((doc, el) => this.edits.setText(doc, el, text));
  }

  setPosition(x: number, y: number): void {
    this.withPrimary((doc, el) => this.edits.setPosition(doc, el, x, y));
  }

  rename(name: string): void {
    this.withPrimary((doc, el) => this.edits.rename(doc, el, name));
  }

  setRole(role: SymbolElementRole): void {
    this.withPrimary((doc, el) => this.edits.setRole(doc, el, role));
  }

  setTransform(patch: Partial<EditTransform>): void {
    this.withPrimary((doc, el) => this.edits.setTransform(doc, el, patch, this.geometry));
  }

  makeFillable(): void {
    const doc = this.doc();
    if (!doc || !this.canFill()) return;
    this.run(this.edits.makeFillable(doc, this.selectedElements(), allocatePartId(doc, 'fill')));
    const id = this.primaryId();
    if (id) this.revealInTree(id);
  }

  setFillOptions(patch: FillPatch): void {
    this.withPrimary((doc, el) => this.edits.setFillOptions(doc, el, patch));
  }

  setFillSegment(index: number, patch: Partial<FillSegment>): void {
    this.withPrimary((doc, el) => this.edits.setFillSegment(doc, el, index, patch));
  }

  addFillSegment(): void {
    this.withPrimary((doc, el) => this.edits.addFillSegment(doc, el));
  }

  removeFillSegment(index: number): void {
    this.withPrimary((doc, el) => this.edits.removeFillSegment(doc, el, index));
  }

  removeFill(): void {
    this.withPrimary((doc, el) => this.edits.removeFill(doc, el));
  }

  toggleVisibility(id: string): void {
    this.withPart(id, (doc, el) => this.edits.toggleVisibility(doc, el));
  }

  toggleLock(id: string): void {
    this.withPart(id, (doc, el) => this.edits.toggleLock(doc, el));
  }

  moveZ(id: string, direction: 'up' | 'down'): void {
    this.withPart(id, (doc, el) => this.edits.moveZ(doc, el, direction));
  }

  deletePart(id: string): void {
    this.withPart(id, (doc, el) => this.edits.deleteParts(doc, [el]));
  }

  deleteSelected(): void {
    const doc = this.doc();
    if (doc) this.run(this.edits.deleteParts(doc, this.selectedElements()));
  }

  group(): void {
    const doc = this.doc();
    if (!doc) return;
    const name = this.transloco.translate('symbolDesigner.defaults.groupName');
    this.run(this.edits.groupParts(doc, this.selectedElements(), name));
  }

  ungroup(): void {
    const doc = this.doc();
    const el = this.primaryElement();
    if (!doc || !el) return;
    const blocker = this.edits.ungroupBlocker(el);
    if (blocker) {
      this.setStatus(
        { key: 'symbolDesigner.status.ungroupBlocked', params: { effect: blocker } },
        'warn',
      );
      return;
    }
    this.run(this.edits.ungroup(doc, el));
  }

  groupAll(): void {
    const doc = this.doc();
    if (!doc) return;
    this.run(
      this.edits.groupAll(doc, this.transloco.translate('symbolDesigner.defaults.symbolContent')),
    );
    const id = this.primaryId();
    if (id) this.expanded.update((set) => new Set([...set, id]));
  }

  addText(role: TextPlaceholderRole): void {
    const doc = this.doc();
    if (!doc) return;
    const text = this.transloco.translate(`symbolDesigner.defaults.text.${role}`);
    const name = this.transloco.translate(`symbolDesigner.roles.${role}`);
    this.run(this.edits.addText(doc, role, text, name));
    const id = this.primaryId();
    if (id) this.revealInTree(id);
  }

  /** Canvas drag: per-element deltas in parent space; one undo step per drag. */
  beginDrag(): string {
    return `drag-${++this.dragCounter}`;
  }

  dragBy(deltas: ReadonlyMap<Element, { dx: number; dy: number }>, key: string): void {
    const doc = this.doc();
    if (doc) this.run(this.edits.moveParts(doc, deltas, key, this.geometry));
  }

  // ── Viewport ───────────────────────────────────────────────────────────

  zoomBy(factor: number, at?: { x: number; y: number }): void {
    const p = at ?? { x: this.canvasSize.width / 2, y: this.canvasSize.height / 2 };
    this.viewport.update((v) => zoomAt(v, factor, p.x, p.y));
  }

  zoomIn(): void {
    this.zoomBy(ZOOM_STEP);
  }

  zoomOut(): void {
    this.zoomBy(1 / ZOOM_STEP);
  }

  panBy(dx: number, dy: number): void {
    this.viewport.update((v) => pan(v, dx, dy));
  }

  resetView(): void {
    this.viewport.set(DEFAULT_VIEWPORT);
  }

  // ── Export ─────────────────────────────────────────────────────────────

  /**
   * Save the edited symbol as one SVG with its JSON definition embedded. One
   * save dialog: the user picks the location and name once (log D30).
   */
  async exportFile(): Promise<void> {
    const doc = this.doc();
    if (!doc || this.exporting()) return;
    const out = this.exporter.export(doc, this.symbolName().trim() || 'symbol');

    this.exporting.set(true);
    try {
      const result = await saveFile(this.document, {
        suggestedName: out.fileName,
        content: new Blob([out.svg], { type: 'image/svg+xml' }),
        mime: 'image/svg+xml',
        extension: '.svg',
        description: this.transloco.translate('symbolDesigner.export.svgType'),
      });
      if (result.outcome === 'cancelled') {
        this.setStatus({ key: 'symbolDesigner.status.exportCancelled' });
        return;
      }
      this.setStatus({
        key: `symbolDesigner.status.${result.outcome}`,
        params: { file: result.fileName },
      });
    } catch {
      this.setStatus({ key: 'symbolDesigner.errors.exportFailed' }, 'warn');
    } finally {
      this.exporting.set(false);
    }
  }
}
