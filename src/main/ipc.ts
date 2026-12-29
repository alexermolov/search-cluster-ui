import { ipcMain, clipboard, dialog, app, shell, BrowserWindow } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  type AllocationExplainInput,
  IPC,
  type AppCheckUpdateResult,
  type AppTheme,
  type BulkInput,
  type ExplainInput,
  type KafkaBatchProduceInput,
  type KafkaMessageProduceInput,
  type KafkaMessagesInput,
  type KafkaSearchInput,
  type KafkaTopicCreateInput,
  type MsearchInput,
  type RedisKeysScanInput,
  type RerouteInput,
  type SaveConnectionInput,
  type SearchInput,
  type SettingsUpdateInput,
  type SnapshotCreateInput,
  type SnapshotRestoreInput,
  type WebSocketConnectInput,
} from '../shared/ipc'
import type {
  ConnectionConfig,
  KafkaConnectionInput,
  KafkaProduceHistoryInput,
  RedisConnectionInput,
  RedisKeySaveInput,
  StoredConnection,
} from '../shared/types'
import { createClient, type ClusterClient } from './clients'
import { applyTitleBarTheme } from './windowChrome'
import { hitsToCsv, hitsToJson } from './exporters'
import type { BookmarkStore } from './store/bookmarks'
import type { ConnectionStore } from './store/connections'
import type { KafkaConnectionStore } from './store/kafka-connections'
import type { KafkaProduceHistoryStore } from './store/kafka-produce-history'
import type { RedisConnectionStore } from './store/redis-connections'
import {
  KafkaClientCache,
  createKafkaTopic,
  deleteKafkaTopic,
  fetchKafkaConsumerGroups,
  fetchKafkaMessages,
  searchKafkaMessages,
  fetchKafkaTopicPartitions,
  listKafkaTopics,
  produceKafkaBatch,
  produceKafkaMessage,
  testKafkaConnection,
} from './kafka'
import {
  decodeThriftBinary,
  decodeThriftCompact,
  getThriftStructNames,
  parseThriftIDL,
} from './thrift'
import { decodeAvro, parseAvroSchema } from './avro'
import { decodeProtobuf, parseProtobufProto } from './protobuf'
import { sendHttpRequest } from './http'
import type { PostmanCollectionStore } from './store/postman'
import {
  cloneCollectionWithNewIds,
  exportPostmanCollection,
  parsePostmanCollection,
  type HttpKeyValue,
  type HttpRequestDef,
  type PostmanCollection,
  type PostmanEnvironment,
} from '../shared/postman'
import type { PostmanDataset } from '../shared/postmanDatasets'
import { parseHttpFile } from '../shared/httpFile'
import { load as loadYaml } from 'js-yaml'
import { isOpenApiDocument, parseOpenApiDocument } from '../shared/openapi'
import { connectWebSocket, sendWebSocket, closeWebSocket } from './websocket'
import { MockServerManager } from './mockServer'
import type { MockServerStartInput } from '../shared/mockServer'
import {
  deleteRedisKey,
  dropRedisClient,
  fetchRedisClusterNodes,
  fetchRedisServerInfo,
  getRedisKey,
  renameRedisKey,
  runRedisCommand,
  saveRedisKey,
  scanRedisKeys,
  setRedisKeyTtl,
  testRedisConnection,
} from './redis'

/** Hard cap on exported documents; exceeding it triggers a visible warning. */
const EXPORT_LIMIT = 100_000

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read a `.json`/`.yaml`/`.yml` file into the list of documents it contains.
 * JSON is tried first and YAML is only used as a fallback, so a plain JSON file
 * is never mis-parsed. A file may hold a single document, a bare array of
 * documents, or a `{ collections: [...] }` wrapper.
 */
function parseImportedDocuments(text: string, filePath: string): unknown[] {
  let raw: unknown
  if (/\.ya?ml$/i.test(filePath)) {
    raw = loadYaml(text)
  } else {
    try {
      raw = JSON.parse(text)
    } catch (jsonError) {
      try {
        raw = loadYaml(text)
      } catch {
        throw jsonError
      }
    }
  }
  if (Array.isArray(raw)) return raw
  if (
    isPlainObject(raw) &&
    Array.isArray((raw as { collections?: unknown[] }).collections)
  ) {
    return (raw as { collections: unknown[] }).collections
  }
  return [raw]
}

/**
 * Only the fields that actually affect the built client. Ignoring name and
 * updatedAt means renaming or re-saving a connection no longer tears down the
 * client (and kills in-flight sockets) for no reason.
 */
function clientSignature(c: StoredConnection): string {
  return JSON.stringify({
    url: c.url,
    flavor: c.flavor,
    auth: c.auth,
    tlsVerify: c.tlsVerify,
    timeoutMs: c.timeoutMs,
  })
}

/**
 * Cache of live clients keyed by connection id. Rebuilds a client whenever
 * its config (including credentials) changes.
 */
