import { Pipe, PipeTransform, inject } from '@angular/core';
import { LocaleService } from '../i18n/locale.service';

const UNITS: ReadonlyArray<{ unit: Intl.RelativeTimeFormatUnit; seconds: number }> = [
  { unit: 'year', seconds: 365 * 24 * 60 * 60 },
  { unit: 'month', seconds: 30 * 24 * 60 * 60 },
  { unit: 'week', seconds: 7 * 24 * 60 * 60 },
  { unit: 'day', seconds: 24 * 60 * 60 },
  { unit: 'hour', seconds: 60 * 60 },
  { unit: 'minute', seconds: 60 },
];

/**
 * Formats a UTC ISO-8601 date/time as relative time in the active language,
 * for example "2 hours ago", "3 days ago", "2 months ago", or "قبل ساعتين".
 */
export function formatRelativeTime(
  value: string | Date | null | undefined,
  lang: 'en' | 'ar',
  now: number = Date.now()
): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }

  const date = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(date.getTime())) {
    return String(value);
  }

  // numeric: 'always' keeps the count, so one day ago is "1 day ago" rather than "yesterday".
  const formatter = new Intl.RelativeTimeFormat(lang, { numeric: 'always' });
  const diffSeconds = (date.getTime() - now) / 1000;
  const absolute = Math.abs(diffSeconds);

  if (absolute < 1) {
    return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(0, 'second');
  }

  if (absolute < 60) {
    return formatter.format(Math.trunc(diffSeconds), 'second');
  }

  for (const { unit, seconds } of UNITS) {
    if (absolute >= seconds) {
      const amount = Math.trunc(diffSeconds / seconds);
      return formatter.format(amount, unit);
    }
  }

  return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(0, 'second');
}

/**
 * Displays a timestamp as relative time in the active language.
 * The pipe is impure so the text follows language changes and the passage of time.
 */
@Pipe({
  name: 'relativeTime',
  standalone: true,
  pure: false,
})
export class RelativeTimePipe implements PipeTransform {
  private readonly locale = inject(LocaleService);

  transform(value: string | Date | null | undefined, now: number = Date.now()): string {
    return formatRelativeTime(value, this.locale.lang() === 'ar' ? 'ar' : 'en', now);
  }
}
