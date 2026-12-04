/**
 * Postman mode data model and Postman Collection v2.1 import/export.
 *
 * This module is intentionally environment-agnostic: it is bundled into both
 * the main process (which performs the actual HTTP calls and file IO) and the
 * renderer (which edits collections and renders requests).
 */

export const DEFAULT_HTTP_TIMEOUT_MS = 30_000

export const HTTP_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const

export type HttpMethodOption = (typeof HTTP_METHODS)[number]
export type HttpBodyLanguage = 'json' | 'text' | 'xml' | 'html'

/** Editable key/value pair used for query params, headers and form bodies. */
export interface HttpKeyValue {
  id: string
  key: string
  value: string
  enabled: boolean
  description?: string
}

export type HttpBody =
  | { mode: 'none' }
  | { mode: 'raw'; content: string; language: HttpBodyLanguage }
  | { mode: 'urlencoded'; items: HttpKeyValue[] }
  | { mode: 'formdata'; items: HttpKeyValue[] }
  | { mode: 'graphql'; query: string; variables: string }

export type HttpAuth =
  | { mode: 'none' }
  | { mode: 'bearer'; token: string }
  | { mode: 'basic'; username: string; password: string }
  | { mode: 'apikey'; key: string; value: string; in: 'header' | 'query' }

export interface HttpRequestSettings {
  /** false sends the request without validating the server certificate. */
  verifyTls: boolean
  timeoutMs: number
}

export interface HttpRequestDef {
  method: string
  /** Base URL without the query string; params live in `params`. */
  url: string
  params: HttpKeyValue[]
  headers: HttpKeyValue[]
  body: HttpBody
  auth: HttpAuth
  settings: HttpRequestSettings
}

export interface CollectionFolder {
  id: string
  kind: 'folder'
  name: string
  description: string
  items: CollectionNode[]
}

export interface CollectionRequestItem {
  id: string
  kind: 'request'
  name: string
  request: HttpRequestDef
}

export type CollectionNode = CollectionFolder | CollectionRequestItem

export interface PostmanCollection {
  id: string
  name: string
  description: string
  /** Collection-level variables (`{{baseUrl}}` and friends). */
  variables: HttpKeyValue[]
  items: CollectionNode[]
  createdAt: number
  updatedAt: number
}

export interface PendingRequestRef {
  collectionId: string
  requestId: string
}

/** One response header; duplicates are preserved. */
export interface HttpHeaderPair {
  key: string
  value: string
}

export interface HttpResponseData {
  status: number
  statusText: string
  headers: HttpHeaderPair[]
  /** UTF-8 view of the body; only meaningful when `binary` is false. */
  body: string
  /** Base64 body for binary content (images, archives, ...). */
  bodyBase64: string | null
  binary: boolean
  contentType: string
  truncated: boolean
  sizeBytes: number
  durationMs: number
  finalUrl: string
  redirects: number
}

/* -------------------------------------------------------------------------- */
/* Constructors and ids                                                        */
/* -------------------------------------------------------------------------- */

let idSequence = 0

export function newPostmanId(prefix = 'pm'): string {
  idSequence = (idSequence + 1) % 1_000_000
  const random = Math.random().toString(36).slice(2, 10)
  return `${prefix}_${Date.now().toString(36)}${idSequence.toString(36)}${random}`
}

export function makeKeyValue(
  key = '',
  value = '',
  enabled = true,
  description?: string,
): HttpKeyValue {
  return { id: newPostmanId('kv'), key, value, enabled, description }
}

export function emptyHttpRequest(): HttpRequestDef {
  return {
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    body: { mode: 'none' },
    auth: { mode: 'none' },
    settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
  }
}

export function makeRequestItem(
  name: string,
  request: HttpRequestDef = emptyHttpRequest(),
): CollectionRequestItem {
  return { id: newPostmanId('req'), kind: 'request', name, request }
}

export function makeFolder(
  name: string,
  items: CollectionNode[] = [],
): CollectionFolder {
  return {
    id: newPostmanId('fld'),
    kind: 'folder',
    name,
    description: '',
    items,
  }
}

export function createPostmanCollection(name: string): PostmanCollection {
  const now = Date.now()
  return {
    id: newPostmanId('col'),
    name,
    description: '',
    variables: [],
    items: [],
    createdAt: now,
    updatedAt: now,
  }
}