class ClientCache {
  private readonly entries = new Map<string, { client: ClusterClient; hash: string }>()

  get(id: string, connections: StoredConnection[]): ClusterClient {
    const cfg = connections.find((c) => c.id === id)
    if (!cfg) throw new Error(`Connection "${id}" not found`)

    const hash = clientSignature(cfg)
    const existing = this.entries.get(id)
    if (existing && existing.hash === hash) return existing.client

    existing?.client.close()
    const client = createClient(cfg)
    this.entries.set(id, { client, hash })
    return client
  }

  drop(id: string): void {
    this.entries.get(id)?.client.close()
    this.entries.delete(id)
  }
}

function toConfig(input: SaveConnectionInput): ConnectionConfig {
  return {
    id: input.id ?? 'draft',
    name: input.name,
    url: input.url,
    flavor: input.flavor,
    auth: input.auth,
    tlsVerify: input.tlsVerify,
    timeoutMs: input.timeoutMs,
  }
}

/**
 * AbortControllers for in-flight cluster requests, keyed by the requestId
 * the renderer passed with the call. AbortSignal cannot cross IPC, so the
 * renderer cancels through the request:cancel channel instead.
 */
class AbortRegistry {
  private readonly controllers = new Map<string, AbortController>()

  signalFor(requestId: string | undefined): AbortSignal | undefined {
    if (!requestId) return undefined
    const existing = this.controllers.get(requestId)
    if (existing) return existing.signal
    const controller = new AbortController()
    this.controllers.set(requestId, controller)
    return controller.signal
  }

  /** Drop the controller once the request settled; returns the signal's controller. */
  release(requestId: string | undefined): void {
    if (requestId) this.controllers.delete(requestId)
  }

  cancel(requestId: string): void {
    const controller = this.controllers.get(requestId)
    if (controller) {
      controller.abort()
      this.controllers.delete(requestId)
    }
  }
}

function isVersionGreater(current: string, latest: string): boolean {
  const normalize = (v: string) => v.replace(/^v/, '').split('.').map(Number)
  const cur = normalize(current)
  const lat = normalize(latest)
  for (let i = 0; i < Math.max(cur.length, lat.length); i++) {
    const a = cur[i] || 0
    const b = lat[i] || 0
    if (b > a) return true
    if (b < a) return false
  }
  return false
}

