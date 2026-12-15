import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { describe, it, expect, beforeEach } from 'vitest';
import { ExecutiveOverviewPage } from './executive-overview.page';
import { TranslocoHttpLoader } from '../../core/i18n/transloco-loader';

/** Widget title translation keys defined for Sprint 1. */
const EXPECTED_WIDGET_KEYS = [
  'production',
  'availability',
  'oee',
  'energy',
  'activeAlarms',
  'equipmentStatus',
  'plantStatus',
];

describe('ExecutiveOverviewPage', () => {
  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ExecutiveOverviewPage],
      providers: [
        provideRouter([]),
        provideTransloco({
          config: {
            availableLangs: ['en'],
            defaultLang: 'en',
            reRenderOnLangChange: false,
            prodMode: true,
            missingHandler: {
              allowEmpty: true,
              logMissingKey: false,
              useFallbackTranslation: false,
            },
          },
          loader: TranslocoHttpLoader,
        }),
      ],
    }).compileComponents();
  });

  it('should create the component', () => {
    const fixture = TestBed.createComponent(ExecutiveOverviewPage);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render all seven widget cards', () => {
    const fixture = TestBed.createComponent(ExecutiveOverviewPage);
    fixture.detectChanges();
    const nativeEl: HTMLElement = fixture.nativeElement;
    const cards = nativeEl.querySelectorAll('.widget-card');
    expect(cards.length).toBe(EXPECTED_WIDGET_KEYS.length);
  });

  it('should expose all widget keys on the component', () => {
    const fixture = TestBed.createComponent(ExecutiveOverviewPage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const keys = page['widgets'].map((w: { key: string }) => w.key);
    expect(keys).toEqual(EXPECTED_WIDGET_KEYS);
  });

  it('should show a "not available" status in every widget card', () => {
    const fixture = TestBed.createComponent(ExecutiveOverviewPage);
    fixture.detectChanges();
    const nativeEl: HTMLElement = fixture.nativeElement;
    const statuses = nativeEl.querySelectorAll('.widget-status.not-available');
    expect(statuses.length).toBe(EXPECTED_WIDGET_KEYS.length);
  });

  it('should render the page header element', () => {
    const fixture = TestBed.createComponent(ExecutiveOverviewPage);
    fixture.detectChanges();
    const nativeEl: HTMLElement = fixture.nativeElement;
    expect(nativeEl.querySelector('.page-header')).not.toBeNull();
    expect(nativeEl.querySelector('.page-title')).not.toBeNull();
  });
});
