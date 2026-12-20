import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Observable, catchError, map, throwError } from 'rxjs';
import { PlatformApiClient } from '../../../core/http/platform-api-client';
import { parseApiError } from '../../../core/http/api-error';
import { RUNTIME_CONFIG } from '../../../core/config/runtime-config.loader';
import {
  ApiConnectorDetailDto,
  ApiConnectorListItemDto,
  ConnectorActionName,
  ConnectorActionResultDto,
  ConnectorActionSource,
  ConfiguredConnectorDetailDto,
  ConfiguredConnectorIdDto,
  ConfiguredConnectorListItemDto,
  ConnectorTypeDto,
  CreateConfiguredConnectorRequest,
  CreateHttpApiConnectorDraftRequest,
  ExchangeHistoryItemDto,
  ExchangesQuery,
  HttpApiConnectorDetailDto,
  HttpApiConnectorIdDto,
  HttpApiConnectorListItemDto,
  HttpApiConnectorMappingPreviewDto,
  HttpApiConnectorTestResultDto,
  ImportApiConnectorResultDto,
  IntegrationHealthDto,
  LivenessDto,
  PagedResultDto,
  PlatformHealthDto,
  UpdateHttpApiConnectorDraftRequest,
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
  private readonly config = inject(RUNTIME_CONFIG);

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
   * GET /api/v1/platform/connectors/api?page=&pageSize=
   *
   * Paginated API connector catalog metadata (no raw OpenAPI content).
   * Requires Platform.Connectors.Read (Integration.Reader+).
   */
  listApiConnectors(
    page = 1,
    pageSize = 50
  ): Observable<PagedResultDto<ApiConnectorListItemDto>> {
    return this.api.get<PagedResultDto<ApiConnectorListItemDto>>(
      '/platform/connectors/api',
      { params: { page, pageSize } }
    );
  }

  /**
   * GET /api/v1/platform/connectors/api/{id}
   *
   * Connector metadata + operation inventory (no raw OpenAPI content).
   */
  getApiConnector(id: string): Observable<ApiConnectorDetailDto> {
    return this.api.get<ApiConnectorDetailDto>(`/platform/connectors/api/${id}`);
  }

  /**
   * POST /api/v1/platform/connectors/api (multipart: label + file)
   *
   * Import an OpenAPI 3.0/3.1 JSON or YAML definition.
   * Requires Platform.Connectors.Manage (Integration.Admin / Administrator).
   * Remove real credentials before uploading.
   */
  importApiConnector(
    label: string,
    file: File
  ): Observable<ImportApiConnectorResultDto> {
    const form = new FormData();
    form.append('label', label);
    form.append('file', file, file.name);

    const url = `${this.config.apiBaseUrl}/platform/connectors/api`;
    return this.http
      .post<ImportApiConnectorResultDto>(url, form, {
        observe: 'response',
        // Let the browser set multipart boundary; do not force JSON Content-Type.
        headers: new HttpHeaders(),
      })
      .pipe(
        map((res: HttpResponse<ImportApiConnectorResultDto>) => {
          if (!res.body) {
            throw new Error('Import succeeded but the response body was empty.');
          }
          return res.body;
        }),
        catchError((err: unknown) => {
          if (err instanceof HttpErrorResponse) {
            const correlationId =
              err.headers.get('X-Correlation-ID') ?? undefined;
            return throwError(() =>
              parseApiError(err.status, err.error, correlationId)
            );
          }
          return throwError(() => err);
        })
      );
  }

  /** GET /api/v1/platform/connectors/types — Connector Catalog types. */
  listConnectorTypes(): Observable<ConnectorTypeDto[]> {
    return this.api.get<ConnectorTypeDto[]>('/platform/connectors/types');
  }

  /** GET /api/v1/platform/connectors/instances — configured connector instances. */
  listConfiguredConnectors(): Observable<ConfiguredConnectorListItemDto[]> {
    return this.api.get<ConfiguredConnectorListItemDto[]>('/platform/connectors/instances');
  }

  getConfiguredConnector(id: string): Observable<ConfiguredConnectorDetailDto> {
    return this.api.get<ConfiguredConnectorDetailDto>(
      `/platform/connectors/instances/${id}`
    );
  }

  createConfiguredConnector(
    body: CreateConfiguredConnectorRequest
  ): Observable<ConfiguredConnectorIdDto> {
    return this.api.post<ConfiguredConnectorIdDto>(
      '/platform/connectors/instances',
      body
    );
  }

  /** POST /api/v1/platform/connectors/actions/{source}/{id}/{action} — Test, Start, or Stop. */
  runConnectorAction(
    source: ConnectorActionSource,
    id: string,
    action: ConnectorActionName
  ): Observable<ConnectorActionResultDto> {
    return this.api.post<ConnectorActionResultDto>(
      `/platform/connectors/actions/${source}/${id}/${action}`,
      {}
    );
  }

  /**
   * GET /api/v1/platform/connectors/http-api-instances
   * Runnable instances (metadata only). Browser never calls customer destinations.
   */
  listHttpApiConnectors(
    page = 1,
    pageSize = 50
  ): Observable<PagedResultDto<HttpApiConnectorListItemDto>> {
    return this.api.get<PagedResultDto<HttpApiConnectorListItemDto>>(
      '/platform/connectors/http-api-instances',
      { params: { page, pageSize } }
    );
  }

  getHttpApiConnector(id: string): Observable<HttpApiConnectorDetailDto> {
    return this.api.get<HttpApiConnectorDetailDto>(
      `/platform/connectors/http-api-instances/${id}`
    );
  }

  createHttpApiConnectorDraft(
    body: CreateHttpApiConnectorDraftRequest
  ): Observable<HttpApiConnectorIdDto> {
    return this.api.post<HttpApiConnectorIdDto>(
      '/platform/connectors/http-api-instances',
      body
    );
  }

  updateHttpApiConnectorDraft(
    id: string,
    body: UpdateHttpApiConnectorDraftRequest
  ): Observable<void> {
    return this.api.put<void>(
      `/platform/connectors/http-api-instances/${id}`,
      body
    );
  }

  requestHttpApiConnectorApproval(id: string): Observable<void> {
    return this.api.post<void>(
      `/platform/connectors/http-api-instances/${id}/request-approval`,
      {}
    );
  }

  approveHttpApiConnector(id: string): Observable<void> {
    return this.api.post<void>(
      `/platform/connectors/http-api-instances/${id}/approve`,
      {}
    );
  }

  rejectHttpApiConnector(id: string): Observable<void> {
    return this.api.post<void>(
      `/platform/connectors/http-api-instances/${id}/reject`,
      {}
    );
  }

  /** Server-side test only — never invoke the customer URL from the browser. */
  testHttpApiConnector(id: string): Observable<HttpApiConnectorTestResultDto> {
    return this.api.post<HttpApiConnectorTestResultDto>(
      `/platform/connectors/http-api-instances/${id}/test`,
      {}
    );
  }

  getHttpApiConnectorMappingPreview(
    id: string
  ): Observable<HttpApiConnectorMappingPreviewDto> {
    return this.api.get<HttpApiConnectorMappingPreviewDto>(
      `/platform/connectors/http-api-instances/${id}/mapping-preview`
    );
  }

  activateHttpApiConnector(id: string): Observable<void> {
    return this.api.post<void>(
      `/platform/connectors/http-api-instances/${id}/activate`,
      {}
    );
  }

  deactivateHttpApiConnector(id: string): Observable<void> {
    return this.api.post<void>(
      `/platform/connectors/http-api-instances/${id}/deactivate`,
      {}
    );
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
