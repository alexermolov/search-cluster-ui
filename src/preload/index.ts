import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type ElectronApi, type KafkaSearchProgressEvent, type WebSocketEvent } from '../shared/ipc'

/**
 * The only bridge between the renderer and the main process.
 * No arbitrary invoke: every channel is listed here explicitly.
 */
const api: ElectronApi = {
  cancelRequest: (requestId) => {
    // Fire-and-forget: cancellation must never block the renderer.
    void ipcRenderer.invoke(IPC.RequestCancel, requestId)
  },
  listConnections: () => ipcRenderer.invoke(IPC.ConnectionsList),
  saveConnection: (input) => ipcRenderer.invoke(IPC.ConnectionsSave, input),
  deleteConnection: (id) => ipcRenderer.invoke(IPC.ConnectionsDelete, id),
  testConnection: (input) => ipcRenderer.invoke(IPC.ConnectionsTest, input),
  fetchOverview: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterOverview, connectionId, requestId),
  fetchIndices: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterIndices, connectionId, requestId),
  fetchIndexDetail: (connectionId, indexName, requestId) =>
    ipcRenderer.invoke(IPC.ClusterIndexDetail, connectionId, indexName, requestId),
  search: (connectionId, input, requestId) =>
    ipcRenderer.invoke(IPC.ClusterSearch, connectionId, input, requestId),
  explain: (connectionId, input, requestId) =>
    ipcRenderer.invoke(IPC.ClusterExplain, connectionId, input, requestId),
  deleteIndex: (connectionId, indexName) =>
    ipcRenderer.invoke(IPC.ClusterIndexDelete, connectionId, indexName),
  clearIndex: (connectionId, indexName) =>
    ipcRenderer.invoke(IPC.ClusterIndexClear, connectionId, indexName),
  deleteDocument: (connectionId, indexName, docId, routing) =>
    ipcRenderer.invoke(IPC.ClusterDocumentDelete, connectionId, indexName, docId, routing),
  getDocument: (connectionId, indexName, docId, routing, requestId) =>
    ipcRenderer.invoke(IPC.ClusterDocumentGet, connectionId, indexName, docId, routing, requestId),
  saveDocument: (connectionId, indexName, docId, source, routing) =>
    ipcRenderer.invoke(IPC.ClusterDocumentSave, connectionId, indexName, docId, source, routing),
  createDocument: (connectionId, indexName, source, routing) =>
    ipcRenderer.invoke(IPC.ClusterDocumentCreate, connectionId, indexName, source, routing),
  bulk: (connectionId, input) => ipcRenderer.invoke(IPC.ClusterBulk, connectionId, input),
  exportSearch: (connectionId, input, format, options, requestId) =>
    ipcRenderer.invoke(IPC.ClusterExport, connectionId, input, format, options, requestId),
  openIndex: (connectionId, indexName) =>
    ipcRenderer.invoke(IPC.ClusterIndexOpen, connectionId, indexName),
  closeIndex: (connectionId, indexName) =>
    ipcRenderer.invoke(IPC.ClusterIndexClose, connectionId, indexName),
  addAlias: (connectionId, indexName, alias) =>
    ipcRenderer.invoke(IPC.ClusterAliasAdd, connectionId, indexName, alias),
  removeAlias: (connectionId, indexName, alias) =>
    ipcRenderer.invoke(IPC.ClusterAliasRemove, connectionId, indexName, alias),
  reindex: (connectionId, source, dest, body) =>
    ipcRenderer.invoke(IPC.ClusterReindex, connectionId, source, dest, body),
  fetchShards: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterShards, connectionId, requestId),
  fetchSnapshots: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterSnapshots, connectionId, requestId),
  fetchRepositories: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterRepositories, connectionId, requestId),
  createSnapshot: (connectionId, input) =>
    ipcRenderer.invoke(IPC.ClusterSnapshotCreate, connectionId, input),
  deleteSnapshot: (connectionId, repository, snapshot) =>
    ipcRenderer.invoke(IPC.ClusterSnapshotDelete, connectionId, repository, snapshot),
  restoreSnapshot: (connectionId, input) =>
    ipcRenderer.invoke(IPC.ClusterSnapshotRestore, connectionId, input),
  allocationExplain: (connectionId, input, requestId) =>
    ipcRenderer.invoke(IPC.ClusterAllocationExplain, connectionId, input, requestId),
  reroute: (connectionId, input) => ipcRenderer.invoke(IPC.ClusterReroute, connectionId, input),
  fetchClusterSettings: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterSettingsGet, connectionId, requestId),
  updateClusterSettings: (connectionId, input) =>
    ipcRenderer.invoke(IPC.ClusterSettingsUpdate, connectionId, input),
  indexTemplates: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterIndexTemplates, connectionId, requestId),
  componentTemplates: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterComponentTemplates, connectionId, requestId),
  saveIndexTemplate: (connectionId, name, body) =>
    ipcRenderer.invoke(IPC.ClusterIndexTemplateSave, connectionId, name, body),
  deleteIndexTemplate: (connectionId, name) =>
    ipcRenderer.invoke(IPC.ClusterIndexTemplateDelete, connectionId, name),
  saveComponentTemplate: (connectionId, name, body) =>
    ipcRenderer.invoke(IPC.ClusterComponentTemplateSave, connectionId, name, body),
  deleteComponentTemplate: (connectionId, name) =>
    ipcRenderer.invoke(IPC.ClusterComponentTemplateDelete, connectionId, name),
  simulateIndexTemplate: (connectionId, templateName, indexName, requestId) =>
    ipcRenderer.invoke(IPC.ClusterSimulateIndexTemplate, connectionId, templateName, indexName ?? null, requestId),
  createIndexFromTemplate: (connectionId, indexName, body) =>
    ipcRenderer.invoke(IPC.ClusterCreateIndexFromTemplate, connectionId, indexName, body),
  ilmPolicies: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterIlmPolicies, connectionId, requestId),
  ilmExplain: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterIlmExplain, connectionId, requestId),
  dataStreams: (connectionId, requestId) =>
    ipcRenderer.invoke(IPC.ClusterDataStreams, connectionId, requestId),
  msearch: (connectionId, input, requestId) =>
    ipcRenderer.invoke(IPC.ClusterMsearch, connectionId, input, requestId),
  listKafkaConnections: () => ipcRenderer.invoke(IPC.KafkaConnectionsList),
  saveKafkaConnection: (input) => ipcRenderer.invoke(IPC.KafkaConnectionsSave, input),
  deleteKafkaConnection: (id) => ipcRenderer.invoke(IPC.KafkaConnectionsDelete, id),
  testKafkaConnection: (input) => ipcRenderer.invoke(IPC.KafkaConnectionsTest, input),
  listKafkaTopics: (connectionId) => ipcRenderer.invoke(IPC.KafkaTopics, connectionId),
  createKafkaTopic: (connectionId, input) =>
    ipcRenderer.invoke(IPC.KafkaTopicCreate, connectionId, input),
  deleteKafkaTopic: (connectionId, topic) =>
    ipcRenderer.invoke(IPC.KafkaTopicDelete, connectionId, topic),
  fetchKafkaTopicPartitions: (connectionId, topic) =>
    ipcRenderer.invoke(IPC.KafkaTopicPartitions, connectionId, topic),
  fetchKafkaConsumerGroups: (connectionId, topic, includeLag) =>
    ipcRenderer.invoke(IPC.KafkaConsumerGroups, connectionId, topic, includeLag),
  fetchKafkaMessages: (connectionId, input, requestId) =>
    ipcRenderer.invoke(IPC.KafkaMessages, connectionId, input, requestId),
  searchKafkaMessages: (connectionId, input, requestId, onProgress) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: KafkaSearchProgressEvent) => {
      if (progress.requestId === requestId) onProgress(progress)
    }
    ipcRenderer.on(IPC.KafkaSearchProgress, listener)
    return ipcRenderer
      .invoke(IPC.KafkaSearch, connectionId, input, requestId)
      .finally(() => ipcRenderer.removeListener(IPC.KafkaSearchProgress, listener))
  },
  produceKafkaMessage: (connectionId, input) =>
    ipcRenderer.invoke(IPC.KafkaMessageProduce, connectionId, input),
  produceKafkaBatch: (connectionId, input) =>
    ipcRenderer.invoke(IPC.KafkaBatchProduce, connectionId, input),
  listKafkaProduceHistory: (connectionId) =>
    ipcRenderer.invoke(IPC.KafkaProduceHistoryList, connectionId),
  recordKafkaProduceHistory: (input) =>
    ipcRenderer.invoke(IPC.KafkaProduceHistoryRecord, input),
  deleteKafkaProduceHistory: (connectionId, topic) =>
    ipcRenderer.invoke(IPC.KafkaProduceHistoryDelete, connectionId, topic),
  clearKafkaProduceHistory: (connectionId) =>
    ipcRenderer.invoke(IPC.KafkaProduceHistoryClear, connectionId),
  openKafkaThriftContract: () =>
    ipcRenderer.invoke(IPC.KafkaThriftContractOpen),
  parseThriftIDL: (idl) => ipcRenderer.invoke(IPC.KafkaThriftParse, idl),
  decodeKafkaThrift: (valueBase64, idl, structName, protocol) =>
    ipcRenderer.invoke(IPC.KafkaThriftDecode, valueBase64, idl, structName, protocol),
  openKafkaAvroSchema: () =>
    ipcRenderer.invoke(IPC.KafkaAvroContractOpen),
  parseAvroSchema: (schema) => ipcRenderer.invoke(IPC.KafkaAvroParse, schema),
  decodeKafkaAvro: (valueBase64, schema) =>
    ipcRenderer.invoke(IPC.KafkaAvroDecode, valueBase64, schema),
  openKafkaProtobufContract: () =>
    ipcRenderer.invoke(IPC.KafkaProtobufContractOpen),
  parseProtobufProto: (proto) => ipcRenderer.invoke(IPC.KafkaProtobufParse, proto),
  decodeKafkaProtobuf: (valueBase64, proto, messageName) =>
    ipcRenderer.invoke(IPC.KafkaProtobufDecode, valueBase64, proto, messageName),
  listRedisConnections: () => ipcRenderer.invoke(IPC.RedisConnectionsList),
  saveRedisConnection: (input) => ipcRenderer.invoke(IPC.RedisConnectionsSave, input),
  deleteRedisConnection: (id) => ipcRenderer.invoke(IPC.RedisConnectionsDelete, id),
  testRedisConnection: (input) => ipcRenderer.invoke(IPC.RedisConnectionsTest, input),
  scanRedisKeys: (connectionId, input) =>
    ipcRenderer.invoke(IPC.RedisKeysScan, connectionId, input),
  getRedisKey: (connectionId, key) =>
    ipcRenderer.invoke(IPC.RedisKeyGet, connectionId, key),
  saveRedisKey: (connectionId, input) =>
    ipcRenderer.invoke(IPC.RedisKeySave, connectionId, input),
  deleteRedisKey: (connectionId, key) =>
    ipcRenderer.invoke(IPC.RedisKeyDelete, connectionId, key),
  runRedisCommand: (connectionId, command) =>
    ipcRenderer.invoke(IPC.RedisCommand, connectionId, command),
  fetchRedisServerInfo: (connectionId) =>
    ipcRenderer.invoke(IPC.RedisServerInfo, connectionId),
  selectRedisDb: (connectionId, db) =>
    ipcRenderer.invoke(IPC.RedisSelectDb, connectionId, db),
  setRedisKeyTtl: (connectionId, key, ttlMs) =>
    ipcRenderer.invoke(IPC.RedisKeyTtlSet, connectionId, key, ttlMs),
  renameRedisKey: (connectionId, oldKey, newKey) =>
    ipcRenderer.invoke(IPC.RedisKeyRename, connectionId, oldKey, newKey),
  fetchRedisClusterNodes: (connectionId) =>
    ipcRenderer.invoke(IPC.RedisClusterNodes, connectionId),
  exportConnections: () => ipcRenderer.invoke(IPC.ConnectionsExport),
  importConnections: () => ipcRenderer.invoke(IPC.ConnectionsImport),
  exportKafkaConnections: () =>
    ipcRenderer.invoke(IPC.KafkaConnectionsExport),
  importKafkaConnections: () =>
    ipcRenderer.invoke(IPC.KafkaConnectionsImport),
  exportRedisConnections: () => ipcRenderer.invoke(IPC.RedisConnectionsExport),
  importRedisConnections: () =>
    ipcRenderer.invoke(IPC.RedisConnectionsImport),
  exportAllConnections: () => ipcRenderer.invoke(IPC.AllConnectionsExport),
  importAllConnections: () => ipcRenderer.invoke(IPC.AllConnectionsImport),
  listBookmarks: () => ipcRenderer.invoke(IPC.BookmarksList),
  saveBookmarks: (key, names) =>
    ipcRenderer.invoke(IPC.BookmarksSave, key, names),
  listPostmanCollections: () => ipcRenderer.invoke(IPC.PostmanCollectionsList),
  savePostmanCollection: (collection) =>
    ipcRenderer.invoke(IPC.PostmanCollectionSave, collection),
  deletePostmanCollection: (id) =>
    ipcRenderer.invoke(IPC.PostmanCollectionDelete, id),
  importPostmanCollections: () =>
    ipcRenderer.invoke(IPC.PostmanCollectionsImport),
  importPostmanCollectionsJson: (text: string) =>
    ipcRenderer.invoke(IPC.PostmanCollectionsImportJson, text),
  exportPostmanCollection: (id) =>
    ipcRenderer.invoke(IPC.PostmanCollectionExport, id),
  getPostmanGlobals: () => ipcRenderer.invoke(IPC.PostmanGlobalsGet),
  savePostmanGlobals: (variables) =>
    ipcRenderer.invoke(IPC.PostmanGlobalsSave, variables),
  getPostmanEnvironments: () => ipcRenderer.invoke(IPC.PostmanEnvironmentsGet),
  savePostmanEnvironments: (environments) =>
    ipcRenderer.invoke(IPC.PostmanEnvironmentsSave, environments),
  getPostmanActiveEnvironmentId: () =>
    ipcRenderer.invoke(IPC.PostmanActiveEnvironmentGet),
  savePostmanActiveEnvironmentId: (id) =>
    ipcRenderer.invoke(IPC.PostmanActiveEnvironmentSave, id),
  getPostmanDatasets: () => ipcRenderer.invoke(IPC.PostmanDatasetsGet),
  savePostmanDatasets: (datasets) =>
    ipcRenderer.invoke(IPC.PostmanDatasetsSave, datasets),
  importPostmanDatasets: () => ipcRenderer.invoke(IPC.PostmanDatasetsImport),
  savePostmanDatasetFile: (defaultName, content) =>
    ipcRenderer.invoke(IPC.PostmanDatasetExport, defaultName, content),
  sendPostmanRequest: (request, requestId) =>
    ipcRenderer.invoke(IPC.PostmanRequestSend, request, requestId),
  copyText: (text) => ipcRenderer.invoke(IPC.PostmanCopyText, text),
  savePostmanCurl: (defaultName, content) =>
    ipcRenderer.invoke(IPC.PostmanCurlSave, defaultName, content),
  savePostmanResponseBody: (defaultName, content, binary) =>
    ipcRenderer.invoke(IPC.PostmanResponseBodySave, defaultName, content, binary),
  savePostmanCode: (defaultName, content) =>
    ipcRenderer.invoke(IPC.PostmanCodeSave, defaultName, content),
  startPostmanMockServer: (input) =>
    ipcRenderer.invoke(IPC.PostmanMockServerStart, input),
  stopPostmanMockServer: () => ipcRenderer.invoke(IPC.PostmanMockServerStop),
  getPostmanMockServerStatus: () =>
    ipcRenderer.invoke(IPC.PostmanMockServerStatus),
  getPostmanMockServerLogs: () => ipcRenderer.invoke(IPC.PostmanMockServerLogs),
  clearPostmanMockServerLogs: () =>
    ipcRenderer.invoke(IPC.PostmanMockServerLogsClear),
  connectWebSocket: (input) =>
    ipcRenderer.invoke(IPC.WebSocketConnect, input),
  sendWebSocket: (id, data) =>
    ipcRenderer.invoke(IPC.WebSocketSend, id, data),
  closeWebSocket: (id) => ipcRenderer.invoke(IPC.WebSocketClose, id),
  onWebSocketEvent: (id, handler) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: WebSocketEvent) => {
      if (payload.id === id) handler(payload)
    }
    ipcRenderer.on(IPC.WebSocketEvent, listener)
    return () => ipcRenderer.removeListener(IPC.WebSocketEvent, listener)
  },
  appCheckUpdate: () => ipcRenderer.invoke(IPC.AppCheckUpdate),
  openExternal: (url) => ipcRenderer.invoke(IPC.AppOpenExternal, url),
  setTitleBarTheme: (theme) =>
    ipcRenderer.invoke(IPC.AppSetTitleBarTheme, theme),
}

contextBridge.exposeInMainWorld('api', api)
