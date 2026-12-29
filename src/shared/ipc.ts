import type {
  AuthConfig,
  ComponentTemplateInfo,
  DataStreamInfo,
  IlmIndexStatus,
  IlmPolicyInfo,
  IndexTemplateInfo,
  ClusterFlavor,
  ClusterInfo,
  ClusterSettings,
  IndexDetail,
  IndexInfo,
  Overview,
  SearchResults,
  ShardInfo,
  SnapshotInfo,
  SnapshotRepository,
  StoredConnection,
  BulkResult,
  MsearchResults,
  KafkaMessagesCursor,
  KafkaMessagesResult,
  KafkaSearchProgress,
  KafkaSearchResult,
  KafkaTopicInfo,
  StoredKafkaConnection,
  KafkaPartitionInfo,
  KafkaConsumerGroupInfo,
  KafkaProduceHistoryEntry,
  KafkaProduceHistoryInput,
  RedisClusterNodeInfo,
  RedisConnectionInput,
  RedisKeyDetail,
  RedisKeyPage,
  RedisKeySaveInput,
  RedisServerInfo,
  StoredRedisConnection,
} from './types'
import type { KafkaConnectionInput } from './types'
import type {
  HttpKeyValue,
  HttpRequestDef,
  HttpResponseData,
  PostmanCollection,
  PostmanEnvironment,
} from './postman'
import type { PostmanDataset } from './postmanDatasets'
import type {
  MockServerRequestLog,
  MockServerStartInput,
  MockServerStatus,
} from './mockServer'

/**
 * Single source of truth for the IPC surface: channel names + the typed API
 * exposed to the renderer through the preload bridge.
 */

