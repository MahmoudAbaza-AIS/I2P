import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { LocaleService } from './locale.service';

/**
 * Turns a status value returned by the API, such as "NotAvailable" or "Healthy",
 * into a readable label in the active language.
 *
 * Unknown values are shown with spaces inserted between PascalCase words.
 * The pipe is impure so the label follows language changes.
 */
@Pipe({
  name: 'statusLabel',
  standalone: true,
  pure: false,
})
export class StatusLabelPipe implements PipeTransform {
  private readonly transloco = inject(TranslocoService);
  private readonly locale = inject(LocaleService);

  transform(value: string | null | undefined): string {
    if (value === null || value === undefined || value.trim() === '') {
      return '—';
    }

    // Read the language signal so a language change refreshes the label.
    this.locale.lang();

    const status = value.trim();
    const key = `i2p.statusLabels.${status.toLowerCase()}`;
    const translated = this.transloco.translate(key);
    if (translated && translated !== key) {
      return translated;
    }

    return status.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  }
}
