/**
 * Typed models matching the verified backend contracts for the
 * Integration (I2P) API slice.
 *
 * These are hand-written to match the DTOs exactly as documented.
 * Once `npm run api:generate` produces code under src/app/generated/api,
 * update IntegrationApiService to use the generated client and
 * keep these types as fallback or remove them.
 *
 * Contracts source: Platform.API — Integration controller v1
 */

/** GET /api/v1/integration/health */
export interface IntegrationHealthDto {
  /** Name of the integration connector. */
  connector: string;
  /** Whether the connector is currently healthy. */
  isHealthy: boolean;
  /** Human-readable status string (e.g. "Healthy", "Degraded", "Unhealthy"). */
  status: string;
  /** UTC timestamp when the health check was last run (ISO-8601 DateTimeOffset). */
  checkedAtUtc: string;
  /** Optional detail message (may be null). */
  detail?: string | null;
}

/** GET /api/v1/integration/sync/exchanges */
export interface ExchangeHistoryItemDto {
  /** Exchange record GUID. */
  id: string;
  /** ID of the endpoint that received the exchange. */
  endpointId: string;
  /** External system's identifier for this exchange. */
  externalId: string;
  /** Name of the source system that sent the data. */
  sourceSystem: string;
  /** Data quality indicator (e.g. "Good", "Bad", "Uncertain"). */
  quality: string;
  /** UTC timestamp from the source system (ISO-8601). */
  sourceTimestampUtc: string;
  /** UTC timestamp when the backend received the exchange (ISO-8601). */
  receivedAtUtc: string;
}

/** Generic paged result wrapper. */
export interface PagedResultDto<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

/** Query parameters for the exchanges endpoint. */
export interface ExchangesQuery {
  page: number;
  pageSize: number;
}

// ── Platform health ──────────────────────────────────────────────────────────

/** GET /api/v1/platform/health — individual component entry */
export interface PlatformHealthComponentDto {
  /** Component name as returned by the backend (e.g. "Database", "KpiService"). */
  name: string;
  /** Health status string: "Healthy" | "Degraded" | "Unhealthy" | "NotAvailable". */
  status: string;
  /** Optional human-readable detail (may be null). */
  detail?: string | null;
}

/** GET /api/v1/platform/health — top-level response */
export interface PlatformHealthDto {
  /** Overall platform health: "Healthy" | "Degraded" | "Unhealthy". */
  status: string;
  /** UTC timestamp when the check was performed (ISO-8601). */
  checkedAtUtc: string;
  /** Per-component breakdown. */
  components: PlatformHealthComponentDto[];
}

/** GET /health/live — anonymous liveness probe response */
export interface LivenessDto {
  status: string;
}

// ── API Connectors (platform catalog) ────────────────────────────────────────

/** GET /api/v1/platform/connectors/api — list item (metadata only) */
export interface ApiConnectorListItemDto {
  id: string;
  label: string;
  openApiVersion: string;
  operationCount: number;
  createdAtUtc: string;
  state?: string;
}

export type ConnectorActionName = 'test' | 'start' | 'stop';
export type ConnectorActionSource = 'configured' | 'http-api' | 'catalog';

export interface ConnectorActionResultDto {
  id: string;
  source: ConnectorActionSource;
  action: ConnectorActionName;
  succeeded: boolean;
  state: string;
  code: string;
  message: string;
}

/** GET /api/v1/platform/connectors/api/{id} — detail (operations, no raw content) */
export interface ApiConnectorDetailDto {
  id: string;
  label: string;
  fileName: string;
  format: string;
  openApiVersion: string;
  operationCount: number;
  createdAtUtc: string;
  createdBy: string;
  operations: ApiOperationDto[];
}

export interface ApiOperationDto {
  method: string;
  path: string;
  operationId?: string | null;
  summary?: string | null;
  queryParameters: ApiQueryParameterDto[];
}

export interface ApiQueryParameterDto {
  name: string;
  required: boolean;
}

/** POST /api/v1/platform/connectors/api — 201 body */
export interface ImportApiConnectorResultDto {
  id: string;
}

