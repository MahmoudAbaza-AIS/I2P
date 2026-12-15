import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HealthPageComponent } from './health-page.component';
import { IntegrationHealthDto } from '../../data/integration.models';
import { RUNTIME_CONFIG } from '../../../../core/config/runtime-config.loader';
import { DEFAULT_RUNTIME_CONFIG } from '../../../../core/config/runtime-config';
import { TranslocoHttpLoader } from '../../../../core/i18n/transloco-loader';
import {
  DEFAULT_RETRY_COUNT,
  DEFAULT_RETRY_DELAY_MS,
} from '../../../../core/http/platform-api-client';

const MOCK_HEALTH: IntegrationHealthDto[] = [
  {
    connector: 'SAP-PI',
    isHealthy: true,
    status: 'Healthy',
    checkedAtUtc: '2026-11-02T08:00:00Z',
    detail: null,
  },
  {
    connector: 'ERP-Gateway',
    isHealthy: false,
    status: 'Unhealthy',
    checkedAtUtc: '2026-11-02T07:58:00Z',
    detail: 'Connection timeout',
  },
];

describe('HealthPageComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [HealthPageComponent],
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

  const HEALTH_URL = '/api/v1/integration/health';

  /** Flush success/4xx once, or exhaust PlatformApiClient 5xx retries. */
  async function flushHealth(
    body: object | object[] | null,
    opts?: { status: number; statusText: string }
  ): Promise<void> {
    const status = opts?.status ?? 200;
    const attempts = status >= 500 ? DEFAULT_RETRY_COUNT + 1 : 1;
    for (let i = 0; i < attempts; i++) {
      const req = httpMock.expectOne(HEALTH_URL);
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

  async function createAndFlush(
    body: object | object[] | null,
    opts?: { status: number; statusText: string }
  ): Promise<HealthPageComponent> {
    const fixture = TestBed.createComponent(HealthPageComponent);
    fixture.detectChanges();
    await flushHealth(body, opts);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('should create the component', async () => {
    const component = await createAndFlush([]);
    expect(component).toBeTruthy();
  });

  it('should set pageState to "loaded" when API returns data', async () => {
    const component = await createAndFlush(MOCK_HEALTH);
    expect(component['pageState']()).toBe('loaded');
    expect(component['connectors']()).toHaveLength(2);
  });

  it('should set pageState to "empty" when API returns empty array', async () => {
    const component = await createAndFlush([]);
    expect(component['pageState']()).toBe('empty');
  });

  it('should set pageState to "error" on 500 response', async () => {
    const component = await createAndFlush(
      { error: 'Server error' },
      { status: 500, statusText: 'Internal Server Error' }
    );
    expect(component['pageState']()).toBe('error');
  });

  it('should set pageState to "unauthorized" on 401 response', async () => {
    const component = await createAndFlush({}, { status: 401, statusText: 'Unauthorized' });
    expect(component['pageState']()).toBe('unauthorized');
  });

  it('should set pageState to "unauthorized" on 403 response', async () => {
    const component = await createAndFlush({}, { status: 403, statusText: 'Forbidden' });
    expect(component['pageState']()).toBe('unauthorized');
  });

  it('should reload data when load() is called again', async () => {
    const fixture = TestBed.createComponent(HealthPageComponent);
    fixture.detectChanges();

    await flushHealth(
      { error: 'Timeout' },
      { status: 504, statusText: 'Gateway Timeout' }
    );
    fixture.detectChanges();
    expect(fixture.componentInstance['pageState']()).toBe('error');

    fixture.componentInstance['load']();
    fixture.detectChanges();

    httpMock.expectOne(HEALTH_URL).flush(MOCK_HEALTH);
    fixture.detectChanges();
    expect(fixture.componentInstance['pageState']()).toBe('loaded');
  });

  it('should map healthy connector to "success" severity', async () => {
    const component = await createAndFlush([]);
    const healthy: IntegrationHealthDto = {
      connector: 'A',
      isHealthy: true,
      status: 'Healthy',
      checkedAtUtc: '2026-01-01T00:00:00Z',
    };
    expect(component['getSeverity'](healthy)).toBe('success');
  });

  it('should map unhealthy connector to "danger" severity', async () => {
    const component = await createAndFlush([]);
    const unhealthy: IntegrationHealthDto = {
      connector: 'B',
      isHealthy: false,
      status: 'Unhealthy',
      checkedAtUtc: '2026-01-01T00:00:00Z',
    };
    expect(component['getSeverity'](unhealthy)).toBe('danger');
  });

  it('should map degraded connector to "warn" severity', async () => {
    const component = await createAndFlush([]);
    const degraded: IntegrationHealthDto = {
      connector: 'C',
      isHealthy: false,
      status: 'Degraded',
      checkedAtUtc: '2026-01-01T00:00:00Z',
    };
    expect(component['getSeverity'](degraded)).toBe('warn');
  });
});