export const IPC = {
  RequestCancel: 'request:cancel',
  RedisSelectDb: 'redis:select-db',
  RedisKeyTtlSet: 'redis:key-ttl-set',
  RedisKeyRename: 'redis:key-rename',
  RedisClusterNodes: 'redis:cluster-nodes',
  ConnectionsList: 'connections:list',
  ConnectionsSave: 'connections:save',
  ConnectionsDelete: 'connections:delete',
  ConnectionsTest: 'connections:test',
  ClusterOverview: 'cluster:overview',
  ClusterIndices: 'cluster:indices',
  ClusterIndexDetail: 'cluster:index-detail',
  ClusterSearch: 'cluster:search',
  ClusterExplain: 'cluster:explain',
  ClusterIndexDelete: 'cluster:index-delete',
  ClusterIndexClear: 'cluster:index-clear',
  ClusterDocumentDelete: 'cluster:document-delete',
  ClusterDocumentGet: 'cluster:document-get',
  ClusterDocumentSave: 'cluster:document-save',
  ClusterDocumentCreate: 'cluster:document-create',
  ClusterBulk: 'cluster:bulk',
  ClusterExport: 'cluster:export',
  ClusterIndexOpen: 'cluster:index-open',
  ClusterIndexClose: 'cluster:index-close',
  ClusterAliasAdd: 'cluster:alias-add',
  ClusterAliasRemove: 'cluster:alias-remove',
  ClusterReindex: 'cluster:reindex',
  ClusterShards: 'cluster:shards',
  ClusterSnapshots: 'cluster:snapshots',
  ClusterRepositories: 'cluster:repositories',
  ClusterSnapshotCreate: 'cluster:snapshot-create',
  ClusterSnapshotDelete: 'cluster:snapshot-delete',
  ClusterSnapshotRestore: 'cluster:snapshot-restore',
  ClusterAllocationExplain: 'cluster:allocation-explain',
  ClusterReroute: 'cluster:reroute',
  ClusterSettingsGet: 'cluster:settings-get',
  ClusterSettingsUpdate: 'cluster:settings-update',
  ClusterIndexTemplates: 'cluster:index-templates',
  ClusterComponentTemplates: 'cluster:component-templates',
  ClusterIndexTemplateSave: 'cluster:index-template-save',
  ClusterIndexTemplateDelete: 'cluster:index-template-delete',
  ClusterComponentTemplateSave: 'cluster:component-template-save',
  ClusterComponentTemplateDelete: 'cluster:component-template-delete',
  ClusterSimulateIndexTemplate: 'cluster:simulate-index-template',
  ClusterCreateIndexFromTemplate: 'cluster:create-index-from-template',
  ClusterIlmPolicies: 'cluster:ilm-policies',
  ClusterIlmExplain: 'cluster:ilm-explain',
  ClusterDataStreams: 'cluster:data-streams',
  ClusterMsearch: 'cluster:msearch',
  KafkaConnectionsList: 'kafka:connections-list',
  KafkaConnectionsSave: 'kafka:connections-save',
  KafkaConnectionsDelete: 'kafka:connections-delete',
  KafkaConnectionsTest: 'kafka:connections-test',
  KafkaTopics: 'kafka:topics',
  KafkaTopicCreate: 'kafka:topic-create',
  KafkaTopicDelete: 'kafka:topic-delete',
  KafkaTopicPartitions: 'kafka:topic-partitions',
  KafkaConsumerGroups: 'kafka:consumer-groups',
  KafkaMessages: 'kafka:messages',
  KafkaSearch: 'kafka:search',
  KafkaSearchProgress: 'kafka:search-progress',
  KafkaMessageProduce: 'kafka:message-produce',
  KafkaBatchProduce: 'kafka:batch-produce',
  KafkaProduceHistoryList: 'kafka:produce-history-list',
  KafkaProduceHistoryRecord: 'kafka:produce-history-record',
  KafkaProduceHistoryDelete: 'kafka:produce-history-delete',
  KafkaProduceHistoryClear: 'kafka:produce-history-clear',
  KafkaThriftContractOpen: 'kafka:thrift-contract-open',
  KafkaThriftParse: 'kafka:thrift-parse',
  KafkaThriftDecode: 'kafka:thrift-decode',
  KafkaAvroContractOpen: 'kafka:avro-contract-open',
  KafkaAvroParse: 'kafka:avro-parse',
  KafkaAvroDecode: 'kafka:avro-decode',
  KafkaProtobufContractOpen: 'kafka:protobuf-contract-open',
  KafkaProtobufParse: 'kafka:protobuf-parse',
  KafkaProtobufDecode: 'kafka:protobuf-decode',
  RedisConnectionsList: 'redis:connections-list',
  RedisConnectionsSave: 'redis:connections-save',
  RedisConnectionsDelete: 'redis:connections-delete',
  RedisConnectionsTest: 'redis:connections-test',
  RedisKeysScan: 'redis:keys-scan',
  RedisKeyGet: 'redis:key-get',
  RedisKeySave: 'redis:key-save',
  RedisKeyDelete: 'redis:key-delete',
  RedisCommand: 'redis:command',
  RedisServerInfo: 'redis:server-info',
  ConnectionsExport: 'connections:export',
  ConnectionsImport: 'connections:import',
  KafkaConnectionsExport: 'kafka:connections-export',
  KafkaConnectionsImport: 'kafka:connections-import',
  RedisConnectionsExport: 'redis:connections-export',
  RedisConnectionsImport: 'redis:connections-import',
  AllConnectionsExport: 'connections:all-export',
  AllConnectionsImport: 'connections:all-import',
  BookmarksList: 'bookmarks:list',
  BookmarksSave: 'bookmarks:save',
  PostmanCollectionsList: 'postman:collections-list',
  PostmanCollectionSave: 'postman:collection-save',
  PostmanCollectionDelete: 'postman:collection-delete',
  PostmanCollectionsImport: 'postman:collections-import',
  PostmanCollectionsImportJson: 'postman:collections-import-json',
  PostmanCollectionExport: 'postman:collection-export',
  PostmanGlobalsGet: 'postman:globals-get',
  PostmanGlobalsSave: 'postman:globals-save',
  PostmanEnvironmentsGet: 'postman:environments-get',
  PostmanEnvironmentsSave: 'postman:environments-save',
  PostmanActiveEnvironmentGet: 'postman:active-environment-get',
  PostmanActiveEnvironmentSave: 'postman:active-environment-save',
  PostmanDatasetsGet: 'postman:datasets-get',
  PostmanDatasetsSave: 'postman:datasets-save',
  PostmanDatasetsImport: 'postman:datasets-import',
  PostmanDatasetExport: 'postman:dataset-export',
  PostmanRequestSend: 'postman:request-send',
  PostmanCopyText: 'postman:copy-text',
  PostmanCurlSave: 'postman:curl-save',
  PostmanResponseBodySave: 'postman:response-body-save',
  PostmanCodeSave: 'postman:code-save',
  PostmanMockServerStart: 'postman:mock-server:start',
  PostmanMockServerStop: 'postman:mock-server:stop',
  PostmanMockServerStatus: 'postman:mock-server:status',
  PostmanMockServerLogs: 'postman:mock-server:logs',
  PostmanMockServerLogsClear: 'postman:mock-server:logs-clear',
  WebSocketConnect: 'websocket:connect',
  WebSocketSend: 'websocket:send',
  WebSocketClose: 'websocket:close',
  WebSocketEvent: 'websocket:event',
  AppCheckUpdate: 'app:check-update',
  AppOpenExternal: 'app:open-external',
  AppSetTitleBarTheme: 'app:set-title-bar-theme',
} as const

