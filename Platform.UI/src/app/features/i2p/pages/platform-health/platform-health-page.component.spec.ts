import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PlatformHealthPageComponent } from './platform-health-page.component';
import { PlatformHealthDto } from '../../data/integration.models';
import { RUNTIME_CONFIG } from '../../../../core/config/runtime-config.loader';
import { DEFAULT_RUNTIME_CONFIG } from '../../../../core/config/runtime-config';
import { TranslocoHttpLoader } from '../../../../core/i18n/transloco-loader';
import {
  DEFAULT_RETRY_COUNT,
  DEFAULT_RETRY_DELAY_MS,
} from '../../../../core/http/platform-api-client';

const MOCK_FULL: PlatformHealthDto = {
  status: 'Degraded',
  checkedAtUtc: '2026-12-14T06:00:00Z',
  components: [
    { name: 'Platform', status: 'Healthy', detail: null },
    { name: 'Database', status: 'Healthy', detail: null },
    { name: 'Messaging', status: 'NotAvailable', detail: 'Service not started' },
    { name: 'RTDB', status: 'NotAvailable', detail: null },
    { name: 'Historian', status: 'NotAvailable', detail: null },
    { name: 'AlarmService', status: 'NotAvailable', detail: null },
    { name: 'KpiService', status: 'NotAvailable', detail: null },
    { name: 'ScadaPlatform', status: 'NotAvailable', detail: null },
  ],
};

const MOCK_LIVENESS = { status: 'Healthy' };
const PLATFORM_HEALTH_URL = '/api/v1/platform/health';

