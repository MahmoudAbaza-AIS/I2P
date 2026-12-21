import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject } from '@angular/core';
import { TranslocoModule } from '@jsverse/transloco';
import { FillDirection, FillMode } from '../../models/symbol-fill.model';
import { SymbolDesignerStore } from '../../state/symbol-designer.store';
import { DesignerIconComponent } from '../designer-icon/designer-icon.component';

/** Level controls for fillable shapes; renders nothing for anything else. */
@Component({
  selector: 'app-fill-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './fill-panel.component.css',
  imports: [TranslocoModule, DesignerIconComponent],
  template: `
    @if (store.fill(); as fill) {
      <fieldset class="sd-props__group sd-props__group--accent">
        <legend>
          <app-designer-icon name="gauge" /> {{ 'symbolDesigner.fill.title' | transloco }}
        </legend>

        @for (s of fill.segments; track $index) {
          <div class="sd-fill__segment">
            <input
              type="color"
              class="sd-fill__color"
              [value]="s.swatch"
              [attr.aria-label]="'symbolDesigner.fill.color' | transloco: { index: $index + 1 }"
              (input)="store.setFillSegment($index, { color: value($event) })"
            />
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              [value]="s.percent"
              [attr.aria-label]="'symbolDesigner.fill.percent' | transloco: { index: $index + 1 }"
              (input)="onPercent($event, $index)"
            />
            <input
              class="sd-input sd-ltr sd-fill__number"
              type="number"
              min="0"
              max="100"
              [value]="s.percent"
              [attr.aria-label]="'symbolDesigner.fill.percent' | transloco: { index: $index + 1 }"
              (change)="onPercent($event, $index)"
            />
            <span aria-hidden="true">%</span>
            @if (fill.segments.length > 1) {
              <button
                type="button"
                class="sd-icon-btn sd-icon-btn--danger"
                [attr.aria-label]="'symbolDesigner.fill.removeSegment' | transloco"
                [title]="'symbolDesigner.fill.removeSegment' | transloco"
                (click)="store.removeFillSegment($index)"
              >
                <app-designer-icon name="trash" />
              </button>
            }
          </div>
        }

        <div class="sd-fill__summary">
          <span>{{ 'symbolDesigner.fill.total' | transloco: { percent: fill.total } }}</span>
          <button type="button" class="sd-btn" (click)="store.addFillSegment()">
            <app-designer-icon name="plus" />
            <span>{{ 'symbolDesigner.fill.addSegment' | transloco }}</span>
          </button>
        </div>

        <div class="sd-props__row">
          <label class="sd-field"
            ><span>{{ 'symbolDesigner.fill.shape' | transloco }}</span>
            <select class="sd-input" (change)="setMode(value($event))">
              @for (m of fill.modes; track m) {
                <option [value]="m" [selected]="fill.mode === m">
                  {{ 'symbolDesigner.fill.modes.' + m | transloco }}
                </option>
              }
            </select></label
          >
          <label class="sd-field"
            ><span>{{ 'symbolDesigner.fill.direction' | transloco }}</span>
            <select class="sd-input" (change)="setDirection(value($event))">
              @for (d of fill.directions; track d) {
                <option [value]="d" [selected]="fill.direction === d">
                  {{ 'symbolDesigner.fill.directions.' + d | transloco }}
                </option>
              }
            </select></label
          >
        </div>

        <div class="sd-fill__summary">
          <label class="sd-check">
            <input
              type="checkbox"
              [checked]="fill.showValue"
              (change)="store.setFillOptions({ showValue: checked($event) })"
            />
            <span>{{ 'symbolDesigner.fill.showValue' | transloco }}</span>
          </label>
          @if (fill.showValue) {
            <input
              type="color"
              class="sd-fill__color"
              [value]="fill.valueSwatch"
              [attr.aria-label]="'symbolDesigner.fill.valueColor' | transloco"
              (input)="store.setFillOptions({ valueColor: value($event) })"
            />
          }
        </div>

        <button type="button" class="sd-btn" (click)="store.removeFill()">
          {{ 'symbolDesigner.fill.remove' | transloco }}
        </button>
      </fieldset>
    } @else if (store.canFill()) {
      <div class="sd-fill__offer">
        <button type="button" class="sd-btn sd-btn--primary" (click)="store.makeFillable()">
          <app-designer-icon name="gauge" />
          <span>{{ 'symbolDesigner.fill.make' | transloco }}</span>
        </button>
        <p class="sd-hint">{{ 'symbolDesigner.fill.help' | transloco }}</p>
      </div>
    }
  `,
})
export class FillPanelComponent {
  protected readonly store = inject(SymbolDesignerStore);

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected onPercent(event: Event, index: number): void {
    const input = event.target as HTMLInputElement;
    if (input.value.trim() === '') return;
    this.store.setFillSegment(index, { percent: Number(input.value) });
    // The store may limit the value; show what was actually applied.
    input.value = String(this.store.fill()?.segments[index]?.percent ?? input.value);
  }

  protected setMode(mode: string): void {
    this.store.setFillOptions({ mode: mode as FillMode });
  }

  protected setDirection(direction: string): void {
    this.store.setFillOptions({ direction: direction as FillDirection });
  }
}