/** Payload shape for creating or updating a connection. */
export interface SaveConnectionInput {
  id?: string
  name: string
  url: string
  flavor: ClusterFlavor
  auth: AuthConfig
  tlsVerify: boolean
  timeoutMs: number
}

/** One CSV/JSON data file chosen in the dataset import dialog. */
export interface PostmanDatasetImportFile {
  /** File name without extension; used as the dataset name. */
  name: string
  text: string
}

export interface SearchInput {
  index: string
  body: Record<string, unknown> | null
}

/** Payload for the _explain API: score explanation for one document. */
export interface ExplainInput {
  index: string
  docId: string
  body: Record<string, unknown> | null
}

/** CSV export options: explicit column selection and flattening. */
export interface ExportOptions {
  /** null/undefined — all discovered columns. */
  columns?: string[] | null
  /** Flatten nested _source into dotted keys (a.b.c). */
  flatten?: boolean
}

/** Payload for a _bulk import. */
export interface BulkInput {
  /** Default index in the _bulk path; action lines may override with _index. */
  index: string | null
  /** NDJSON: action/source line pairs. */
  ndjson: string
}

/** Payload for a _msearch multi-search. */
export interface MsearchInput {
  /** Optional index prefix for the _msearch path; null = /_msearch. */
  index: string | null
  /** NDJSON: alternating header/action lines. */
  ndjson: string
}

interface KafkaMessagesBaseInput {
  topic: string
  limit: number
  /** Page cursor from a previous result; omit or null for the first page. */
  cursor?: KafkaMessagesCursor | null
}

export type KafkaMessagesInput =
  | (KafkaMessagesBaseInput & { mode: 'beginning' | 'end' })
  | (KafkaMessagesBaseInput & { mode: 'offset'; partition: number; offset: string })

/** Message filter language for a Kafka history search. */
export type KafkaSearchMode = 'text' | 'cel'

export interface KafkaSearchInput extends KafkaMessagesBaseInput {
  /** Plain text needle, or a CEL expression when `mode` is "cel". */
  query: string
  mode?: KafkaSearchMode
  /** Inclusive lower bound on message timestamp (epoch ms); null/undefined ignores it. */
  startTime?: number | null
  /** Inclusive upper bound on message timestamp (epoch ms); null/undefined ignores it. */
  endTime?: number | null
}

export interface KafkaSearchProgressEvent extends KafkaSearchProgress {
  requestId: string
}

export interface KafkaTopicCreateInput {
  topic: string
  numPartitions: number
  replicationFactor: number
}

export interface KafkaMessageProduceInput {
  topic: string
  key: string | null
  value: string
  format?: 'raw' | 'json' | 'base64' | 'hex' | 'thrift' | 'avro' | 'protobuf'
  thrift?: { idl: string; structName: string; protocol?: 'binary' | 'compact' }
  avro?: { schema: string }
  protobuf?: { proto: string; messageName: string }
  headers?: Record<string, string>
}

export interface KafkaBatchProduceInput {
  topic: string
  key: string | null
  value: string
  format?: 'raw' | 'json' | 'base64' | 'hex' | 'thrift' | 'avro' | 'protobuf'
  thrift?: { idl: string; structName: string; protocol?: 'binary' | 'compact' }
  avro?: { schema: string }
  protobuf?: { proto: string; messageName: string }
  count: number
  threads: number
  batchSize: number
  headers?: Record<string, string>
}

export interface RedisKeysScanInput {
  pattern: string
  cursor: string
  count: number
}