/* -------------------------------------------------------------------------- */
/* Collection tree helpers                                                     */
/* -------------------------------------------------------------------------- */

export function countRequests(nodes: CollectionNode[]): number {
  let total = 0
  for (const node of nodes) {
    if (node.kind === 'request') total += 1
    else total += countRequests(node.items)
  }
  return total
}

/** Depth-first list of every request in the tree. */
export function flattenRequests(nodes: CollectionNode[]): CollectionRequestItem[] {
  const result: CollectionRequestItem[] = []
  for (const node of nodes) {
    if (node.kind === 'request') result.push(node)
    else result.push(...flattenRequests(node.items))
  }
  return result
}

export function findNode(
  nodes: CollectionNode[],
  nodeId: string,
): CollectionNode | null {
  for (const node of nodes) {
    if (node.id === nodeId) return node
    if (node.kind === 'folder') {
      const found = findNode(node.items, nodeId)
      if (found) return found
    }
  }
  return null
}

export function findRequestItem(
  nodes: CollectionNode[],
  requestId: string,
): CollectionRequestItem | null {
  const node = findNode(nodes, requestId)
  return node?.kind === 'request' ? node : null
}

export function findRequestInCollections(
  collections: PostmanCollection[],
  requestId: string,
): { collection: PostmanCollection; item: CollectionRequestItem } | null {
  for (const collection of collections) {
    const item = findRequestItem(collection.items, requestId)
    if (item) return { collection, item }
  }
  return null
}

/** Immutably apply `fn` to the request with `requestId`, keeping the rest. */
export function mapRequestItem(
  nodes: CollectionNode[],
  requestId: string,
  fn: (item: CollectionRequestItem) => CollectionRequestItem,
): CollectionNode[] {
  return nodes.map((node) => {
    if (node.kind === 'request') {
      return node.id === requestId ? fn(node) : node
    }
    return { ...node, items: mapRequestItem(node.items, requestId, fn) }
  })
}

/** Insert a node into the root (`parentId === null`) or into a folder. */
export function insertNode(
  nodes: CollectionNode[],
  parentId: string | null,
  node: CollectionNode,
): CollectionNode[] {
  if (parentId === null) return [...nodes, node]
  return nodes.map((candidate) => {
    if (candidate.kind !== 'folder') return candidate
    if (candidate.id === parentId) {
      return { ...candidate, items: [...candidate.items, node] }
    }
    return { ...candidate, items: insertNode(candidate.items, parentId, node) }
  })
}

export function removeNode(
  nodes: CollectionNode[],
  nodeId: string,
): CollectionNode[] {
  return nodes
    .filter((node) => node.id !== nodeId)
    .map((node) =>
      node.kind === 'folder'
        ? { ...node, items: removeNode(node.items, nodeId) }
        : node,
    )
}

export function renameNode(
  nodes: CollectionNode[],
  nodeId: string,
  name: string,
): CollectionNode[] {
  return nodes.map((node) => {
    if (node.id === nodeId) return { ...node, name }
    if (node.kind === 'folder') {
      return { ...node, items: renameNode(node.items, nodeId, name) }
    }
    return node
  })
}

export function subtreeContainsId(node: CollectionNode, targetId: string): boolean {
  if (node.id === targetId) return true
  if (node.kind !== 'folder') return false
  return node.items.some((child) => subtreeContainsId(child, targetId))
}

export function collectionContainsNode(
  nodes: CollectionNode[],
  containerId: string | null,
  targetId: string,
): boolean {
  if (containerId === null) return findNode(nodes, targetId) !== null
  const container = findNode(nodes, containerId)
  return container !== null && subtreeContainsId(container, targetId)
}

/* -------------------------------------------------------------------------- */
/* URL and request preparation                                                 */
/* -------------------------------------------------------------------------- */

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

/** Encode a query component but leave Postman `{{variables}}` intact. */
function encodeQueryPart(value: string): string {
  return encodeURIComponent(value)
    .replace(/%7B%7B/gi, '{{')
    .replace(/%7D%7D/gi, '}}')
}

export function splitUrlQuery(url: string): { base: string; query: string } {
  const index = url.indexOf('?')
  if (index < 0) return { base: url, query: '' }
  return { base: url.slice(0, index), query: url.slice(index + 1) }
}