describe('PlatformHealthPageComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [PlatformHealthPageComponent],
      providers: [
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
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
        { provide: RUNTIME_CONFIG, useValue: DEFAULT_RUNTIME_CONFIG },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match(() => true).forEach((r) => r.flush({}));
    httpMock.verify();
    vi.useRealTimers();
  });

  async function flushPlatformHealth(
    body: object | null,
    opts?: { status: number; statusText: string }
  ): Promise<void> {
    const status = opts?.status ?? 200;
    const attempts = status >= 500 ? DEFAULT_RETRY_COUNT + 1 : 1;
    for (let i = 0; i < attempts; i++) {
      const req = httpMock.expectOne(PLATFORM_HEALTH_URL);
      if (opts) {
        req.flush(body, opts);
      } else {
        req.flush(body);
      }
      if (i < attempts - 1) {
        await vi.advanceTimersByTimeAsync(DEFAULT_RETRY_DELAY_MS);
      }
    }
  }

  async function createAndFlushPlatform(
    body: object | null,
    opts?: { status: number; statusText: string }
  ): Promise<{
    component: PlatformHealthPageComponent;
    fixture: ReturnType<typeof TestBed.createComponent<PlatformHealthPageComponent>>;
  }> {
    const fixture = TestBed.createComponent(PlatformHealthPageComponent);
    fixture.detectChanges();
    await flushPlatformHealth(body, opts);
    fixture.detectChanges();
    return { component: fixture.componentInstance, fixture };
  }

  it('should create the component', async () => {
    const { component } = await createAndFlushPlatform(MOCK_FULL);
    expect(component).toBeTruthy();
  });

  it('should set pageState to "loaded" with full component list on success', async () => {
    const { component } = await createAndFlushPlatform(MOCK_FULL);
    expect(component['pageState']()).toBe('loaded');
    expect(component['components']()).toHaveLength(8);
    expect(component['overallStatus']()).toBe('Degraded');
  });

  it('should treat NotAvailable components as info severity, not danger', async () => {
    const { component } = await createAndFlushPlatform(MOCK_FULL);
    const notAvailable = component['components']().find((c) => c.status === 'NotAvailable')!;
    expect(notAvailable).toBeDefined();
    expect(component['getComponentSeverity'](notAvailable)).toBe('info');
  });

  it('should NOT set pageState to "error" for a response that contains only NotAvailable components', async () => {
    const allNotAvailable: PlatformHealthDto = {
      ...MOCK_FULL,
      components: MOCK_FULL.components.map((c) => ({ ...c, status: 'NotAvailable' })),
    };
    const { component } = await createAndFlushPlatform(allNotAvailable);
    expect(component['pageState']()).toBe('loaded');
  });

  it('should map friendly labels for known component names', async () => {
    const { component } = await createAndFlushPlatform(MOCK_FULL);
    const scada = component['components']().find((c) => c.name === 'ScadaPlatform')!;
    expect(component['getLabel'](scada)).toBe('SCADA Platform');

    const alarm = component['components']().find((c) => c.name === 'AlarmService')!;
    expect(component['getLabel'](alarm)).toBe('Alarm Service');

    const kpi = component['components']().find((c) => c.name === 'KpiService')!;
    expect(component['getLabel'](kpi)).toBe('KPI Service');
  });

  it('should use the raw name for unknown component names', async () => {
    const { component } = await createAndFlushPlatform(MOCK_FULL);
    const db = component['components']().find((c) => c.name === 'Database')!;
    expect(component['getLabel'](db)).toBe('Database');
  });

  it('should set pageState to "overallOnly" and call /health/live on 403', async () => {
    const fixture = TestBed.createComponent(PlatformHealthPageComponent);
    fixture.detectChanges();

    httpMock
      .expectOne(PLATFORM_HEALTH_URL)
      .flush({}, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();

    httpMock.expectOne('/health/live').flush(MOCK_LIVENESS);
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component['pageState']()).toBe('overallOnly');
    expect(component['overallStatus']()).toBe('Healthy');
  });

  it('should still show overallOnly (Unknown) if /health/live also fails after 403', async () => {
    const fixture = TestBed.createComponent(PlatformHealthPageComponent);
    fixture.detectChanges();

    httpMock
      .expectOne(PLATFORM_HEALTH_URL)
      .flush({}, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();

    httpMock
      .expectOne('/health/live')
      .flush({}, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component['pageState']()).toBe('overallOnly');
    expect(component['overallStatus']()).toBe('Unknown');
  });

  it('should set pageState to "unauthorized" on 401', async () => {
    const { component } = await createAndFlushPlatform(
      {},
      { status: 401, statusText: 'Unauthorized' }
    );
    expect(component['pageState']()).toBe('unauthorized');
  });

  it('should set pageState to "error" on 500', async () => {
    const { component } = await createAndFlushPlatform(
      { error: 'Internal Server Error' },
      { status: 500, statusText: 'Internal Server Error' }
    );
    expect(component['pageState']()).toBe('error');
  });

  it('should set pageState to "error" on network timeout (504)', async () => {
    const { component } = await createAndFlushPlatform(
      {},
      { status: 504, statusText: 'Gateway Timeout' }
    );
    expect(component['pageState']()).toBe('error');
  });

  it('should recover to "loaded" after retry following an error', async () => {
    const fixture = TestBed.createComponent(PlatformHealthPageComponent);
    fixture.detectChanges();

    await flushPlatformHealth({}, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(fixture.componentInstance['pageState']()).toBe('error');

    fixture.componentInstance['load']();
    fixture.detectChanges();

    httpMock.expectOne(PLATFORM_HEALTH_URL).flush(MOCK_FULL);
    fixture.detectChanges();
    expect(fixture.componentInstance['pageState']()).toBe('loaded');
  });

  it('should map severity correctly for Healthy/Degraded/Unhealthy/NotAvailable', async () => {
    const { component } = await createAndFlushPlatform(MOCK_FULL);

    expect(component['getOverallSeverity']('Healthy')).toBe('success');
    expect(component['getOverallSeverity']('Degraded')).toBe('warn');
    expect(component['getOverallSeverity']('Unhealthy')).toBe('danger');
    expect(component['getComponentSeverity']({ name: 'X', status: 'NotAvailable' })).toBe('info');
    expect(component['getComponentSeverity']({ name: 'X', status: 'Unhealthy' })).toBe('danger');
  });
});