/** Payload for creating a snapshot in a repository. */
export interface SnapshotCreateInput {
  repository: string
  snapshot: string
  /** Empty array = all indices (cluster default). */
  indices: string[]
  /** Extra options merged into the request body (ignore_unavailable, ...). */
  body: Record<string, unknown> | null
}

export interface SnapshotRestoreInput {
  repository: string
  snapshot: string
  /** Full restore body (indices, rename_pattern, include_global_state, ...). */
  body: Record<string, unknown> | null
}

/** Target shard for /_cluster/allocation/explain; nulls = let the cluster pick. */
export interface AllocationExplainInput {
  index: string | null
  shard: number | null
  primary: boolean | null
}

/** Manual reroute commands (allocate / move / cancel / ...). */
export interface RerouteInput {
  commands: Record<string, unknown>[]
}

/** Cluster settings update; null sections are not sent. */
export interface SettingsUpdateInput {
  persistent: Record<string, unknown> | null
  transient: Record<string, unknown> | null
}

/**
 * AbortSignal does not survive structured clone over IPC, so the renderer
 * passes an opaque requestId with cancellable calls and can cancel it later
 * through the request:cancel channel.
 */
export interface CancelInput {
  requestId: string
}

/** Streaming events emitted by a live WebSocket connection in the main process. */
export type WebSocketEvent =
  | { id: string; type: 'open' }
  | { id: string; type: 'message'; data: string; binary: boolean }
  | { id: string; type: 'close'; code: number; reason: string }
  | { id: string; type: 'error'; message: string }

export interface WebSocketConnectInput {
  id: string
  url: string
  /** Enabled header pairs; blank keys are ignored by the main process. */
  headers: HttpKeyValue[]
  verifyTls: boolean
}

export type AppTheme = 'dark' | 'light'

export interface AppCheckUpdateResult {
  updateAvailable: boolean
  currentVersion: string
  latestVersion: string | null
  releaseUrl: string | null
  releaseNotes: string | null
}