export function parseQueryString(query: string): HttpKeyValue[] {
  if (!query.trim()) return []
  return query
    .split('&')
    .filter((part) => part.length > 0)
    .map((part) => {
      const eq = part.indexOf('=')
      const key = eq >= 0 ? part.slice(0, eq) : part
      const value = eq >= 0 ? part.slice(eq + 1) : ''
      return makeKeyValue(safeDecode(key), safeDecode(value))
    })
}

export function buildUrl(request: HttpRequestDef): string {
  const { base, query } = splitUrlQuery(request.url.trim())
  const parts: string[] = []
  if (query) parts.push(query)
  for (const param of request.params) {
    if (!param.enabled || !param.key.trim()) continue
    parts.push(
      `${encodeQueryPart(param.key.trim())}=${encodeQueryPart(param.value)}`,
    )
  }
  return parts.length > 0 ? `${base}?${parts.join('&')}` : base
}

export function appendQueryPairs(
  url: string,
  pairs: Array<[string, string]>,
): string {
  if (pairs.length === 0) return url
  const { base, query } = splitUrlQuery(url)
  const parts: string[] = []
  if (query) parts.push(query)
  for (const [key, value] of pairs) {
    parts.push(`${encodeQueryPart(key)}=${encodeQueryPart(value)}`)
  }
  return parts.length > 0 ? `${base}?${parts.join('&')}` : base
}

/** Base64 without depending on Buffer (shared by main and renderer). */
export function base64Encode(value: string): string {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const bytes = new TextEncoder().encode(value)
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : undefined
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : undefined
    out += alphabet[b0 >> 2]
    out += alphabet[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)]
    out += b1 === undefined ? '=' : alphabet[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)]
    out += b2 === undefined ? '=' : alphabet[b2 & 0x3f]
  }
  return out
}

export type PreparedBody =
  | { kind: 'none' }
  | { kind: 'text'; text: string }
  | { kind: 'form'; fields: Array<{ key: string; value: string }> }

export interface PreparedHttpRequest {
  method: string
  url: string
  headers: Array<[string, string]>
  body: PreparedBody
  verifyTls: boolean
  timeoutMs: number
}

const CONTENT_TYPES: Record<HttpBodyLanguage, string> = {
  json: 'application/json',
  text: 'text/plain',
  xml: 'application/xml',
  html: 'text/html',
}

/**
 * Headers sent with the request: enabled user headers plus defaults implied by
 * the auth mode and body type. `basicAuthHeader` is disabled for cURL export so
 * the generator can emit `-u` instead of an Authorization header.
 */
export function resolveHeaders(
  request: HttpRequestDef,
  options?: { basicAuthHeader?: boolean },
): Array<[string, string]> {
  const headers: Array<[string, string]> = request.headers
    .filter((header) => header.enabled && header.key.trim())
    .map((header) => [header.key.trim(), header.value])

  const has = (name: string) =>
    headers.some(([key]) => key.toLowerCase() === name.toLowerCase())

  const auth = request.auth
  if (auth.mode === 'bearer' && !has('authorization')) {
    headers.push(['Authorization', `Bearer ${auth.token}`])
  } else if (
    auth.mode === 'basic' &&
    options?.basicAuthHeader !== false &&
    !has('authorization')
  ) {
    headers.push([
      'Authorization',
      `Basic ${base64Encode(`${auth.username}:${auth.password}`)}`,
    ])
  } else if (auth.mode === 'apikey' && auth.in === 'header' && !has(auth.key)) {
    headers.push([auth.key, auth.value])
  }

  const addContentType = (value: string) => {
    if (!has('content-type')) headers.push(['Content-Type', value])
  }
  const body = request.body
  if (body.mode === 'raw' && body.content !== '') {
    addContentType(CONTENT_TYPES[body.language])
  } else if (body.mode === 'urlencoded') {
    addContentType('application/x-www-form-urlencoded')
  } else if (body.mode === 'graphql') {
    addContentType('application/json')
  }
  return headers
}