/** Registers every IPC channel. Called once after app.whenReady(). */
export function registerIpcHandlers(
  store: ConnectionStore,
  kafkaStore: KafkaConnectionStore,
  redisStore: RedisConnectionStore,
  postmanStore: PostmanCollectionStore,
  produceHistoryStore: KafkaProduceHistoryStore,
  bookmarkStore: BookmarkStore,
): { kafkaCache: KafkaClientCache; mockServer: MockServerManager } {
  const cache = new ClientCache()
  const clientFor = (id: string): ClusterClient => cache.get(id, store.list())
  const aborts = new AbortRegistry()
  const kafkaCache = new KafkaClientCache()
  const mockServer = new MockServerManager({
    getCollection: (id) => postmanStore.get(id),
    getGlobals: () => postmanStore.getGlobals(),
    getEnvironmentVariables: () => {
      const activeId = postmanStore.getActiveEnvironmentId()
      if (!activeId) return []
      return (
        postmanStore
          .getEnvironments()
          .find((environment) => environment.id === activeId)?.variables ?? []
      )
    },
  })

  const kafkaConfigFor = (id: string) => {
    const config = kafkaStore.list().find((connection) => connection.id === id)
    if (!config) throw new Error(`Kafka connection "${id}" not found`)
    return config
  }
  const redisConfigFor = (id: string) => {
    const config = redisStore.list().find((connection) => connection.id === id)
    if (!config) throw new Error(`Redis connection "${id}" not found`)
    return config
  }

  ipcMain.handle(IPC.RequestCancel, (_e, requestId: string) => {
    aborts.cancel(requestId)
  })

  ipcMain.handle(IPC.KafkaConnectionsList, () => kafkaStore.list())
  ipcMain.handle(IPC.KafkaConnectionsSave, (_e, input: KafkaConnectionInput) =>
    kafkaStore.save(input),
  )
  ipcMain.handle(IPC.KafkaConnectionsDelete, (_e, id: string) => {
    kafkaStore.delete(id)
    produceHistoryStore.clear(id)
    kafkaCache.drop(id)
  })
  ipcMain.handle(IPC.KafkaConnectionsTest, (_e, input: KafkaConnectionInput) =>
    testKafkaConnection(input),
  )
  ipcMain.handle(IPC.KafkaTopics, (_e, id: string) =>
    listKafkaTopics(kafkaCache, kafkaConfigFor(id)),
  )
  ipcMain.handle(IPC.KafkaTopicCreate, (_e, id: string, input: KafkaTopicCreateInput) =>
    createKafkaTopic(kafkaCache, kafkaConfigFor(id), input),
  )
  ipcMain.handle(IPC.KafkaTopicDelete, (_e, id: string, topic: string) =>
    deleteKafkaTopic(kafkaCache, kafkaConfigFor(id), topic),
  )
  ipcMain.handle(IPC.KafkaTopicPartitions, (_e, id: string, topic: string) =>
    fetchKafkaTopicPartitions(kafkaCache, kafkaConfigFor(id), topic),
  )
  ipcMain.handle(IPC.KafkaConsumerGroups, (_e, id: string, topic?: string, includeLag?: boolean) =>
    fetchKafkaConsumerGroups(kafkaCache, kafkaConfigFor(id), topic, includeLag),
  )
  ipcMain.handle(IPC.KafkaMessages, (_e, id: string, input: KafkaMessagesInput, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return fetchKafkaMessages(kafkaCache, kafkaConfigFor(id), input, signal).finally(() =>
      aborts.release(requestId),
    )
  })
  ipcMain.handle(
    IPC.KafkaSearch,
    (event, id: string, input: KafkaSearchInput, requestId: string) => {
      const signal = aborts.signalFor(requestId)
      return searchKafkaMessages(kafkaCache, kafkaConfigFor(id), input, signal, (progress) => {
        if (requestId && !event.sender.isDestroyed()) {
          event.sender.send(IPC.KafkaSearchProgress, { ...progress, requestId })
        }
      }).finally(() => aborts.release(requestId))
    },
  )
  ipcMain.handle(IPC.KafkaMessageProduce, (_e, id: string, input: KafkaMessageProduceInput) =>
    produceKafkaMessage(kafkaCache, kafkaConfigFor(id), input),
  )
  ipcMain.handle(IPC.KafkaBatchProduce, (_e, id: string, input: KafkaBatchProduceInput) =>
    produceKafkaBatch(kafkaCache, kafkaConfigFor(id), input),
  )
  ipcMain.handle(IPC.KafkaProduceHistoryList, (_e, connectionId?: string) =>
    produceHistoryStore.list(connectionId),
  )
  ipcMain.handle(IPC.KafkaProduceHistoryRecord, (_e, input: KafkaProduceHistoryInput) =>
    produceHistoryStore.record(input),
  )
  ipcMain.handle(IPC.KafkaProduceHistoryDelete, (_e, connectionId: string, topic: string) => {
    produceHistoryStore.delete(connectionId, topic)
  })
  ipcMain.handle(IPC.KafkaProduceHistoryClear, (_e, connectionId: string) => {
    produceHistoryStore.clear(connectionId)
  })
  ipcMain.handle(IPC.KafkaThriftContractOpen, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Thrift contracts', extensions: ['thrift'] }],
    })
    if (canceled || !filePaths[0]) return null
    return {
      path: filePaths[0],
      content: await fs.readFile(filePaths[0], 'utf8'),
    }
  })
  ipcMain.handle(IPC.KafkaThriftParse, (_e, idl: string) => {
    const ast = parseThriftIDL(idl)
    return getThriftStructNames(ast)
  })
  ipcMain.handle(
    IPC.KafkaThriftDecode,
    (
      _e,
      valueBase64: string,
      idl: string,
      structName: string,
      protocol?: 'binary' | 'compact',
    ) => {
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(valueBase64)) {
        throw new Error('Invalid encoded Thrift message')
      }
      const ast = parseThriftIDL(idl)
      const buffer = Buffer.from(valueBase64, 'base64')
      return protocol === 'compact'
        ? decodeThriftCompact(ast, structName, buffer)
        : decodeThriftBinary(ast, structName, buffer)
    },
  )
  ipcMain.handle(IPC.KafkaAvroContractOpen, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Avro schemas', extensions: ['avsc', 'json'] }],
    })
    if (canceled || !filePaths[0]) return null
    return {
      path: filePaths[0],
      content: await fs.readFile(filePaths[0], 'utf8'),
    }
  })
  ipcMain.handle(IPC.KafkaAvroParse, (_e, schema: string) => {
    const res = parseAvroSchema(schema)
    if (!res.valid) throw new Error(res.error ?? 'Invalid Avro schema')
    return true
  })
  ipcMain.handle(IPC.KafkaAvroDecode, (_e, valueBase64: string, schema: string) => {
    if (
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(valueBase64)
    ) {
      throw new Error('Invalid encoded Avro message')
    }
    return decodeAvro(schema, Buffer.from(valueBase64, 'base64'))
  })
  ipcMain.handle(IPC.KafkaProtobufContractOpen, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Protobuf contracts', extensions: ['proto'] }],
    })
    if (canceled || !filePaths[0]) return null
    return {
      path: filePaths[0],
      content: await fs.readFile(filePaths[0], 'utf8'),
    }
  })
  ipcMain.handle(IPC.KafkaProtobufParse, (_e, proto: string) => {
    const res = parseProtobufProto(proto)
    if (res.error) throw new Error(res.error)
    return res.names
  })
  ipcMain.handle(IPC.KafkaProtobufDecode, (_e, valueBase64: string, proto: string, messageName: string) => {
    if (
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(valueBase64)
    ) {
      throw new Error('Invalid encoded Protobuf message')
    }
    return decodeProtobuf(proto, messageName, Buffer.from(valueBase64, 'base64'))
  })

  ipcMain.handle(IPC.RedisConnectionsList, () => redisStore.list())
  ipcMain.handle(IPC.RedisConnectionsSave, (_e, input: RedisConnectionInput) => {
    const saved = redisStore.save(input)
    dropRedisClient(saved.id)
    return saved
  })
  ipcMain.handle(IPC.RedisConnectionsDelete, (_e, id: string) => {
    redisStore.delete(id)
    dropRedisClient(id)
  })
  ipcMain.handle(IPC.RedisConnectionsTest, (_e, input: RedisConnectionInput) =>
    testRedisConnection(input),
  )
  ipcMain.handle(IPC.RedisKeysScan, (_e, id: string, input: RedisKeysScanInput) =>
    scanRedisKeys(redisConfigFor(id), input),
  )
  ipcMain.handle(IPC.RedisKeyGet, (_e, id: string, key: string) =>
    getRedisKey(redisConfigFor(id), key),
  )
  ipcMain.handle(IPC.RedisKeySave, (_e, id: string, input: RedisKeySaveInput) =>
    saveRedisKey(redisConfigFor(id), input),
  )
  ipcMain.handle(IPC.RedisKeyDelete, (_e, id: string, key: string) =>
    deleteRedisKey(redisConfigFor(id), key),
  )
  ipcMain.handle(IPC.RedisCommand, (_e, id: string, command: string) =>
    runRedisCommand(redisConfigFor(id), command),
  )
  ipcMain.handle(IPC.RedisServerInfo, (_e, id: string) =>
    fetchRedisServerInfo(redisConfigFor(id)),
  )
  ipcMain.handle(IPC.RedisSelectDb, (_e, id: string, db: number) =>
    runRedisCommand(redisConfigFor(id), `SELECT ${db}`),
  )
  ipcMain.handle(IPC.RedisKeyTtlSet, (_e, id: string, key: string, ttlMs: number) =>
    setRedisKeyTtl(redisConfigFor(id), key, ttlMs),
  )
  ipcMain.handle(IPC.RedisKeyRename, (_e, id: string, oldKey: string, newKey: string) =>
    renameRedisKey(redisConfigFor(id), oldKey, newKey),
  )
  ipcMain.handle(IPC.RedisClusterNodes, async (_e, id: string) => {
    const config = redisConfigFor(id)
    if (config.topology !== 'cluster') throw new Error('Cluster nodes only available in cluster mode')
    return fetchRedisClusterNodes(config)
  })

  // Connection export/import
  ipcMain.handle(IPC.ConnectionsExport, async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export Elasticsearch/OpenSearch Connections',
      defaultPath: `elastic-connections-${Date.now()}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePath) return null
    const connections = store.list()
    await fs.writeFile(filePath, JSON.stringify(connections, null, 2), 'utf8')
    return filePath
  })

  ipcMain.handle(IPC.ConnectionsImport, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Import Elasticsearch/OpenSearch Connections',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePaths[0]) return []
    const data = JSON.parse(await fs.readFile(filePaths[0], 'utf8')) as SaveConnectionInput[]
    return Promise.all(data.map((c) => store.save(c)))
  })

  ipcMain.handle(IPC.KafkaConnectionsExport, async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export Kafka Connections',
      defaultPath: `kafka-connections-${Date.now()}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePath) return null
    const connections = kafkaStore.list()
    await fs.writeFile(filePath, JSON.stringify(connections, null, 2), 'utf8')
    return filePath
  })

  ipcMain.handle(IPC.KafkaConnectionsImport, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Import Kafka Connections',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePaths[0]) return []
    const data = JSON.parse(await fs.readFile(filePaths[0], 'utf8')) as KafkaConnectionInput[]
    return Promise.all(data.map((c) => kafkaStore.save(c)))
  })

  ipcMain.handle(IPC.RedisConnectionsExport, async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export Redis Connections',
      defaultPath: `redis-connections-${Date.now()}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePath) return null
    const connections = redisStore.list()
    await fs.writeFile(filePath, JSON.stringify(connections, null, 2), 'utf8')
    return filePath
  })

  ipcMain.handle(IPC.RedisConnectionsImport, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Import Redis Connections',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePaths[0]) return []
    const data = JSON.parse(await fs.readFile(filePaths[0], 'utf8')) as RedisConnectionInput[]
    return Promise.all(data.map((c) => redisStore.save(c)))
  })

  ipcMain.handle(IPC.AllConnectionsExport, async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export All Connections',
      defaultPath: `all-connections-${Date.now()}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePath) return null
    const payload = {
      elastic: store.list(),
      kafka: kafkaStore.list(),
      redis: redisStore.list(),
    }
    await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8')
    return filePath
  })

  ipcMain.handle(IPC.AllConnectionsImport, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Import All Connections',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePaths[0]) return { elastic: [], kafka: [], redis: [] }
    const raw = JSON.parse(await fs.readFile(filePaths[0], 'utf8')) as {
      elastic?: unknown[]
      kafka?: unknown[]
      redis?: unknown[]
    }
    const [elastic, kafka, redis] = await Promise.all([
      Promise.all((raw.elastic ?? []).map((c) => store.save(c as SaveConnectionInput))),
      Promise.all((raw.kafka ?? []).map((c) => kafkaStore.save(c as KafkaConnectionInput))),
      Promise.all((raw.redis ?? []).map((c) => redisStore.save(c as RedisConnectionInput))),
    ])
    return { elastic, kafka, redis }
  })

  ipcMain.handle(IPC.ConnectionsList, () => store.list())
  ipcMain.handle(IPC.ConnectionsSave, (_e, input: SaveConnectionInput) => store.save(input))
  ipcMain.handle(IPC.ConnectionsDelete, (_e, id: string) => {
    store.delete(id)
    cache.drop(id)
  })
  ipcMain.handle(IPC.ConnectionsTest, (_e, input: SaveConnectionInput) => {
    const client = createClient(toConfig(input))
    return client.ping().finally(() => client.close())
  })
  ipcMain.handle(IPC.ClusterOverview, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .overview(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterIndices, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .indices(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterIndexDetail, (_e, id: string, indexName: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .indexDetail(indexName, signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterSearch, (_e, id: string, input: SearchInput, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .search(input.index, input.body ?? null, signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterExplain, (_e, id: string, input: ExplainInput, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .explain(input.index, input.docId, input.body ?? null, signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterIndexDelete, (_e, id: string, indexName: string) =>
    clientFor(id).deleteIndex(indexName),
  )
  ipcMain.handle(IPC.ClusterIndexClear, (_e, id: string, indexName: string) =>
    clientFor(id).clearIndex(indexName),
  )
  ipcMain.handle(
    IPC.ClusterDocumentDelete,
    (_e, id: string, indexName: string, docId: string, routing?: string) =>
      clientFor(id).deleteDocument(indexName, docId, routing),
  )
  ipcMain.handle(
    IPC.ClusterDocumentGet,
    (_e, id: string, indexName: string, docId: string, routing?: string, requestId?: string) => {
      const signal = aborts.signalFor(requestId)
      return clientFor(id)
        .getDocument(indexName, docId, routing, signal)
        .finally(() => aborts.release(requestId))
    },
  )
  ipcMain.handle(
    IPC.ClusterDocumentSave,
    (_e, id: string, indexName: string, docId: string, source: Record<string, unknown>, routing?: string) =>
      clientFor(id).saveDocument(indexName, docId, source, routing),
  )
  ipcMain.handle(
    IPC.ClusterDocumentCreate,
    (_e, id: string, indexName: string, source: Record<string, unknown>, routing?: string) =>
      clientFor(id).createDocument(indexName, source, routing),
  )
  ipcMain.handle(IPC.ClusterBulk, (_e, id: string, input: BulkInput) =>
    clientFor(id).bulk(input.index ?? null, input.ndjson),
  )
  ipcMain.handle(
    IPC.ClusterExport,
    async (
      _e,
      id: string,
      input: SearchInput,
      format: 'csv' | 'json',
      options?: { columns?: string[] | null; flatten?: boolean },
      requestId?: string,
    ) => {
      const signal = aborts.signalFor(requestId)
      try {
        const hits = await clientFor(id).searchAll(input.index, input.body ?? null, signal, EXPORT_LIMIT)
        const content =
          format === 'csv' ? hitsToCsv(hits, options) : hitsToJson(hits)
        const defaultName = `export-${input.index.replace(/[\\/:*?"<>|]/g, '_')}-${Date.now()}.${format}`
        const { canceled, filePath } = await dialog.showSaveDialog({
          defaultPath: defaultName,
          filters: [
            format === 'csv'
              ? { name: 'CSV', extensions: ['csv'] }
              : { name: 'JSON', extensions: ['json'] },
          ],
        })
        if (canceled || !filePath) return null
        await fs.writeFile(filePath, content, 'utf8')
        // Never truncate silently: tell the user when the cap was hit.
        if (hits.length >= EXPORT_LIMIT) {
          await dialog.showMessageBox({
            type: 'warning',
            message: 'Export may be truncated',
            detail:
              `Stopped after ${EXPORT_LIMIT.toLocaleString()} documents. ` +
              'Narrow the query to export the remaining matches.',
          })
        }
        return filePath
      } finally {
        aborts.release(requestId)
      }
    },
  )
  ipcMain.handle(IPC.ClusterIndexOpen, (_e, id: string, indexName: string) =>
    clientFor(id).openIndex(indexName),
  )
  ipcMain.handle(IPC.ClusterIndexClose, (_e, id: string, indexName: string) =>
    clientFor(id).closeIndex(indexName),
  )
  ipcMain.handle(IPC.ClusterAliasAdd, (_e, id: string, indexName: string, alias: string) =>
    clientFor(id).addAlias(indexName, alias),
  )
  ipcMain.handle(IPC.ClusterAliasRemove, (_e, id: string, indexName: string, alias: string) =>
    clientFor(id).removeAlias(indexName, alias),
  )
  ipcMain.handle(
    IPC.ClusterReindex,
    (_e, id: string, source: string, dest: string, body: Record<string, unknown> | null) =>
      clientFor(id).reindex(source, dest, body ?? null),
  )
  ipcMain.handle(IPC.ClusterShards, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .shards(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterSnapshots, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .snapshots(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterRepositories, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .repositories(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterSnapshotCreate, (_e, id: string, input: SnapshotCreateInput) =>
    clientFor(id).createSnapshot(input.repository, input.snapshot, input.indices, input.body ?? null),
  )
  ipcMain.handle(
    IPC.ClusterSnapshotDelete,
    (_e, id: string, repository: string, snapshot: string) =>
      clientFor(id).deleteSnapshot(repository, snapshot),
  )
  ipcMain.handle(IPC.ClusterSnapshotRestore, (_e, id: string, input: SnapshotRestoreInput) =>
    clientFor(id).restoreSnapshot(input.repository, input.snapshot, input.body ?? null),
  )
  ipcMain.handle(
    IPC.ClusterAllocationExplain,
    (_e, id: string, input: AllocationExplainInput, requestId?: string) => {
      const signal = aborts.signalFor(requestId)
      return clientFor(id)
        .allocationExplain(input.index, input.shard, input.primary, signal)
        .finally(() => aborts.release(requestId))
    },
  )
  ipcMain.handle(IPC.ClusterReroute, (_e, id: string, input: RerouteInput) =>
    clientFor(id).reroute(input.commands),
  )
  ipcMain.handle(IPC.ClusterSettingsGet, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .clusterSettings(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterSettingsUpdate, (_e, id: string, input: SettingsUpdateInput) =>
    clientFor(id).updateClusterSettings(input.persistent ?? null, input.transient ?? null),
  )
  ipcMain.handle(IPC.ClusterIndexTemplates, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .indexTemplates(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterComponentTemplates, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .componentTemplates(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(
    IPC.ClusterIndexTemplateSave,
    (_e, id: string, name: string, body: Record<string, unknown>) =>
      clientFor(id).saveIndexTemplate(name, body),
  )
  ipcMain.handle(IPC.ClusterIndexTemplateDelete, (_e, id: string, name: string) =>
    clientFor(id).deleteIndexTemplate(name),
  )
  ipcMain.handle(
    IPC.ClusterComponentTemplateSave,
    (_e, id: string, name: string, body: Record<string, unknown>) =>
      clientFor(id).saveComponentTemplate(name, body),
  )
  ipcMain.handle(IPC.ClusterComponentTemplateDelete, (_e, id: string, name: string) =>
    clientFor(id).deleteComponentTemplate(name),
  )
  ipcMain.handle(
    IPC.ClusterSimulateIndexTemplate,
    (_e, id: string, templateName: string, indexName: string | null, requestId?: string) => {
      const signal = aborts.signalFor(requestId)
      return clientFor(id)
        .simulateIndexTemplate(templateName, indexName, signal)
        .finally(() => aborts.release(requestId))
    },
  )
  ipcMain.handle(
    IPC.ClusterCreateIndexFromTemplate,
    (_e, id: string, indexName: string, body: Record<string, unknown> | null) =>
      clientFor(id).createIndexFromTemplate(indexName, body ?? null),
  )
  ipcMain.handle(IPC.ClusterIlmPolicies, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .ilmPolicies(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterIlmExplain, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .ilmExplain(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterDataStreams, (_e, id: string, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .dataStreams(signal)
      .finally(() => aborts.release(requestId))
  })
  ipcMain.handle(IPC.ClusterMsearch, (_e, id: string, input: MsearchInput, requestId?: string) => {
    const signal = aborts.signalFor(requestId)
    return clientFor(id)
      .msearch(input.index ?? null, input.ndjson, signal)
      .finally(() => aborts.release(requestId))
  })

  ipcMain.handle(IPC.PostmanCollectionsList, () => postmanStore.list())
  ipcMain.handle(IPC.PostmanCollectionSave, (_e, collection: PostmanCollection) =>
    postmanStore.save(collection),
  )
  ipcMain.handle(IPC.PostmanCollectionDelete, (_e, id: string) => {
    postmanStore.delete(id)
  })
  ipcMain.handle(IPC.PostmanGlobalsGet, () => postmanStore.getGlobals())
  ipcMain.handle(
    IPC.PostmanGlobalsSave,
    (_e, variables: HttpKeyValue[]) => postmanStore.saveGlobals(variables),
  )
  ipcMain.handle(IPC.PostmanEnvironmentsGet, () => postmanStore.getEnvironments())
  ipcMain.handle(
    IPC.PostmanEnvironmentsSave,
    (_e, environments: PostmanEnvironment[]) =>
      postmanStore.saveEnvironments(environments),
  )
  ipcMain.handle(IPC.PostmanActiveEnvironmentGet, () =>
    postmanStore.getActiveEnvironmentId(),
  )
  ipcMain.handle(
    IPC.PostmanActiveEnvironmentSave,
    (_e, id: string | null) => postmanStore.saveActiveEnvironmentId(id),
  )
  ipcMain.handle(IPC.PostmanDatasetsGet, () => postmanStore.getDatasets())
  ipcMain.handle(
    IPC.PostmanDatasetsSave,
    (_e, datasets: PostmanDataset[]) => postmanStore.saveDatasets(datasets),
  )
  ipcMain.handle(IPC.PostmanDatasetsImport, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Import Datasets',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Data',
          extensions: ['csv', 'json', 'txt'],
        },
      ],
    })
    if (canceled || filePaths.length === 0) return []
    return Promise.all(
      filePaths.map(async (filePath) => ({
        name: path.basename(filePath, path.extname(filePath)),
        text: await fs.readFile(filePath, 'utf8'),
      })),
    )
  })
  ipcMain.handle(
    IPC.PostmanDatasetExport,
    async (_e, defaultName: string, content: string) => {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Export Dataset',
        defaultPath: defaultName,
        filters: [
          { name: 'CSV', extensions: ['csv'] },
          { name: 'JSON', extensions: ['json'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      })
      if (canceled || !filePath) return null
      await fs.writeFile(filePath, content, 'utf8')
      return filePath
    },
  )
  ipcMain.handle(IPC.PostmanCollectionsImport, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Import Collections, OpenAPI or .http Files',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Collections, OpenAPI and HTTP Files',
          extensions: ['json', 'yaml', 'yml', 'http', 'rest'],
        },
        { name: 'Postman Collection', extensions: ['json'] },
        { name: 'OpenAPI / Swagger', extensions: ['json', 'yaml', 'yml'] },
        { name: 'HTTP File', extensions: ['http', 'rest'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    })
    if (canceled || filePaths.length === 0) return []

    // Parse every file before touching the store so a malformed file in a
    // multi-selection does not leave a half-imported set of collections.
    const parsed: PostmanCollection[] = []
    for (const filePath of filePaths) {
      const text = await fs.readFile(filePath, 'utf8')

      if (/\.(http|rest)$/i.test(filePath)) {
        const name = filePath
          .replace(/^.*[\\/]/, '')
          .replace(/\.(http|rest)$/i, '')
        parsed.push(parseHttpFile(text, { name }))
        continue
      }

      for (const entry of parseImportedDocuments(text, filePath)) {
        if (isOpenApiDocument(entry)) {
          parsed.push(parseOpenApiDocument(entry))
        } else if (isPlainObject(entry)) {
          parsed.push(parsePostmanCollection(entry))
        }
      }
    }

    return parsed.map((collection) =>
      postmanStore.save(cloneCollectionWithNewIds(collection)),
    )
  })
  ipcMain.handle(IPC.PostmanCollectionsImportJson, async (_e, text: string) => {
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (jsonError) {
      try {
        raw = loadYaml(text)
      } catch {
        throw new Error(
          `Could not parse text as JSON or YAML: ${jsonError instanceof Error ? jsonError.message : String(jsonError)}`,
        )
      }
    }

    const entries: unknown[] =
      isPlainObject(raw) &&
      Array.isArray((raw as { collections?: unknown[] }).collections)
        ? (raw as { collections: unknown[] }).collections
        : isPlainObject(raw)
          ? [raw]
          : []

    const parsed: PostmanCollection[] = []
    for (const entry of entries) {
      if (isOpenApiDocument(entry)) {
        parsed.push(parseOpenApiDocument(entry))
      } else if (isPlainObject(entry)) {
        parsed.push(parsePostmanCollection(entry))
      }
    }

    return parsed.map((collection) =>
      postmanStore.save(cloneCollectionWithNewIds(collection)),
    )
  })
  ipcMain.handle(IPC.PostmanCollectionExport, async (_e, id: string) => {
    const collection = postmanStore.get(id)
    if (!collection) throw new Error(`Postman collection "${id}" not found`)
    const safeName =
      collection.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 100) || 'collection'
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export Postman Collection',
      defaultPath: `${safeName}.postman_collection.json`,
      filters: [{ name: 'Postman Collection', extensions: ['json'] }],
    })
    if (canceled || !filePath) return null
    await fs.writeFile(
      filePath,
      JSON.stringify(exportPostmanCollection(collection), null, 2),
      'utf8',
    )
    return filePath
  })
  ipcMain.handle(
    IPC.PostmanRequestSend,
    (_e, request: HttpRequestDef, requestId?: string) => {
      const signal = aborts.signalFor(requestId)
      return sendHttpRequest(request, signal).finally(() =>
        aborts.release(requestId),
      )
    },
  )
  ipcMain.handle(IPC.PostmanCopyText, (_e, text: string) => {
    clipboard.writeText(text)
  })
  ipcMain.handle(
    IPC.PostmanCurlSave,
    async (_e, defaultName: string, content: string) => {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Export cURL (Windows)',
        defaultPath: defaultName,
        filters: [
          { name: 'Text', extensions: ['txt'] },
          { name: 'Batch', extensions: ['bat'] },
        ],
      })
      if (canceled || !filePath) return null
      await fs.writeFile(filePath, content, 'utf8')
      return filePath
    },
  )
  ipcMain.handle(
    IPC.PostmanResponseBodySave,
    async (
      _e,
      defaultName: string,
      content: string,
      binary: boolean,
    ) => {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Save Response Body',
        defaultPath: defaultName,
        filters: [{ name: 'All Files', extensions: ['*'] }],
      })
      if (canceled || !filePath) return null
      if (binary) {
        await fs.writeFile(filePath, Buffer.from(content, 'base64'))
      } else {
        await fs.writeFile(filePath, content, 'utf8')
      }
      return filePath
    },
  )
  ipcMain.handle(
    IPC.PostmanCodeSave,
    async (_e, defaultName: string, content: string) => {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Save Code Snippet',
        defaultPath: defaultName,
        filters: [{ name: 'All Files', extensions: ['*'] }],
      })
      if (canceled || !filePath) return null
      await fs.writeFile(filePath, content, 'utf8')
      return filePath
    },
  )
  ipcMain.handle(
    IPC.PostmanMockServerStart,
    (_e, input: MockServerStartInput) => mockServer.start(input),
  )
  ipcMain.handle(IPC.PostmanMockServerStop, () => mockServer.stop())
  ipcMain.handle(IPC.PostmanMockServerStatus, () => mockServer.getStatus())
  ipcMain.handle(IPC.PostmanMockServerLogs, () => mockServer.getLogs())
  ipcMain.handle(IPC.PostmanMockServerLogsClear, () => {
    mockServer.clearLogs()
  })

  ipcMain.handle(IPC.BookmarksList, () => bookmarkStore.list())
  ipcMain.handle(IPC.BookmarksSave, (_e, key: string, names: string[]) =>
    bookmarkStore.save(key, names),
  )

  // Streaming lifecycle of each live socket is forwarded to the window that
  // opened it, tagged with the caller's connection id so dialogs can filter.
  ipcMain.handle(
    IPC.WebSocketConnect,
    (event, input: WebSocketConnectInput) =>
      connectWebSocket(input, (payload) =>
        event.sender.send(IPC.WebSocketEvent, payload),
      ),
  )
  ipcMain.handle(IPC.WebSocketSend, (_e, id: string, data: string) =>
    sendWebSocket(id, data),
  )
  ipcMain.handle(IPC.WebSocketClose, (_e, id: string) => closeWebSocket(id))

  ipcMain.handle(
    IPC.AppCheckUpdate,
    async (): Promise<AppCheckUpdateResult | null> => {
      const currentVersion = app.getVersion()
      try {
        const res = await fetch(
          'https://api.github.com/repos/alexermolov/search-cluster-ui/releases/latest',
        )
        if (!res.ok) return null
        const data = (await res.json()) as {
          tag_name: string
          html_url: string
          body?: string | null
        }
        const latestVersion = data.tag_name
        if (isVersionGreater(currentVersion, latestVersion)) {
          return {
            updateAvailable: true,
            currentVersion,
            latestVersion,
            releaseUrl: data.html_url,
            releaseNotes: data.body ?? null,
          }
        }
        return {
          updateAvailable: false,
          currentVersion,
          latestVersion,
          releaseUrl: data.html_url,
          releaseNotes: data.body ?? null,
        }
      } catch {
        return null
      }
    },
  )

  ipcMain.handle(IPC.AppOpenExternal, async (_e, url: string) => {
    await shell.openExternal(url)
  })

  ipcMain.handle(IPC.AppSetTitleBarTheme, (event, theme: AppTheme) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) applyTitleBarTheme(win, theme)
  })

  return { kafkaCache, mockServer }
}
