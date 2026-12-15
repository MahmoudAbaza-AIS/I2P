import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PlatformApiClient } from './platform-api-client';
import { ApiError } from './api-error';
import { RUNTIME_CONFIG } from '../config/runtime-config.loader';
import { DEFAULT_RUNTIME_CONFIG } from '../config/runtime-config';

interface FooDto { id: number; name: string }

describe('PlatformApiClient', () => {
  let client: PlatformApiClient;
  let httpMock: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: DEFAULT_RUNTIME_CONFIG },
        PlatformApiClient,
      ],
    });

    client = TestBed.inject(PlatformApiClient);
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    // Drain any pending requests that tests did not explicitly flush
    httpMock.match(() => true).forEach((r) => {
      if (!r.cancelled) {
        r.flush({}, { status: 200, statusText: 'OK' });
      }
    });
    httpMock.verify();
  });

  // ── Successful request ────────────────────────────────────────────────

  it('returns the response body on success', async () => {
    const payload: FooDto = { id: 1, name: 'Test' };
    let result: FooDto | undefined;

    client.get<FooDto>('/foo').subscribe((v) => (result = v));

    const req = httpMock.expectOne('/api/v1/foo');
    expect(req.request.method).toBe('GET');
    req.flush(payload);

    expect(result).toEqual(payload);
  });

  it('sends POST body and returns response body', async () => {
    const payload: FooDto = { id: 2, name: 'Created' };
    let result: FooDto | undefined;

    client.post<FooDto>('/foo', { name: 'Created' }).subscribe((v) => (result = v));

    const req = httpMock.expectOne('/api/v1/foo');
    expect(req.request.method).toBe('POST');
    req.flush(payload);

    expect(result).toEqual(payload);
  });

  // ── Error parsing ─────────────────────────────────────────────────────

  it('wraps HTTP errors as ApiError', () => {
    let caughtError: unknown;

    client.get('/foo').subscribe({ error: (e: unknown) => (caughtError = e) });

    httpMock
      .expectOne('/api/v1/foo')
      .flush({ error: 'Not found' }, { status: 404, statusText: 'Not Found' });

    expect(caughtError).toBeInstanceOf(ApiError);
    const apiErr = caughtError as ApiError;
    expect(apiErr.statusCode).toBe(404);
  });

  it('extracts X-Correlation-ID from 4xx error response headers', () => {
    // Use 404 (not retried) so the error fires synchronously in this test
    let caughtError: unknown;

    client.get('/foo').subscribe({ error: (e: unknown) => (caughtError = e) });

    httpMock.expectOne('/api/v1/foo').flush(
      { error: 'Not found' },
      {
        status: 404,
        statusText: 'Not Found',
        headers: { 'X-Correlation-ID': 'abc-123' },
      },
    );

    expect(caughtError).toBeInstanceOf(ApiError);
    expect((caughtError as ApiError).correlationId).toBe('abc-123');
  });

  // ── 4xx — no retry ────────────────────────────────────────────────────

  it('does not retry on 400 Bad Request', () => {
    let caughtError: unknown;

    client.get('/foo').subscribe({ error: (e: unknown) => (caughtError = e) });

    // Only one request should be made
    httpMock
      .expectOne('/api/v1/foo')
      .flush({ error: 'Bad input' }, { status: 400, statusText: 'Bad Request' });

    expect(caughtError).toBeInstanceOf(ApiError);
    expect((caughtError as ApiError).statusCode).toBe(400);
    // No additional pending requests
    httpMock.expectNone('/api/v1/foo');
  });

  it('does not retry on 404 Not Found', () => {
    let caughtError: unknown;

    client.get('/foo').subscribe({ error: (e: unknown) => (caughtError = e) });

    httpMock
      .expectOne('/api/v1/foo')
      .flush({ error: 'Not found' }, { status: 404, statusText: 'Not Found' });

    expect(caughtError).toBeInstanceOf(ApiError);
    httpMock.expectNone('/api/v1/foo');
  });

  // ── 401 — navigate to /login ──────────────────────────────────────────

  it('navigates to /login on 401 and throws ApiError', async () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    let caughtError: unknown;

    client.get('/protected').subscribe({ error: (e: unknown) => (caughtError = e) });

    httpMock
      .expectOne('/api/v1/protected')
      .flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(caughtError).toBeInstanceOf(ApiError);
    expect((caughtError as ApiError).isUnauthorized).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], expect.objectContaining({}));
  });

  // ── 403 — ApiError thrown, NO navigation ──────────────────────────────

  it('throws ApiError on 403 without navigating', () => {
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    let caughtError: unknown;

    client.get('/admin').subscribe({ error: (e: unknown) => (caughtError = e) });

    httpMock
      .expectOne('/api/v1/admin')
      .flush({}, { status: 403, statusText: 'Forbidden' });

    expect(caughtError).toBeInstanceOf(ApiError);
    expect((caughtError as ApiError).isForbidden).toBe(true);
    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