export function buildRequestBody(request: HttpRequestDef): PreparedBody {
  const body = request.body
  switch (body.mode) {
    case 'none':
      return { kind: 'none' }
    case 'raw':
      return body.content === '' ? { kind: 'none' } : { kind: 'text', text: body.content }
    case 'urlencoded': {
      const pairs = body.items
        .filter((item) => item.enabled && item.key.trim())
        .map(
          (item) =>
            `${encodeQueryPart(item.key.trim())}=${encodeQueryPart(item.value)}`,
        )
      return pairs.length > 0
        ? { kind: 'text', text: pairs.join('&') }
        : { kind: 'none' }
    }
    case 'formdata': {
      const fields = body.items
        .filter((item) => item.enabled && item.key.trim())
        .map((item) => ({ key: item.key.trim(), value: item.value }))
      return fields.length > 0 ? { kind: 'form', fields } : { kind: 'none' }
    }
    case 'graphql': {
      let variables: unknown = {}
      if (body.variables.trim() !== '') {
        try {
          variables = JSON.parse(body.variables)
        } catch {
          throw new Error('GraphQL variables are not valid JSON')
        }
      }
      return {
        kind: 'text',
        text: JSON.stringify({ query: body.query, variables }),
      }
    }
  }
}

export function prepareHttpRequest(request: HttpRequestDef): PreparedHttpRequest {
  let url = buildUrl(request)
  if (request.auth.mode === 'apikey' && request.auth.in === 'query') {
    url = appendQueryPairs(url, [[request.auth.key, request.auth.value]])
  }
  const timeout = request.settings?.timeoutMs
  return {
    method: (request.method || 'GET').toUpperCase(),
    url,
    headers: resolveHeaders(request),
    body: buildRequestBody(request),
    verifyTls: request.settings?.verifyTls !== false,
    timeoutMs:
      typeof timeout === 'number' && timeout > 0
        ? timeout
        : DEFAULT_HTTP_TIMEOUT_MS,
  }
}

/** The final URL including query params and API-key-in-query auth. */
export function resolvedUrl(request: HttpRequestDef): string {
  return prepareHttpRequest(request).url
}

/* -------------------------------------------------------------------------- */
/* Postman Collection v2.1 import                                              */
/* -------------------------------------------------------------------------- */

type JsonObject = Record<string, unknown>

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return fallback
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function descriptionText(value: unknown): string {
  if (typeof value === 'string') return value
  if (isObject(value) && typeof value.content === 'string') return value.content
  return ''
}

function parseKeyValue(raw: unknown): HttpKeyValue | null {
  if (!isObject(raw)) return null
  if (typeof raw.key !== 'string' && typeof raw.key !== 'number') return null
  return {
    id: newPostmanId('kv'),
    key: asString(raw.key),
    value: asString(raw.value),
    enabled: raw.disabled !== true,
    description: asString(raw.description) || undefined,
  }
}

function parseKeyValueArray(raw: unknown): HttpKeyValue[] {
  return asArray(raw)
    .map(parseKeyValue)
    .filter((item): item is HttpKeyValue => item !== null)
}

function parseRequestUrl(raw: unknown): {
  url: string
  params: HttpKeyValue[]
} {
  let rawUrl = ''
  let queryItems: HttpKeyValue[] | null = null

  if (typeof raw === 'string') {
    rawUrl = raw
  } else if (isObject(raw)) {
    rawUrl = asString(raw.raw)
    if (!rawUrl) {
      const protocol = asString(raw.protocol, 'https')
      const host = Array.isArray(raw.host)
        ? raw.host.map((part) => asString(part)).filter(Boolean).join('.')
        : asString(raw.host)
      const path = Array.isArray(raw.path)
        ? raw.path.map((part) => asString(part)).join('/')
        : asString(raw.path)
      if (host) rawUrl = `${protocol}://${host}${path ? `/${path}` : ''}`
      else rawUrl = path
    }
    if (Array.isArray(raw.query)) {
      queryItems = parseKeyValueArray(raw.query)
    }
  }

  const { base, query } = splitUrlQuery(rawUrl)
  let params: HttpKeyValue[]
  if (queryItems && queryItems.length > 0) {
    params = queryItems
  } else if (query) {
    params = parseQueryString(query)
  } else {
    params = []
  }
  return { url: base, params }
}