export interface ElectronApi {
  /** Cancel an in-flight cluster request started with the same requestId. */
  cancelRequest(requestId: string): void
  listConnections(): Promise<StoredConnection[]>
  saveConnection(input: SaveConnectionInput): Promise<StoredConnection>
  deleteConnection(id: string): Promise<void>
  /** Cheap liveness check: GET / and return the cluster identity. */
  testConnection(input: SaveConnectionInput): Promise<ClusterInfo>
  fetchOverview(connectionId: string, requestId?: string): Promise<Overview>
  fetchIndices(connectionId: string, requestId?: string): Promise<IndexInfo[]>
  fetchIndexDetail(connectionId: string, indexName: string, requestId?: string): Promise<IndexDetail>
  search(connectionId: string, input: SearchInput, requestId?: string): Promise<SearchResults>
  /** POST /{index}/_explain/{docId} — score explanation for one document. */
  explain(
    connectionId: string,
    input: ExplainInput,
    requestId?: string,
  ): Promise<Record<string, unknown>>
  deleteIndex(connectionId: string, indexName: string): Promise<void>
  clearIndex(connectionId: string, indexName: string): Promise<{ deleted: number; failures: unknown[] }>
  deleteDocument(connectionId: string, indexName: string, docId: string, routing?: string): Promise<void>
  getDocument(
    connectionId: string,
    indexName: string,
    docId: string,
    routing?: string,
    requestId?: string,
  ): Promise<Record<string, unknown>>
  /** PUT /{index}/_doc/{id} — full replace of the document source. */
  saveDocument(
    connectionId: string,
    indexName: string,
    docId: string,
    source: Record<string, unknown>,
    routing?: string,
  ): Promise<Record<string, unknown>>
  /** POST /{index}/_doc — create with a cluster-generated ID. */
  createDocument(
    connectionId: string,
    indexName: string,
    source: Record<string, unknown>,
    routing?: string,
  ): Promise<Record<string, unknown>>
  bulk(connectionId: string, input: BulkInput): Promise<BulkResult>
  /**
   * Scroll-export every page of a query to a file chosen in a native save
   * dialog. Resolves to the saved file path, or null when cancelled.
   */
  exportSearch(
    connectionId: string,
    input: SearchInput,
    format: 'csv' | 'json',
    options?: ExportOptions,
    requestId?: string,
  ): Promise<string | null>
  openIndex(connectionId: string, indexName: string): Promise<void>
  closeIndex(connectionId: string, indexName: string): Promise<void>
  addAlias(connectionId: string, indexName: string, alias: string): Promise<void>
  removeAlias(connectionId: string, indexName: string, alias: string): Promise<void>
  reindex(
    connectionId: string,
    source: string,
    dest: string,
    body: Record<string, unknown> | null,
  ): Promise<Record<string, unknown>>
  fetchShards(connectionId: string, requestId?: string): Promise<ShardInfo[]>
  fetchSnapshots(connectionId: string, requestId?: string): Promise<SnapshotInfo[]>
  fetchRepositories(connectionId: string, requestId?: string): Promise<SnapshotRepository[]>
  createSnapshot(
    connectionId: string,
    input: SnapshotCreateInput,
  ): Promise<Record<string, unknown>>
  deleteSnapshot(connectionId: string, repository: string, snapshot: string): Promise<void>
  restoreSnapshot(
    connectionId: string,
    input: SnapshotRestoreInput,
  ): Promise<Record<string, unknown>>
  /** POST /_cluster/allocation/explain — why a shard cannot be allocated. */
  allocationExplain(
    connectionId: string,
    input: AllocationExplainInput,
    requestId?: string,
  ): Promise<Record<string, unknown>>
  /** POST /_cluster/reroute — manual shard allocation commands. */
  reroute(connectionId: string, input: RerouteInput): Promise<Record<string, unknown>>
  fetchClusterSettings(connectionId: string, requestId?: string): Promise<ClusterSettings>
  updateClusterSettings(
    connectionId: string,
    input: SettingsUpdateInput,
  ): Promise<ClusterSettings>
  /** GET /_index_template (with legacy /_template fallback). */
  indexTemplates(connectionId: string, requestId?: string): Promise<IndexTemplateInfo[]>
  /** GET /_component_template. */
  componentTemplates(connectionId: string, requestId?: string): Promise<ComponentTemplateInfo[]>
  /** PUT /_index_template/{name} — create or replace an index template. */
  saveIndexTemplate(
    connectionId: string,
    name: string,
    body: Record<string, unknown>,
  ): Promise<void>
  /** DELETE /_index_template/{name}. */
  deleteIndexTemplate(connectionId: string, name: string): Promise<void>
  /** PUT /_component_template/{name} — create or replace a component template. */
  saveComponentTemplate(
    connectionId: string,
    name: string,
    body: Record<string, unknown>,
  ): Promise<void>
  /** DELETE /_component_template/{name}. */
  deleteComponentTemplate(connectionId: string, name: string): Promise<void>
  /**
   * POST /_index_template/{name}/_simulate_index/{index?} — preview the
   * settings/mappings/aliases a template would apply to a new index.
   */
  simulateIndexTemplate(
    connectionId: string,
    templateName: string,
    indexName?: string,
    requestId?: string,
  ): Promise<Record<string, unknown>>
  /**
   * PUT /{index} — create an index; a matching index template is applied by
   * the cluster automatically.
   */
  createIndexFromTemplate(
    connectionId: string,
    indexName: string,
    body: Record<string, unknown> | null,
  ): Promise<void>
  /** Lifecycle policies: ILM (Elasticsearch) or ISM (OpenSearch). */
  ilmPolicies(connectionId: string, requestId?: string): Promise<IlmPolicyInfo[]>
  /** Lifecycle status of all indices with a policy attached (ILM/ISM explain). */
  ilmExplain(connectionId: string, requestId?: string): Promise<IlmIndexStatus[]>
  /** GET /_data_stream — data streams with their backing indices. */
  dataStreams(connectionId: string, requestId?: string): Promise<DataStreamInfo[]>
  msearch(connectionId: string, input: MsearchInput, requestId?: string): Promise<MsearchResults>
  listKafkaConnections(): Promise<StoredKafkaConnection[]>
  saveKafkaConnection(input: KafkaConnectionInput): Promise<StoredKafkaConnection>
  deleteKafkaConnection(id: string): Promise<void>
  testKafkaConnection(input: KafkaConnectionInput): Promise<{ brokers: number; clusterId: string }>
  listKafkaTopics(connectionId: string): Promise<KafkaTopicInfo[]>
  createKafkaTopic(connectionId: string, input: KafkaTopicCreateInput): Promise<boolean>
  deleteKafkaTopic(connectionId: string, topic: string): Promise<void>
  fetchKafkaTopicPartitions(connectionId: string, topic: string): Promise<KafkaPartitionInfo[]>
  fetchKafkaConsumerGroups(
    connectionId: string,
    topic?: string,
    includeLag?: boolean,
  ): Promise<KafkaConsumerGroupInfo[]>
  fetchKafkaMessages(connectionId: string, input: KafkaMessagesInput, requestId?: string): Promise<KafkaMessagesResult>
  searchKafkaMessages(
    connectionId: string,
    input: KafkaSearchInput,
    requestId: string,
    onProgress: (progress: KafkaSearchProgress) => void,
  ): Promise<KafkaSearchResult>
  produceKafkaMessage(connectionId: string, input: KafkaMessageProduceInput): Promise<void>
  produceKafkaBatch(connectionId: string, input: KafkaBatchProduceInput): Promise<{ sent: number; failed: number; errors: string[]; tookMs: number }>
  /** Produce history registry: last request per connection + topic. */
  listKafkaProduceHistory(connectionId?: string): Promise<KafkaProduceHistoryEntry[]>
  recordKafkaProduceHistory(input: KafkaProduceHistoryInput): Promise<KafkaProduceHistoryEntry>
  deleteKafkaProduceHistory(connectionId: string, topic: string): Promise<void>
  clearKafkaProduceHistory(connectionId: string): Promise<void>
  openKafkaThriftContract(): Promise<{ path: string; content: string } | null>
  parseThriftIDL(idl: string): Promise<string[]>
  decodeKafkaThrift(valueBase64: string, idl: string, structName: string, protocol?: 'binary' | 'compact'): Promise<unknown>
  openKafkaAvroSchema(): Promise<{ path: string; content: string } | null>
  parseAvroSchema(schema: string): Promise<boolean>
  decodeKafkaAvro(valueBase64: string, schema: string): Promise<unknown>
  openKafkaProtobufContract(): Promise<{ path: string; content: string } | null>
  parseProtobufProto(proto: string): Promise<string[]>
  decodeKafkaProtobuf(valueBase64: string, proto: string, messageName: string): Promise<unknown>
  listRedisConnections(): Promise<StoredRedisConnection[]>
  saveRedisConnection(input: RedisConnectionInput): Promise<StoredRedisConnection>
  deleteRedisConnection(id: string): Promise<void>
  testRedisConnection(input: RedisConnectionInput): Promise<RedisServerInfo>
  scanRedisKeys(connectionId: string, input: RedisKeysScanInput): Promise<RedisKeyPage>
  getRedisKey(connectionId: string, key: string): Promise<RedisKeyDetail>
  saveRedisKey(connectionId: string, input: RedisKeySaveInput): Promise<void>
  deleteRedisKey(connectionId: string, key: string): Promise<void>
  runRedisCommand(connectionId: string, command: string): Promise<unknown>
  fetchRedisServerInfo(connectionId: string): Promise<RedisServerInfo>
  selectRedisDb(connectionId: string, db: number): Promise<unknown>
  setRedisKeyTtl(connectionId: string, key: string, ttlMs: number): Promise<void>
  renameRedisKey(connectionId: string, oldKey: string, newKey: string): Promise<void>
  fetchRedisClusterNodes(connectionId: string): Promise<RedisClusterNodeInfo[]>
  exportConnections(): Promise<string | null>
  importConnections(): Promise<StoredConnection[]>
  exportKafkaConnections(): Promise<string | null>
  importKafkaConnections(): Promise<StoredKafkaConnection[]>
  exportRedisConnections(): Promise<string | null>
  importRedisConnections(): Promise<StoredRedisConnection[]>
  exportAllConnections(): Promise<string | null>
  importAllConnections(): Promise<{
    elastic: StoredConnection[]
    kafka: StoredKafkaConnection[]
    redis: StoredRedisConnection[]
  }>
  /** Persisted bookmark lists keyed by scope (see `bookmarkStorageKey`). */
  listBookmarks(): Promise<Record<string, string[]>>
  saveBookmarks(key: string, names: string[]): Promise<string[]>
  listPostmanCollections(): Promise<PostmanCollection[]>
  savePostmanCollection(collection: PostmanCollection): Promise<PostmanCollection>
  deletePostmanCollection(id: string): Promise<void>
  /**
   * Open Postman collection JSON, OpenAPI/Swagger (JSON or YAML) and/or `.http`
   * / `.rest` files and persist the imported collection(s). OpenAPI documents
   * are converted into requests; `.http` files are parsed (including
   * `@variables`) into a single collection each.
   */
  importPostmanCollections(): Promise<PostmanCollection[]>
  /** Import a Postman collection from a raw JSON string. */
  importPostmanCollectionsJson(text: string): Promise<PostmanCollection[]>
  /** Save one collection as a Postman Collection v2.1 JSON file. */
  exportPostmanCollection(id: string): Promise<string | null>
  /** Application-wide variables shared by every collection. */
  getPostmanGlobals(): Promise<HttpKeyValue[]>
  savePostmanGlobals(variables: HttpKeyValue[]): Promise<HttpKeyValue[]>
  /** Named variable environments persisted alongside collections. */
  getPostmanEnvironments(): Promise<PostmanEnvironment[]>
  savePostmanEnvironments(
    environments: PostmanEnvironment[],
  ): Promise<PostmanEnvironment[]>
  getPostmanActiveEnvironmentId(): Promise<string | null>
  savePostmanActiveEnvironmentId(id: string | null): Promise<string | null>
  /** Named CSV/JSON data tables reused by collection runs. */
  getPostmanDatasets(): Promise<PostmanDataset[]>
  savePostmanDatasets(datasets: PostmanDataset[]): Promise<PostmanDataset[]>
  /**
   * Open CSV/JSON data files and return their contents as
   * `{ name, text }` pairs; parsing happens in the renderer.
   */
  importPostmanDatasets(): Promise<PostmanDatasetImportFile[]>
  /** Save dataset text (CSV or JSON) to a file chosen by the user. */
  savePostmanDatasetFile(
    defaultName: string,
    content: string,
  ): Promise<string | null>
  sendPostmanRequest(
    request: HttpRequestDef,
    requestId?: string,
  ): Promise<HttpResponseData>
  /** Copy arbitrary text to the OS clipboard (used for cURL export). */
  copyText(text: string): Promise<void>
  /** Save a generated cURL command to a text file chosen by the user. */
  savePostmanCurl(defaultName: string, content: string): Promise<string | null>
  /** Save a response body (text or base64-encoded binary) to a file. */
  savePostmanResponseBody(
    defaultName: string,
    content: string,
    binary: boolean,
  ): Promise<string | null>
  /** Save a generated code snippet to a file chosen by the user. */
  savePostmanCode(defaultName: string, content: string): Promise<string | null>
  /** Start (or restart) the local mock server for one collection. */
  startPostmanMockServer(input: MockServerStartInput): Promise<MockServerStatus>
  stopPostmanMockServer(): Promise<MockServerStatus>
  getPostmanMockServerStatus(): Promise<MockServerStatus>
  /** Request log of the mock server, newest first. */
  getPostmanMockServerLogs(): Promise<MockServerRequestLog[]>
  clearPostmanMockServerLogs(): Promise<void>
  /** Open a WebSocket connection; resolves once the socket is open. */
  connectWebSocket(input: WebSocketConnectInput): Promise<void>
  /** Send a text message on an open WebSocket connection. */
  sendWebSocket(id: string, data: string): Promise<void>
  /** Close a WebSocket connection (no-op when it is already closed). */
  closeWebSocket(id: string): Promise<void>
  /**
   * Subscribe to streaming events for one WebSocket connection. Returns an
   * unsubscribe function so the caller can detach on unmount.
   */
  onWebSocketEvent(
    id: string,
    handler: (event: WebSocketEvent) => void,
  ): () => void
  appCheckUpdate(): Promise<AppCheckUpdateResult | null>
  openExternal(url: string): Promise<void>
  /** Match the native window-controls overlay with the current app theme. */
  setTitleBarTheme(theme: AppTheme): Promise<void>
}

/** Extend the global Window interface so TypeScript knows about window.api. */
declare global {
  interface Window {
    api: ElectronApi
  }
}
