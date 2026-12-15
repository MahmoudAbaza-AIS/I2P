import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, throwError } from 'rxjs';
import { PlatformApiClient } from '../../../core/http/platform-api-client';
import { parseApiError } from '../../../core/http/api-error';
import {
  ExchangeHistoryItemDto,
  ExchangesQuery,
  IntegrationHealthDto,
  LivenessDto,
  PagedResultDto,
  PlatformHealthDto,
} from './integration.models';

/**
 * IntegrationApiService
 *
 * Hand-written HTTP facade for the Integration (I2P) backend slice.
 * Versioned Platform API calls go through PlatformApiClient (I2P-14):
 * timeout, retry (5xx/network only), Problem Details parsing, correlation ID,
 * and 401 → /login.
 *
 * Anonymous probes (/health/live, /health/ready) stay on HttpClient with absolute
 * paths so they are not prefixed with /api/v1.
 *
 * Required role: Integration.Reader (or Operator / Admin)
 */
@Injectable({ providedIn: 'root' })
export class IntegrationApiService {
  private readonly api = inject(PlatformApiClient);
  private readonly http = inject(HttpClient);

  /**
   * GET /api/v1/integration/health
   *
   * Returns the health status of all registered integration connectors.
   */
  getHealth(): Observable<IntegrationHealthDto[]> {
    return this.api.get<IntegrationHealthDto[]>('/integration/health');
  }

  /**
   * GET /api/v1/integration/sync/exchanges?page={page}&pageSize={pageSize}
   *
   * Returns a paginated list of exchange history records.
   */
  getExchanges(query: ExchangesQuery): Observable<PagedResultDto<ExchangeHistoryItemDto>> {
    return this.api.get<PagedResultDto<ExchangeHistoryItemDto>>(
      '/integration/sync/exchanges',
      {
        params: {
          page: query.page,
          pageSize: query.pageSize,
        },
      }
    );
  }

  /**
   * GET /api/v1/platform/health
   *
   * Returns the overall platform health plus per-component status.
   * Requires Platform.Health.Read (Integration.Reader+).
   * Returns 403 when the caller lacks this permission.
   */
  getPlatformHealth(): Observable<PlatformHealthDto> {
    return this.api.get<PlatformHealthDto>('/platform/health');
  }

  /**
   * GET /health/live
   *
   * Anonymous liveness probe — available without authentication.
   * Uses an absolute path so it is NOT prefixed with apiBaseUrl (/api/v1).
   */
  getOverallLiveness(): Observable<LivenessDto> {
    return this.http
      .get<LivenessDto>('/health/live')
      .pipe(catchError(this.handleProbeError));
  }

  /**
   * GET /health/ready
   *
   * Anonymous readiness probe — available without authentication.
   * Uses an absolute path so it is NOT prefixed with apiBaseUrl (/api/v1).
   */
  getReadiness(): Observable<unknown> {
    return this.http
      .get<unknown>('/health/ready')
      .pipe(catchError(this.handleProbeError));
  }

  private handleProbeError(err: unknown): Observable<never> {
    if (err instanceof HttpErrorResponse) {
      const correlationId =
        err.headers.get('X-Correlation-ID') ?? undefined;
      return throwError(() => parseApiError(err.status, err.error, correlationId));
    }
    return throwError(() => err);
  }
}