// ── Connector catalog and configured instances ───────────────────────────────

export interface ConnectorTypeDto {
  type: string;
  displayName: string;
  category: string;
  productionDriver: boolean;
  readSupported: boolean;
  writeSupported: boolean;
  configurable: boolean;
}

export interface ConfiguredConnectorListItemDto {
  id: string;
  instanceId: string;
  label: string;
  type: string;
  typeDisplayName: string;
  state: string;
  driver: string;
  readSupported: boolean;
  writeSupported: boolean;
  createdAtUtc: string;
}

export interface ConfiguredConnectorDetailDto {
  id: string;
  instanceId: string;
  label: string;
  type: string;
  typeDisplayName: string;
  state: string;
  parameters: string;
  parametersFormat: string;
  createdAtUtc: string;
  createdBy: string;
}

export interface CreateConfiguredConnectorRequest {
  instanceId: string;
  label: string;
  type: string;
  parameters: string;
  parametersFormat?: string | null;
}

export interface ConfiguredConnectorIdDto {
  id: string;
  instanceId: string;
}

// ── HTTP API connector instances (runnable) ──────────────────────────────────

export interface HttpApiConnectorListItemDto {
  id: string;
  name: string;
  status: string;
  sourceKind: string;
  httpMethod: string;
  destinationHost: string;
  networkPathKind: string;
  authScheme: string;
  lastTestSucceeded: boolean;
  createdAtUtc: string;
  updatedAtUtc?: string | null;
}

export interface HttpApiQueryParameterDto {
  name: string;
  valueSource: string;
  valueOrSecretRef: string;
  required: boolean;
}

export interface HttpApiConnectorDetailDto {
  id: string;
  tenantId: string;
  name: string;
  status: string;
  sourceKind: string;
  apiConnectorId?: string | null;
  operationMethod: string;
  operationPath: string;
  destinationUrl: string;
  httpMethod: string;
  queryParameters: HttpApiQueryParameterDto[];
  authScheme: string;
  credentialSecretReference?: string | null;
  apiKeyHeaderName?: string | null;
  tokenEndpointUrl?: string | null;
  networkPathKind: string;
  provisionedRouteId?: string | null;
  hasValidApproval: boolean;
  approvedAtUtc?: string | null;
  approvedBy?: string | null;
  lastTestedAtUtc?: string | null;
  lastTestStatusCode?: number | null;
  lastTestContentType?: string | null;
  lastTestMappingOutline?: string | null;
  lastTestSucceeded: boolean;
  createdAtUtc: string;
  createdBy: string;
  updatedAtUtc?: string | null;
}

export interface CreateHttpApiConnectorDraftRequest {
  name: string;
  sourceKind: string;
  apiConnectorId?: string | null;
  operationMethod: string;
  operationPath: string;
  destinationUrl: string;
  queryParameters?: HttpApiQueryParameterDto[] | null;
  authScheme: string;
  credentialSecretReference?: string | null;
  apiKeyHeaderName?: string | null;
  tokenEndpointUrl?: string | null;
  networkPathKind: string;
  provisionedRouteId?: string | null;
}

export interface UpdateHttpApiConnectorDraftRequest {
  name: string;
  operationMethod: string;
  operationPath: string;
  destinationUrl: string;
  queryParameters?: HttpApiQueryParameterDto[] | null;
  authScheme: string;
  credentialSecretReference?: string | null;
  apiKeyHeaderName?: string | null;
  tokenEndpointUrl?: string | null;
  networkPathKind: string;
  provisionedRouteId?: string | null;
}

export interface HttpApiConnectorIdDto {
  id: string;
}

export interface HttpApiConnectorTestResultDto {
  id: string;
  statusCode: number;
  contentType?: string | null;
  responseBytes: number;
  mappingOutline?: string | null;
  succeeded: boolean;
  message?: string | null;
}

export interface HttpApiConnectorMappingPreviewDto {
  id: string;
  lastTestedAtUtc?: string | null;
  statusCode?: number | null;
  contentType?: string | null;
  mappingOutline?: string | null;
  lastTestSucceeded: boolean;
}