function parseRequestBody(raw: unknown): HttpBody {
  if (!isObject(raw)) return { mode: 'none' }
  const mode = asString(raw.mode)

  if (mode === 'raw') {
    const options = isObject(raw.options) ? raw.options : null
    const rawOptions =
      options && isObject(options.raw) ? options.raw : null
    const language = asString(rawOptions?.language, 'text').toLowerCase()
    return {
      mode: 'raw',
      content: asString(raw.raw),
      language:
        language === 'json' || language === 'xml' || language === 'html'
          ? language
          : 'text',
    }
  }

  if (mode === 'urlencoded') {
    return { mode: 'urlencoded', items: parseKeyValueArray(raw.urlencoded) }
  }

  if (mode === 'formdata') {
    const items: HttpKeyValue[] = []
    for (const entry of asArray(raw.formdata)) {
      if (!isObject(entry)) continue
      // File parts cannot be represented or replayed; skip them on import.
      if (asString(entry.type) === 'file') continue
      items.push({
        id: newPostmanId('kv'),
        key: asString(entry.key),
        value: asString(entry.value),
        enabled: entry.disabled !== true,
      })
    }
    return { mode: 'formdata', items }
  }

  if (mode === 'graphql') {
    const graphql = isObject(raw.graphql) ? raw.graphql : null
    const variables = graphql?.variables
    return {
      mode: 'graphql',
      query: asString(graphql?.query),
      variables:
        typeof variables === 'string'
          ? variables
          : variables
            ? JSON.stringify(variables, null, 2)
            : '',
    }
  }

  return { mode: 'none' }
}

function authValue(
  collection: unknown,
  containerKey: string,
  key: string,
): string {
  const container = isObject(collection) ? collection : null
  const direct = container?.[key]
  if (typeof direct === 'string') return direct
  const entries = container ? asArray(container[containerKey]) : []
  for (const entry of entries) {
    if (isObject(entry) && asString(entry.key) === key) {
      return asString(entry.value)
    }
  }
  return ''
}

function parseRequestAuth(raw: unknown): HttpAuth {
  if (!isObject(raw)) return { mode: 'none' }
  switch (asString(raw.type).toLowerCase()) {
    case 'bearer': {
      const token = authValue(raw, 'bearer', 'token')
      return token === '' ? { mode: 'none' } : { mode: 'bearer', token }
    }
    case 'basic':
      return {
        mode: 'basic',
        username: authValue(raw, 'basic', 'username'),
        password: authValue(raw, 'basic', 'password'),
      }
    case 'apikey': {
      const key = authValue(raw, 'apikey', 'key')
      if (key === '') return { mode: 'none' }
      return {
        mode: 'apikey',
        key,
        value: authValue(raw, 'apikey', 'value'),
        in: authValue(raw, 'apikey', 'in') === 'query' ? 'query' : 'header',
      }
    }
    default:
      return { mode: 'none' }
  }
}

function parseRequest(raw: unknown): HttpRequestDef | null {
  if (typeof raw === 'string') {
    const { url, params } = parseRequestUrl(raw)
    return { ...emptyHttpRequest(), url, params }
  }
  if (!isObject(raw)) return null

  const { url, params } = parseRequestUrl(raw.url)
  return {
    method: asString(raw.method, 'GET').toUpperCase() || 'GET',
    url,
    params,
    headers: parseKeyValueArray(raw.header),
    body: parseRequestBody(raw.body),
    auth: parseRequestAuth(raw.auth),
    settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
  }
}

function parseItems(rawItems: unknown[]): CollectionNode[] {
  const nodes: CollectionNode[] = []
  for (const entry of rawItems) {
    if (!isObject(entry)) continue
    const name = asString(entry.name, 'Untitled').trim() || 'Untitled'
    const hasFolderItems = Array.isArray(entry.item)

    if (hasFolderItems || entry.request === undefined) {
      nodes.push({
        id: newPostmanId('fld'),
        kind: 'folder',
        name,
        description: descriptionText(entry.description),
        items: parseItems(asArray(entry.item)),
      })
      continue
    }

    const request = parseRequest(entry.request)
    if (request) {
      nodes.push({
        id: newPostmanId('req'),
        kind: 'request',
        name,
        request,
      })
    }
  }
  return nodes
}

/** Parse one Postman Collection v2.1 object. Throws on malformed input. */
export function parsePostmanCollection(input: unknown): PostmanCollection {
  if (!isObject(input)) {
    throw new Error('Not a Postman collection: expected a JSON object')
  }
  const info = isObject(input.info) ? input.info : null
  if (!info && !Array.isArray(input.item)) {
    throw new Error('Not a Postman collection: missing "info" and "item"')
  }

  const now = Date.now()
  return {
    id: asString(info?._postman_id) || newPostmanId('col'),
    name:
      asString(info?.name, 'Imported collection').trim() || 'Imported collection',
    description: descriptionText(info?.description),
    variables: parseKeyValueArray(input.variable),
    items: parseItems(asArray(input.item)),
    createdAt: now,
    updatedAt: now,
  }
}

