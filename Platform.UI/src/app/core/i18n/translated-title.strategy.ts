import { Injectable, effect, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { LocaleService } from './locale.service';

/**
 * Uses route titles as Transloco keys so the browser tab title follows the
 * selected language. The product suffix is always I2P.
 */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly transloco = inject(TranslocoService);
  private readonly locale = inject(LocaleService);
  private currentKey: string | undefined;

  constructor() {
    super();
    effect(() => {
      this.locale.lang();
      this.transloco.getActiveLang();
      this.applyTitle();
    });
    this.transloco.events$.subscribe((event) => {
      if (event.type === 'translationLoadSuccess') {
        this.applyTitle();
      }
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.currentKey = this.buildTitle(snapshot);
    this.applyTitle();
  }

  private applyTitle(): void {
    const suffix = 'I2P';
    if (!this.currentKey) {
      this.title.setTitle(suffix);
      return;
    }

    const translated = this.transloco.translate(this.currentKey);
    const page = translated && translated !== this.currentKey ? translated : '';
    this.title.setTitle(page ? `${page} — ${suffix}` : suffix);
  }
}
