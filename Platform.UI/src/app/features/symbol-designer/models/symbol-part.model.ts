/** Semantic role of a symbol part (same vocabulary as the standalone POC). */
export type SymbolElementRole = 'graphic' | 'label' | 'value' | 'unit' | 'status' | 'text';

export const SYMBOL_ROLES: readonly SymbolElementRole[] = [
  'graphic',
  'label',
  'value',
  'unit',
  'status',
  'text',
];

/** Roles that can be added as new text placeholders. */
export type TextPlaceholderRole = Exclude<SymbolElementRole, 'graphic'>;

export const TEXT_PLACEHOLDER_ROLES: readonly TextPlaceholderRole[] = [
  'label',
  'value',
  'unit',
  'status',
  'text',
];

/** Structural kind of a part, derived from its SVG tag. */
export type PartKind = 'group' | 'text' | 'shape' | 'image' | 'use' | 'fill';

/** Editor-level transform applied on top of an element's original transform. */
export interface EditTransform {
  readonly translateX: number;
  readonly translateY: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

export const IDENTITY_EDIT_TRANSFORM: EditTransform = {
  translateX: 0,
  translateY: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
};

/**
 * Editor metadata for one part. Lives in the model, never as attributes on the
 * symbol being edited; the exporter writes the persistent subset back out.
 */
export interface PartMeta {
  readonly id: string;
  readonly name: string | null;
  readonly role: SymbolElementRole;
  readonly locked: boolean;
  /**
   * Original `transform` attribute captured before the first editor transform:
   * null = not captured yet, '' = captured and the element had none.
   */
  readonly baseTransform: string | null;
  readonly editTransform: EditTransform;
  /** Rotation / scale pivot in the parent's coordinate space. */
  readonly pivot: { readonly x: number; readonly y: number } | null;
}

/** Shape vocabulary of automatic part names (translated under `symbolDesigner.partNames.shapes`). */
export type PartShape =
  | 'circle'
  | 'ellipse'
  | 'ring'
  | 'arc'
  | 'arcBand'
  | 'sector'
  | 'circleSegment'
  | 'square'
  | 'rectangle'
  | 'roundedSquare'
  | 'roundedRectangle'
  | 'pill'
  | 'barHorizontal'
  | 'barVertical'
  | 'barDiagonal'
  | 'lineHorizontal'
  | 'lineVertical'
  | 'lineDiagonal'
  | 'polyline'
  | 'triangle'
  | 'diamond'
  | 'parallelogram'
  | 'trapezoid'
  | 'quadrilateral'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'polygon'
  | 'star'
  | 'curve'
  | 'roundedShape'
  | 'teardrop'
  | 'leaf'
  | 'curvedShape'
  | 'outlinedText'
  | 'compound'
  | 'shape'
  | 'image'
  | 'text'
  | 'instance'
  | 'group';

/** Basic colour names (translated under `symbolDesigner.partNames.colors`). */
export type ColorName =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'brown'
  | 'gray'
  | 'black'
  | 'white';

/** How the part is painted: filled, stroke-only (outline), gradient or pattern fill. */
export type PaintStyle = 'fill' | 'outline' | 'gradient' | 'pattern';

/** Visual effect applied to a group. */
export type PartEffect = 'clip' | 'mask' | 'shadow' | 'blur' | 'filter';

export interface PartPaint {
  readonly style: PaintStyle;
  readonly color: ColorName | null;
  readonly tone?: 'light' | 'dark';
}

/**
 * Language-neutral automatic name of a part, derived from its geometry, paint
 * and structure. The UI translates it; the exporter renders it in English so
 * the exported symbol never depends on the UI language (rule 3c).
 */
export interface PartLabel {
  readonly shape: PartShape;
  readonly paint?: PartPaint;
  /** Polygon sides, star points, compound pieces or group parts. */
  readonly count?: number;
  /** Common shape of a compound path's pieces / a group's parts. */
  readonly of?: PartShape;
  /** The single child of a group, or the target of a `<use>`. */
  readonly inner?: PartLabel;
  readonly effect?: PartEffect;
  /** Compound outline with holes cut out of it (e.g. an outlined "0"). */
  readonly hollow?: boolean;
  /** Ordinal among sibling parts that would otherwise have the same name (1-based). */
  readonly index?: number;
  /** Verbatim text: a text element's content, or a meaningful id / title from the source file. */
  readonly text?: string;
}

/** Immutable view of a part, produced by the breakdown service. */
export interface SymbolPart {
  readonly id: string;
  /** Display/export name: the user-given name, else the automatic name rendered in English. */
  readonly name: string;
  /** Automatic name to translate for display; null when the part has a user-given name. */
  readonly label: PartLabel | null;
  readonly tag: string;
  readonly kind: PartKind;
  readonly role: SymbolElementRole;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly depth: number;
  readonly parentId: string | null;
  /** Total level of a fillable part (0–100). */
  readonly fillPercent?: number;
  /** Children in visual stacking order: topmost first (matches the POC). */
  readonly children: readonly SymbolPart[];
}