/* -------------------------------------------------------------------------- */
/* Postman Collection v2.1 export                                              */
/* -------------------------------------------------------------------------- */

function exportKeyValue(item: HttpKeyValue): Record<string, unknown> {
  return {
    key: item.key,
    value: item.value,
    type: 'text',
    ...(item.description ? { description: item.description } : {}),
    ...(item.enabled ? {} : { disabled: true }),
  }
}

function exportBody(body: HttpBody): Record<string, unknown> | undefined {
  switch (body.mode) {
    case 'none':
      return undefined
    case 'raw':
      return {
        mode: 'raw',
        raw: body.content,
        options: { raw: { language: body.language } },
      }
    case 'urlencoded':
      return {
        mode: 'urlencoded',
        urlencoded: body.items.map(exportKeyValue),
      }
    case 'formdata':
      return {
        mode: 'formdata',
        formdata: body.items.map((item) => ({
          ...exportKeyValue(item),
          type: 'text',
        })),
      }
    case 'graphql':
      return {
        mode: 'graphql',
        graphql: { query: body.query, variables: body.variables },
      }
  }
}

function exportAuth(auth: HttpAuth): Record<string, unknown> {
  switch (auth.mode) {
    case 'none':
      return { type: 'noauth' }
    case 'bearer':
      return {
        type: 'bearer',
        bearer: [{ key: 'token', value: auth.token, type: 'string' }],
      }
    case 'basic':
      return {
        type: 'basic',
        basic: [
          { key: 'username', value: auth.username, type: 'string' },
          { key: 'password', value: auth.password, type: 'string' },
        ],
      }
    case 'apikey':
      return {
        type: 'apikey',
        apikey: [
          { key: 'key', value: auth.key, type: 'string' },
          { key: 'value', value: auth.value, type: 'string' },
          { key: 'in', value: auth.in, type: 'string' },
        ],
      }
  }
}

function exportRequest(request: HttpRequestDef): Record<string, unknown> {
  const body = exportBody(request.body)
  return {
    method: request.method,
    header: request.headers.map(exportKeyValue),
    url: {
      raw: buildUrl(request),
      query: request.params.map(exportKeyValue),
    },
    ...(body ? { body } : {}),
    auth: exportAuth(request.auth),
  }
}

function exportNode(node: CollectionNode): Record<string, unknown> {
  if (node.kind === 'folder') {
    return {
      name: node.name,
      ...(node.description ? { description: node.description } : {}),
      item: node.items.map(exportNode),
    }
  }
  return {
    name: node.name,
    request: exportRequest(node.request),
    response: [],
  }
}

/** Serialize a collection in the Postman Collection v2.1 format. */
export function exportPostmanCollection(
  collection: PostmanCollection,
): Record<string, unknown> {
  return {
    info: {
      _postman_id: collection.id,
      name: collection.name,
      ...(collection.description
        ? { description: collection.description }
        : {}),
      schema:
        'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: collection.items.map(exportNode),
    variable: collection.variables.map(exportKeyValue),
  }
}

function cloneKeyValue(item: HttpKeyValue): HttpKeyValue {
  return { ...item, id: newPostmanId('kv') }
}

function cloneNodes(nodes: CollectionNode[]): CollectionNode[] {
  return nodes.map((node) => {
    if (node.kind === 'folder') {
      return { ...node, id: newPostmanId('fld'), items: cloneNodes(node.items) }
    }
    return { ...node, id: newPostmanId('req') }
  })
}

/**
 * Give an imported collection fresh ids so importing the same file twice (or
 * importing an export of our own collection) never collides.
 */
export function cloneCollectionWithNewIds(
  collection: PostmanCollection,
): PostmanCollection {
  const now = Date.now()
  return {
    ...collection,
    id: newPostmanId('col'),
    variables: collection.variables.map(cloneKeyValue),
    items: cloneNodes(collection.items),
    createdAt: now,
    updatedAt: now,
  }
}
