import { Pipe, PipeTransform, inject } from '@angular/core';
import { LocaleService } from '../i18n/locale.service';
import { formatRelativeTime } from './relative-time.pipe';

/**
 * Displays a UTC ISO-8601 date/time as relative time in the active language,
 * for example "2 hours ago", "3 days ago", "2 months ago", or "قبل ساعتين".
 *
 * Every timestamp shown through this pipe uses relative time.
 * The optional arguments are kept so existing template calls still compile;
 * they no longer change the output.
 *
 * Usage in templates:
 *   {{ item.checkedAtUtc | displayTime }}  → "2 hours ago"
 *
 * The pipe is impure so the text follows language changes and the passage of time.
 */
@Pipe({
  name: 'displayTime',
  standalone: true,
  pure: false,
})
export class DisplayTimePipe implements PipeTransform {
  private readonly locale = inject(LocaleService);

  transform(
    value: string | Date | null | undefined,
    _showLocal = false,
    _locale = 'en-GB'
  ): string {
    return formatRelativeTime(value, this.locale.lang() === 'ar' ? 'ar' : 'en');
  }
}
