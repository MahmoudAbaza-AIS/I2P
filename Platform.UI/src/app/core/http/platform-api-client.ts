/**
 * PlatformApiClient — Injectable HTTP facade for the Platform API.
 *
 * Sprint-1 security note (ADR-06):
 *   The SPA holds OIDC access tokens in browser sessionStorage.
 *   Server-side token holding (BFF pattern) is deferred to I2P-162.
 *   This client will be migrated to call the BFF when it lands.
 *
 * Features
 * ─────────
 *  • Automatic base URL from RUNTIME_CONFIG.apiBaseUrl
 *  • Request timeout — first value within 15 s (configurable)
 *  • Retry × 2 at 300 ms — only for network (status 0) and 5xx errors;
 *    4xx errors are never retried
 *  • Parses HttpErrorResponse → ApiError and injects X-Correlation-ID
 *  • 401 → stores returnUrl in sessionStorage, navigates to /login
 *  • 403 → throws ApiError(403); page-level code decides whether to show
 *    UnauthorizedStateComponent or fall back (e.g. platform-health page)
 *
 * Usage
 * ─────
 *  Inject PlatformApiClient wherever you need authenticated API calls.
 *  IntegrationApiService will migrate to this client once the generated
 *  OpenAPI layer is in place (npm run api:generate).
 */
import { Injectable, inject } from '@angular/core';
import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
  HttpParams,
  HttpResponse,
} from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, throwError, timer } from 'rxjs';
import { catchError, map, retry, timeout } from 'rxjs/operators';
import { RUNTIME_CONFIG } from '../config/runtime-config.loader';
import { ApiError, parseApiError } from './api-error';

/** Default request timeout in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 15_000;
/** Retry budget (original attempt + this many re-attempts). */
export const DEFAULT_RETRY_COUNT = 2;
/** Wait between retries. */
export const DEFAULT_RETRY_DELAY_MS = 300;

export interface ApiRequestOptions {
  params?: HttpParams | Record<string, string | number | boolean>;
  headers?: HttpHeaders | Record<string, string>;
  /** Override per-request timeout; defaults to DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number;
}

@Injectable({ providedIn: 'root' })
export class PlatformApiClient {
  private readonly http = inject(HttpClient);
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly router = inject(Router);

  private get baseUrl(): string {
    return this.config.apiBaseUrl;
  }

  /** GET {apiBaseUrl}{path} */
  get<T>(path: string, options: ApiRequestOptions = {}): Observable<T> {
    return this.request<T>('GET', path, undefined, options);
  }

  /** POST {apiBaseUrl}{path} */
  post<T>(path: string, body: unknown, options: ApiRequestOptions = {}): Observable<T> {
    return this.request<T>('POST', path, body, options);
  }

  /** PUT {apiBaseUrl}{path} */
  put<T>(path: string, body: unknown, options: ApiRequestOptions = {}): Observable<T> {
    return this.request<T>('PUT', path, body, options);
  }

  /** DELETE {apiBaseUrl}{path} */
  delete<T>(path: string, options: ApiRequestOptions = {}): Observable<T> {
    return this.request<T>('DELETE', path, undefined, options);
  }

  // ── internals ──────────────────────────────────────────────────────────

  private request<T>(
    method: string,
    path: string,
    body: unknown,
    options: ApiRequestOptions,
  ): Observable<T> {
    const url = `${this.baseUrl}${path}`;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    return this.http
      .request<T>(method, url, {
        body,
        // Cast: HttpClient accepts both HttpParams and Record shapes at runtime
        params: options.params as HttpParams | undefined,
        headers: options.headers as HttpHeaders | undefined,
        observe: 'response',
      })
      .pipe(
        // Fail fast: abort if no response arrives within timeoutMs
        timeout({ first: timeoutMs }),

        // Selective retry: 5xx / network only
        retry({
          count: DEFAULT_RETRY_COUNT,
          delay: (err: unknown) => {
            if (err instanceof HttpErrorResponse && err.status >= 400 && err.status < 500) {
              // Client error — do not retry
              return throwError(() => err);
            }
            // Network error (status 0), 5xx, or TimeoutError → retry after delay
            return timer(DEFAULT_RETRY_DELAY_MS);
          },
        }),

        // Unwrap body from HttpResponse<T>
        map((res: HttpResponse<T>) => res.body as T),

        catchError((err: unknown) => this.handleError(err)),
      );
  }

  private handleError(err: unknown): Observable<never> {
    if (err instanceof HttpErrorResponse) {
      const correlationId = err.headers?.get('X-Correlation-ID') ?? undefined;
      const apiError = parseApiError(err.status, err.error, correlationId);

      if (err.status === 401) {
        // Preserve current URL so the login page can send the user back
        const returnUrl = this.router.url;
        sessionStorage.setItem('auth.returnUrl', returnUrl);
        void this.router.navigate(['/login'], { queryParams: { returnUrl } });
      }
      // 403: throw ApiError — pages show unauthorized UI, or platform-health falls back
      // to overall-only (I2P-16). Do not hard-navigate here.

      return throwError(() => apiError);
    }

    // TimeoutError, network/CORS, or unexpected — propagate as-is
    return throwError(() => err);
  }
}
