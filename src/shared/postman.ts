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
  /**
   * Variable secretness. `secret` values are masked in the editor while still
   * resolving normally in requests; ignored for headers/params.
   */
  type?: 'default' | 'secret'
}

/**
 * Request body.
 *
 * `source` keeps the body the user actually authored. Switching the body type
 * always converts from that original instead of from a previous conversion, so
 * `raw → GraphQL → form-data` converts the raw body and `raw → GraphQL → raw`
 * restores the original text. It is never sent and never exported.
 */
export type HttpBody =
  | { mode: 'none'; previous?: HttpBody }
  | { mode: 'raw'; content: string; language: HttpBodyLanguage; source?: HttpBody }
  | { mode: 'urlencoded'; items: HttpKeyValue[]; source?: HttpBody }
  | { mode: 'formdata'; items: HttpKeyValue[]; source?: HttpBody }
  | { mode: 'graphql'; query: string; variables: string; source?: HttpBody }

export type HttpAuth =
  | { mode: 'inherit' }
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
  inheritSettings?: boolean
  preRequestScript?: string
  postResponseScript?: string
}

export interface CollectionFolder {
  id: string
  kind: 'folder'
  name: string
  description: string
  variables?: HttpKeyValue[]
  auth?: HttpAuth
  settings?: HttpRequestSettings
  preRequestScript?: string
  postResponseScript?: string
  items: CollectionNode[]
}

/**
 * Saved response ("example") attached to a request. The mock server serves the
 * matching example instead of calling the real endpoint.
 */
export interface MockResponseExample {
  id: string
  name: string
  status: number
  statusText: string
  /** Response headers; hop-by-hop headers are dropped when serving. */
  headers: HttpHeaderPair[]
  /** Response body: UTF-8 text, or base64 when `binary` is true. */
  body: string
  binary: boolean
  createdAt: number
  updatedAt: number
}

export interface CollectionRequestItem {
  id: string
  kind: 'request'
  name: string
  request: HttpRequestDef
  /** Saved responses served by the mock server. */
  examples?: MockResponseExample[]
}

export type CollectionNode = CollectionFolder | CollectionRequestItem

/** A named set of variables that can be activated to override lower scopes. */
export interface PostmanEnvironment {
  id: string
  name: string
  variables: HttpKeyValue[]
}

export interface PostmanCollection {
  id: string
  name: string
  description: string
  /** Collection-level variables (`{{baseUrl}}` and friends). */
  variables: HttpKeyValue[]
  auth?: HttpAuth
  settings?: HttpRequestSettings
  preRequestScript?: string
  postResponseScript?: string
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

/**
 * Phase breakdown for the final response, in milliseconds. The phases cover the
 * last hop (after any redirects); `totalMs` covers the whole exchange
 * including redirects. Present for freshly sent requests only.
 */
export interface HttpResponseTimings {
  dnsMs: number
  tcpMs: number
  tlsMs: number
  waitingMs: number
  downloadMs: number
  totalMs: number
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
  /** Phase timings for the last hop; absent on older persisted responses. */
  timings?: HttpResponseTimings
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

/** Runtime shape check shared by persistence and the renderer's storage helpers. */
export function isPostmanKeyValue(value: unknown): value is HttpKeyValue {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<HttpKeyValue>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.key === 'string' &&
    typeof candidate.value === 'string' &&
    typeof candidate.enabled === 'boolean'
  )
}

/** Runtime shape check for a persisted environment definition. */
export function isPostmanEnvironment(value: unknown): value is PostmanEnvironment {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PostmanEnvironment>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    Array.isArray(candidate.variables)
  )
}

export function emptyHttpRequest(): HttpRequestDef {
  return {
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    body: { mode: 'none' },
    auth: { mode: 'none' },
    settings: { verifyTls: false, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
    inheritSettings: true,
  }
}

export function makeRequestItem(
  name: string,
  request: HttpRequestDef = emptyHttpRequest(),
): CollectionRequestItem {
  return { id: newPostmanId('req'), kind: 'request', name, request }
}

/** Runtime shape check for a persisted mock example. */
export function isMockExample(value: unknown): value is MockResponseExample {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<MockResponseExample>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.status === 'number' &&
    Array.isArray(candidate.headers) &&
    typeof candidate.body === 'string'
  )
}

export function makeMockExample(
  name: string,
  init: Partial<Omit<MockResponseExample, 'id' | 'createdAt' | 'updatedAt'>> = {},
): MockResponseExample {
  const now = Date.now()
  return {
    id: newPostmanId('ex'),
    name: name.trim() || 'Example',
    status: init.status ?? 200,
    statusText: init.statusText ?? '',
    headers: (init.headers ?? []).map((header) => ({ ...header })),
    body: init.body ?? '',
    binary: init.binary ?? false,
    createdAt: now,
    updatedAt: now,
  }
}

/** Build a mock example from a response captured in the response panel. */
export function exampleFromResponse(
  name: string,
  response: HttpResponseData,
): MockResponseExample {
  const binary = response.binary && response.bodyBase64 !== null
  return makeMockExample(name, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
      .filter((header) => header.key.trim() !== '')
      .map((header) => ({ key: header.key, value: header.value })),
    body: binary ? response.bodyBase64 ?? '' : response.body,
    binary,
  })
}

function cloneMockExample(example: MockResponseExample): MockResponseExample {
  const now = Date.now()
  return {
    ...example,
    id: newPostmanId('ex'),
    headers: example.headers.map((header) => ({ ...header })),
    createdAt: now,
    updatedAt: now,
  }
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
    variables: [],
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
    auth: { mode: 'none' },
    settings: { verifyTls: false, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
    items: [],
    createdAt: now,
    updatedAt: now,
  }
}

/* -------------------------------------------------------------------------- */
/* Variables                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Variables available while expanding `{{name}}` placeholders. Collection
 * variables take precedence over global ones, matching Postman.
 */
export interface PostmanVariableScope {
  /** Application-wide variables shared by every collection. */
  globals?: HttpKeyValue[]
  /** Variables from the currently selected environment. */
  environment?: HttpKeyValue[]
  /** Variables defined on the collection that owns the request. */
  collection?: HttpKeyValue[]
  /** Variables defined by containing folders, ordered outermost to innermost. */
  folders?: HttpKeyValue[][]
  /**
   * Dataset row values for the current collection-run iteration. They
   * override every scope except request-local variables, matching Postman's
   * data-variable precedence.
   */
  data?: HttpKeyValue[]
  /** Request-local variables, which have the highest Postman scope precedence. */
  local?: HttpKeyValue[]
}

export interface ResolveVariablesOptions {
  /**
   * Expand Postman dynamic variables such as `{{$guid}}` and `{{$timestamp}}`.
   * Keep this off for previews and cURL export so repeated renders are stable.
   */
  dynamic?: boolean
}

export interface ResolvedText {
  text: string
  /** Names of static variables that had no value, in order of appearance. */
  unresolved: string[]
}

export interface ResolvedHttpRequest {
  request: HttpRequestDef
  unresolved: string[]
}

/** Dynamic variables supported by {@link resolveVariables}. */
export const DYNAMIC_VARIABLES = [
  '$guid',
  '$randomUUID',
  '$timestamp',
  '$isoTimestamp',
  '$randomInt',
  '$randomAlphaNumeric',
  '$randomBoolean',
  '$randomEmail',
  '$randomFirstName',
  '$randomLastName',
  '$randomFullName',
  '$randomUserName',
  '$randomPassword',
  '$randomCity',
  '$randomCountry',
  '$randomStreetAddress',
  '$randomZipCode',
  '$randomPhoneNumber',
  '$randomWord',
  '$randomWords',
  '$randomJobTitle',
  '$randomColor',
  '$randomHexColor',
  '$randomIP',
  '$randomIPV6',
  '$randomUserAgent',
  '$randomCurrencyCode',
  '$randomCurrencyName',
  '$randomPrice',
  '$randomProductName',
  '$randomProductAdjective',
  '$randomProductMaterial',
  '$randomBankAccount',
  '$randomCreditCardMask',
  '$randomDatePast',
  '$randomDateFuture',
  '$randomDateRecent',
  '$randomMonth',
  '$randomAbbreviation',
] as const

const DYNAMIC_VARIABLE_SET: ReadonlySet<string> = new Set(DYNAMIC_VARIABLES)

/** `{{name}}` with optional inner whitespace; names cannot contain braces. */
const VARIABLE_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g
const MAX_VARIABLE_DEPTH = 10

const FIRST_NAMES = [
  'Alex',
  'Jordan',
  'Taylor',
  'Morgan',
  'Casey',
  'Riley',
  'Jamie',
  'Avery',
  'Parker',
  'Quinn',
]
const LAST_NAMES = [
  'Smith',
  'Johnson',
  'Lee',
  'Brown',
  'Garcia',
  'Miller',
  'Davis',
  'Wilson',
  'Moore',
  'Clark',
]
const CITIES = ['Berlin', 'Paris', 'Tokyo', 'Austin', 'Toronto', 'Lisbon', 'Oslo']
const COUNTRIES = ['Germany', 'France', 'Japan', 'USA', 'Canada', 'Portugal', 'Norway']
const WORDS = [
  'alpha',
  'bravo',
  'charlie',
  'delta',
  'echo',
  'foxtrot',
  'golf',
  'hotel',
  'india',
]
const COLORS = ['red', 'green', 'blue', 'yellow', 'purple', 'orange', 'teal']
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const JOB_TITLES = [
  'Software Engineer',
  'Product Manager',
  'Designer',
  'Data Analyst',
  'Technical Writer',
]
const PRODUCT_ADJECTIVES = ['Small', 'Ergonomic', 'Rustic', 'Sleek', 'Handcrafted']
const PRODUCT_MATERIALS = ['Steel', 'Wood', 'Cotton', 'Plastic', 'Granite']
const PRODUCT_NAMES = ['Chair', 'Table', 'Lamp', 'Keyboard', 'Bottle']
const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0',
]
const CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF']
const CURRENCY_NAMES = ['US Dollar', 'Euro', 'Pound Sterling', 'Yen', 'Swiss Franc']
const ABBREVIATIONS = ['ABC', 'XYZ', 'API', 'HTTP', 'JSON']

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function randomItem<T>(items: readonly T[]): T {
  return items[randomInt(0, items.length - 1)]
}

function randomHex(length: number): string {
  let out = ''
  for (let index = 0; index < length; index += 1) {
    out += randomInt(0, 15).toString(16)
  }
  return out
}

function randomGuid(): string {
  const hex = randomHex(32)
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${'89ab'[randomInt(0, 3)]}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}

function randomDateWithin(fromMs: number, toMs: number): string {
  return new Date(fromMs + Math.random() * (toMs - fromMs)).toISOString()
}

/** Return a fresh value for a dynamic variable, or `null` when unknown. */
function generateDynamicVariable(name: string): string | null {
  const now = Date.now()
  switch (name) {
    case '$guid':
    case '$randomUUID':
      return randomGuid()
    case '$timestamp':
      return String(Math.floor(now / 1000))
    case '$isoTimestamp':
      return new Date(now).toISOString()
    case '$randomInt':
      return String(randomInt(0, 1000))
    case '$randomAlphaNumeric':
      return 'abcdefghijklmnopqrstuvwxyz0123456789'[randomInt(0, 35)]
    case '$randomBoolean':
      return Math.random() < 0.5 ? 'true' : 'false'
    case '$randomEmail':
      return `${randomItem(FIRST_NAMES).toLowerCase()}.${randomItem(LAST_NAMES).toLowerCase()}${randomInt(1, 99)}@example.com`
    case '$randomFirstName':
      return randomItem(FIRST_NAMES)
    case '$randomLastName':
      return randomItem(LAST_NAMES)
    case '$randomFullName':
      return `${randomItem(FIRST_NAMES)} ${randomItem(LAST_NAMES)}`
    case '$randomUserName':
      return `${randomItem(FIRST_NAMES).toLowerCase()}${randomInt(1, 999)}`
    case '$randomPassword':
      return randomHex(16)
    case '$randomCity':
      return randomItem(CITIES)
    case '$randomCountry':
      return randomItem(COUNTRIES)
    case '$randomStreetAddress':
      return `${randomInt(1, 9999)} ${randomItem(LAST_NAMES)} Street`
    case '$randomZipCode':
      return String(randomInt(10000, 99999))
    case '$randomPhoneNumber':
      return `+1${randomInt(200, 999)}${randomInt(100, 999)}${randomInt(1000, 9999)}`
    case '$randomWord':
      return randomItem(WORDS)
    case '$randomWords':
      return `${randomItem(WORDS)} ${randomItem(WORDS)} ${randomItem(WORDS)}`
    case '$randomJobTitle':
      return randomItem(JOB_TITLES)
    case '$randomColor':
      return randomItem(COLORS)
    case '$randomHexColor':
      return `#${randomHex(6)}`
    case '$randomIP':
      return `${randomInt(1, 255)}.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`
    case '$randomIPV6':
      return Array.from({ length: 8 }, () => randomHex(4)).join(':')
    case '$randomUserAgent':
      return randomItem(USER_AGENTS)
    case '$randomCurrencyCode':
      return randomItem(CURRENCY_CODES)
    case '$randomCurrencyName':
      return randomItem(CURRENCY_NAMES)
    case '$randomPrice':
      return `${randomInt(1, 999)}.${String(randomInt(0, 99)).padStart(2, '0')}`
    case '$randomProductName':
      return `${randomItem(PRODUCT_ADJECTIVES)} ${randomItem(PRODUCT_NAMES)}`
    case '$randomProductAdjective':
      return randomItem(PRODUCT_ADJECTIVES)
    case '$randomProductMaterial':
      return randomItem(PRODUCT_MATERIALS)
    case '$randomBankAccount':
      return String(randomInt(10000000, 99999999))
    case '$randomCreditCardMask':
      return `****${randomInt(1000, 9999)}`
    case '$randomDatePast':
      return randomDateWithin(now - 365 * 86_400_000, now)
    case '$randomDateFuture':
      return randomDateWithin(now, now + 365 * 86_400_000)
    case '$randomDateRecent':
      return randomDateWithin(now - 86_400_000, now)
    case '$randomMonth':
      return randomItem(MONTHS)
    case '$randomAbbreviation':
      return randomItem(ABBREVIATIONS)
    default:
      return null
  }
}

function buildVariableMap(scope: PostmanVariableScope): Map<string, string> {
  const map = new Map<string, string>()
  const add = (items: HttpKeyValue[] | undefined): void => {
    for (const item of items ?? []) {
      const key = item.key.trim()
      if (!item.enabled || key === '') continue
      map.set(key, item.value)
    }
  }
  // Later entries win: collection variables override globals, the active
  // environment overrides collection variables, and dataset row values
  // (collection runs) override everything except request-local variables,
  // matching Postman precedence.
  add(scope.globals)
  add(scope.collection)
  for (const folder of scope.folders ?? []) add(folder)
  add(scope.environment)
  add(scope.data)
  add(scope.local)
  return map
}

function expandTemplate(
  template: string,
  map: Map<string, string>,
  expandDynamic: boolean,
  unresolved: Set<string>,
  stack: Set<string>,
): string {
  return template.replace(
    VARIABLE_PATTERN,
    (match: string, captured: string): string => {
      const name = captured.trim()
      if (name === '') return match
      if (DYNAMIC_VARIABLE_SET.has(name)) {
        if (!expandDynamic) return match
        return generateDynamicVariable(name) ?? match
      }
      const raw = map.get(name)
      if (raw === undefined) {
        unresolved.add(name)
        return match
      }
      // Guard against self-references and long variable chains.
      if (stack.has(name) || stack.size >= MAX_VARIABLE_DEPTH) return raw
      stack.add(name)
      const expanded = expandTemplate(raw, map, expandDynamic, unresolved, stack)
      stack.delete(name)
      return expanded
    },
  )
}

/**
 * Expand `{{name}}` placeholders in a string using Postman variable syntax.
 * Resolved values are expanded recursively; unknown variables are left as-is
 * and reported in `unresolved`.
 */
export function resolveVariables(
  template: string,
  scope: PostmanVariableScope,
  options: ResolveVariablesOptions = {},
): ResolvedText {
  if (!template.includes('{{')) return { text: template, unresolved: [] }
  const unresolved = new Set<string>()
  const text = expandTemplate(
    template,
    buildVariableMap(scope),
    options.dynamic === true,
    unresolved,
    new Set<string>(),
  )
  return { text, unresolved: [...unresolved] }
}

/** Value shown when previewing a single `{{name}}` placeholder in the UI. */
export interface VariablePreview {
  /** Value with nested static placeholders expanded where possible. */
  value: string
  /** The name is a dynamic variable generated on each send. */
  dynamic: boolean
}

/**
 * Resolve a single `{{name}}` placeholder for UI previews such as hover
 * tooltips. Returns `undefined` for names that no scope defines so callers
 * can stay quiet instead of showing an empty popup.
 */
export function previewVariable(
  scope: PostmanVariableScope,
  name: string,
): VariablePreview | undefined {
  const trimmed = name.trim()
  if (trimmed === '') return undefined
  if (DYNAMIC_VARIABLE_SET.has(trimmed)) return { value: '', dynamic: true }
  const raw = buildVariableMap(scope).get(trimmed)
  if (raw === undefined) return undefined
  return {
    value: resolveVariables(raw, scope, { dynamic: false }).text,
    dynamic: false,
  }
}

/** Where a resolved variable value originates. */
export type VariableSource =
  | 'dynamic'
  | 'local'
  | 'data'
  | 'environment'
  | 'collection'
  | 'folder'
  | 'global'
  | undefined

/**
 * Determine which scope defines a variable so the UI can open the right editor.
 * Returns the source name and, for folders, the 0-based index (outermost = 0).
 */
export function findVariableSource(
  scope: PostmanVariableScope,
  name: string,
): { source: VariableSource; folderIndex?: number } | undefined {
  const trimmed = name.trim()
  if (trimmed === '') return undefined
  if (DYNAMIC_VARIABLE_SET.has(trimmed)) return { source: 'dynamic' }

  const findIn = (items: HttpKeyValue[] | undefined): boolean => {
    for (const item of items ?? []) {
      if (item.enabled && item.key.trim() === trimmed) return true
    }
    return false
  }

  if (findIn(scope.local)) return { source: 'local' }
  if (findIn(scope.data)) return { source: 'data' }
  if (findIn(scope.environment)) return { source: 'environment' }
  if (findIn(scope.collection)) return { source: 'collection' }
  const folders = scope.folders ?? []
  for (let i = folders.length - 1; i >= 0; i--) {
    if (findIn(folders[i])) return { source: 'folder', folderIndex: i }
  }
  if (findIn(scope.globals)) return { source: 'global' }
  return undefined
}

/** Expand variables in every string field of a request definition. */
export function resolveRequestVariables(
  request: HttpRequestDef,
  scope: PostmanVariableScope,
  options: ResolveVariablesOptions = {},
): ResolvedHttpRequest {
  const unresolved = new Set<string>()
  const resolve = (value: string): string => {
    const result = resolveVariables(value, scope, options)
    for (const name of result.unresolved) unresolved.add(name)
    return result.text
  }
  const resolveItems = (items: HttpKeyValue[]): HttpKeyValue[] =>
    items.map((item) => ({
      ...item,
      key: resolve(item.key),
      value: resolve(item.value),
    }))

  const body = request.body
  let resolvedBody: HttpBody
  switch (body.mode) {
    case 'none':
      resolvedBody = body
      break
    case 'raw':
      resolvedBody = { ...body, content: resolve(body.content) }
      break
    case 'urlencoded':
    case 'formdata':
      resolvedBody = { ...body, items: resolveItems(body.items) }
      break
    case 'graphql':
      resolvedBody = {
        ...body,
        query: resolve(body.query),
        variables: resolve(body.variables),
      }
      break
  }

  const auth = request.auth
  let resolvedAuth: HttpAuth
  switch (auth.mode) {
    case 'inherit':
      resolvedAuth = auth
      break
    case 'none':
      resolvedAuth = auth
      break
    case 'bearer':
      resolvedAuth = { ...auth, token: resolve(auth.token) }
      break
    case 'basic':
      resolvedAuth = {
        ...auth,
        username: resolve(auth.username),
        password: resolve(auth.password),
      }
      break
    case 'apikey':
      resolvedAuth = {
        ...auth,
        key: resolve(auth.key),
        value: resolve(auth.value),
      }
      break
  }

  return {
    request: {
      ...request,
      url: resolve(request.url),
      params: resolveItems(request.params),
      headers: resolveItems(request.headers),
      body: resolvedBody,
      auth: resolvedAuth,
    },
    unresolved: [...unresolved],
  }
}

/** Render unresolved variable names as `{{name}}` for user-facing messages. */
export function formatUnresolvedVariables(names: string[]): string {
  return names.map((name) => `{{${name}}}`).join(', ')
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

/** Folder ancestors of a node, ordered from the collection root to its parent. */
export function findParentFolders(
  nodes: CollectionNode[],
  nodeId: string,
  ancestors: CollectionFolder[] = [],
): CollectionFolder[] | null {
  for (const node of nodes) {
    if (node.id === nodeId) return ancestors
    if (node.kind === 'folder') {
      const found = findParentFolders(node.items, nodeId, [...ancestors, node])
      if (found) return found
    }
  }
  return null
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

function insertNodeAt(
  nodes: CollectionNode[],
  parentId: string | null,
  index: number,
  node: CollectionNode,
): CollectionNode[] | null {
  if (parentId === null) {
    const next = [...nodes]
    next.splice(Math.max(0, Math.min(index, next.length)), 0, node)
    return next
  }
  let inserted = false
  const next = nodes.map((candidate) => {
    if (candidate.kind !== 'folder') return candidate
    if (candidate.id === parentId) {
      inserted = true
      const items = [...candidate.items]
      items.splice(Math.max(0, Math.min(index, items.length)), 0, node)
      return { ...candidate, items }
    }
    const items = insertNodeAt(candidate.items, parentId, index, node)
    if (items) {
      inserted = true
      return { ...candidate, items }
    }
    return candidate
  })
  return inserted ? next : null
}

/** Move a node to a sibling position or into a folder; invalid cycles are rejected. */
export function moveNode(
  nodes: CollectionNode[],
  nodeId: string,
  parentId: string | null,
  index: number,
): CollectionNode[] | null {
  const source = findNode(nodes, nodeId)
  if (!source || source.id === parentId) return null
  if (parentId !== null) {
    const parent = findNode(nodes, parentId)
    if (!parent || parent.kind !== 'folder' || subtreeContainsId(source, parentId)) {
      return null
    }
  }

  function locate(
    items: CollectionNode[],
    targetId: string,
    parent: string | null,
  ): { parentId: string | null; index: number } | null {
    const foundIndex = items.findIndex((item) => item.id === targetId)
    if (foundIndex >= 0) return { parentId: parent, index: foundIndex }
    for (const item of items) {
      if (item.kind === 'folder') {
        const found = locate(item.items, targetId, item.id)
        if (found) return found
      }
    }
    return null
  }

  const location = locate(nodes, nodeId, null)
  if (!location) return null
  const remaining = removeNode(nodes, nodeId)
  const insertionIndex =
    location.parentId === parentId && location.index < index ? index - 1 : index
  return insertNodeAt(remaining, parentId, insertionIndex, source)
}

export function moveNodeBetweenTrees(
  sourceNodes: CollectionNode[],
  targetNodes: CollectionNode[],
  nodeId: string,
  parentId: string | null,
  index: number,
): { sourceNodes: CollectionNode[]; targetNodes: CollectionNode[] } | null {
  const source = findNode(sourceNodes, nodeId)
  if (!source) return null
  if (
    parentId !== null &&
    findNode(targetNodes, parentId)?.kind !== 'folder'
  ) {
    return null
  }
  const nextTarget = insertNodeAt(targetNodes, parentId, index, source)
  if (!nextTarget) return null
  return {
    sourceNodes: removeNode(sourceNodes, nodeId),
    targetNodes: nextTarget,
  }
}

/** Deep-copy a collection node and give it fresh ids at every level. */
export function cloneNodeWithNewIds(node: CollectionNode): CollectionNode {
  const duplicate = cloneNodes([node])[0]
  return { ...duplicate, name: `${duplicate.name} copy` }
}

/** Insert a cloned node immediately after its source at the same tree level. */
export function duplicateNode(
  nodes: CollectionNode[],
  nodeId: string,
): { nodes: CollectionNode[]; duplicate: CollectionNode } | null {
  const source = findNode(nodes, nodeId)
  if (!source) return null
  const duplicate = cloneNodeWithNewIds(source)

  function insertAfter(items: CollectionNode[]): CollectionNode[] {
    const index = items.findIndex((item) => item.id === nodeId)
    if (index >= 0) {
      const next = [...items]
      next.splice(index + 1, 0, duplicate)
      return next
    }
    return items.map((item) =>
      item.kind === 'folder' ? { ...item, items: insertAfter(item.items) } : item,
    )
  }
  return { nodes: insertAfter(nodes), duplicate }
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

function encodeFormPart(value: string): string {
  return encodeQueryPart(value).replace(/%20/g, '+')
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
            `${encodeFormPart(item.key.trim())}=${encodeFormPart(item.value)}`,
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
    ...(raw.type === 'secret' ? { type: 'secret' as const } : {}),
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
  if (!isObject(raw)) return { mode: 'inherit' }
  switch (asString(raw.type).toLowerCase()) {
    case 'noauth':
      return { mode: 'none' }
    case 'bearer': {
      const token = authValue(raw, 'bearer', 'token')
      return token === '' ? { mode: 'none' } : { mode: 'bearer', token }
    }
    case 'oauth2': {
      // Postman stores the OAuth2 access token on the auth object; when it is
      // present we can replay the request with a plain bearer token.
      const token =
        authValue(raw, 'oauth2', 'accessToken') ||
        authValue(raw, 'oauth2', 'token')
      return token === '' ? { mode: 'inherit' } : { mode: 'bearer', token }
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
      return { mode: 'inherit' }
  }
}

function parseContainerSettings(raw: unknown): HttpRequestSettings | undefined {
  if (!isObject(raw)) return undefined
  const timeoutMs = Number(raw.timeoutMs)
  return {
    verifyTls: raw.verifyTls !== false,
    timeoutMs:
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : DEFAULT_HTTP_TIMEOUT_MS,
  }
}

/**
 * Parse the settings block we write to requests, but only when it actually
 * carries a value. Returns `undefined` for an empty/absent object so callers can
 * fall back to Postman's standard `timeout`/`protocolProfileBehavior` fields.
 */
function parseStoredSettings(raw: unknown): HttpRequestSettings | undefined {
  if (!isObject(raw)) return undefined
  if (raw.timeoutMs === undefined && raw.verifyTls === undefined) {
    return undefined
  }
  const timeoutMs = Number(raw.timeoutMs)
  return {
    verifyTls: raw.verifyTls !== false,
    timeoutMs:
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : DEFAULT_HTTP_TIMEOUT_MS,
  }
}

/**
 * Resolve a request's TLS/timeout settings from both our own export extension
 * (`settings`) and the fields real Postman reads/writes (`timeout` and
 * `protocolProfileBehavior.strictSSL`). Returns whether the request pins any
 * value itself, which decides whether it inherits from its container.
 */
function parseRequestSettings(raw: Record<string, unknown>): {
  settings: HttpRequestSettings
  explicit: boolean
} {
  const stored = parseStoredSettings(raw.settings)
  const timeout = Number(raw.timeout)
  const hasTimeout = Number.isFinite(timeout) && timeout > 0
  const behavior = isObject(raw.protocolProfileBehavior)
    ? raw.protocolProfileBehavior
    : null
  const strictSsl =
    behavior && typeof behavior.strictSSL === 'boolean'
      ? behavior.strictSSL
      : undefined
  return {
    explicit: stored !== undefined || hasTimeout || strictSsl !== undefined,
    settings: {
      verifyTls: stored?.verifyTls ?? strictSsl ?? true,
      timeoutMs:
        stored?.timeoutMs ?? (hasTimeout ? timeout : DEFAULT_HTTP_TIMEOUT_MS),
    },
  }
}

function parseEventScripts(rawEvents: unknown): {
  preRequestScript?: string
  postResponseScript?: string
} {
  let preRequestScript = ''
  let postResponseScript = ''
  for (const event of asArray(rawEvents)) {
    if (!isObject(event) || !isObject(event.script) || event.disabled === true) {
      continue
    }
    const listen = asString(event.listen).toLowerCase()
    const exec = event.script.exec
    const source = Array.isArray(exec)
      ? exec.map((line) => asString(line)).join('\n')
      : asString(exec)
    if (listen === 'prerequest') {
      preRequestScript = [preRequestScript, source].filter(Boolean).join('\n')
    }
    if (listen === 'test' || listen === 'preresponse' || listen === 'postresponse') {
      postResponseScript = [postResponseScript, source].filter(Boolean).join('\n')
    }
  }
  return {
    ...(preRequestScript ? { preRequestScript } : {}),
    ...(postResponseScript ? { postResponseScript } : {}),
  }
}

function parseMockExamples(raw: unknown): MockResponseExample[] {
  if (!Array.isArray(raw)) return []
  const examples: MockResponseExample[] = []
  let index = 0
  for (const entry of raw) {
    if (!isObject(entry)) continue
    index += 1
    const code = Number(entry.code)
    const name = asString(entry.name, `Example ${index}`).trim() || `Example ${index}`
    const body = typeof entry.body === 'string' ? entry.body : asString(entry.body)
    const headers = parseKeyValueArray(entry.header)
      .filter((item) => item.enabled && item.key.trim() !== '')
      .map((item) => ({ key: item.key, value: item.value }))
    examples.push(
      makeMockExample(name, {
        status: Number.isFinite(code) && code > 0 ? Math.trunc(code) : 200,
        statusText: asString(entry.status),
        headers,
        body,
      }),
    )
  }
  return examples
}

function parseRequest(raw: unknown): HttpRequestDef | null {
  if (typeof raw === 'string') {
    const { url, params } = parseRequestUrl(raw)
    return { ...emptyHttpRequest(), url, params }
  }
  if (!isObject(raw)) return null

  const { url, params } = parseRequestUrl(raw.url)
  const settings = parseRequestSettings(raw)
  const inheritSettings =
    raw.inheritSettings === true
      ? true
      : raw.inheritSettings === false
        ? false
        : !settings.explicit
  return {
    method: asString(raw.method, 'GET').toUpperCase() || 'GET',
    url,
    params,
    headers: parseKeyValueArray(raw.header),
    body: parseRequestBody(raw.body),
    auth: parseRequestAuth(raw.auth),
    inheritSettings,
    settings: settings.settings,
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
        ...(Array.isArray(entry.variable)
          ? { variables: parseKeyValueArray(entry.variable) }
          : {}),
        ...(entry.auth !== undefined ? { auth: parseRequestAuth(entry.auth) } : {}),
        ...(parseContainerSettings(entry.settings)
          ? { settings: parseContainerSettings(entry.settings) }
          : {}),
        ...parseEventScripts(entry.event),
        items: parseItems(asArray(entry.item)),
      })
      continue
    }

    const request = parseRequest(entry.request)
    if (request) {
      Object.assign(request, parseEventScripts(entry.event))
      const examples = parseMockExamples(entry.response)
      nodes.push({
        id: newPostmanId('req'),
        kind: 'request',
        name,
        request,
        ...(examples.length > 0 ? { examples } : {}),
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
    ...(input.auth !== undefined ? { auth: parseRequestAuth(input.auth) } : {}),
    ...(parseContainerSettings(input.settings)
      ? { settings: parseContainerSettings(input.settings) }
      : {}),
    ...parseEventScripts(input.event),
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
    type: item.type === 'secret' ? 'secret' : 'text',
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
    case 'inherit':
      return {}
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
  const settings = request.settings
  // Requests that inherit their parent's TLS/timeout must not pin values, so
  // the standard Postman fields are omitted and inheritance is preserved.
  const settingsFields =
    request.inheritSettings === true
      ? { inheritSettings: true }
      : {
          settings,
          inheritSettings: false,
          timeout: settings?.timeoutMs,
          protocolProfileBehavior: {
            strictSSL: settings?.verifyTls !== false,
          },
        }
  return {
    method: request.method,
    header: request.headers.map(exportKeyValue),
    url: {
      raw: buildUrl(request),
      query: request.params.map(exportKeyValue),
    },
    ...(body ? { body } : {}),
    ...settingsFields,
    ...(request.auth.mode === 'inherit'
      ? {}
      : { auth: exportAuth(request.auth) }),
  }
}

function exportNode(node: CollectionNode): Record<string, unknown> {
  if (node.kind === 'folder') {
    return {
      name: node.name,
      ...(node.description ? { description: node.description } : {}),
      ...(node.auth && node.auth.mode !== 'inherit'
        ? { auth: exportAuth(node.auth) }
        : {}),
      ...(node.variables?.length
        ? { variable: node.variables.map(exportKeyValue) }
        : {}),
      ...(node.settings ? { settings: node.settings } : {}),
      ...exportEventScripts(node.preRequestScript, node.postResponseScript),
      item: node.items.map(exportNode),
    }
  }
  const event = exportEventScripts(
    node.request.preRequestScript,
    node.request.postResponseScript,
  ).event as Record<string, unknown>[] | undefined
  return {
    name: node.name,
    request: exportRequest(node.request),
    ...(event && event.length > 0 ? { event } : {}),
    response: (node.examples ?? []).map((example) => ({
      name: example.name,
      originalRequest: exportRequest(node.request),
      status: example.statusText,
      code: example.status,
      header: example.headers.map((header) => ({
        key: header.key,
        value: header.value,
        type: 'text',
      })),
      body: example.body,
      ...(example.binary ? { _postman_previewlanguage: 'binary' } : {}),
    })),
  }
}

function exportEventScripts(
  preRequestScript?: string,
  postResponseScript?: string,
): { event?: Record<string, unknown>[] } {
  const event = [
    ...(preRequestScript
      ? [
          {
            listen: 'prerequest',
            script: {
              type: 'text/javascript',
              exec: preRequestScript.split('\n'),
            },
          },
        ]
      : []),
    ...(postResponseScript
      ? [
          {
            listen: 'test',
            script: {
              type: 'text/javascript',
              exec: postResponseScript.split('\n'),
            },
          },
        ]
      : []),
  ]
  return event.length > 0 ? { event } : {}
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
    ...(collection.auth && collection.auth.mode !== 'inherit'
      ? { auth: exportAuth(collection.auth) }
      : {}),
    ...(collection.settings ? { settings: collection.settings } : {}),
    ...exportEventScripts(
      collection.preRequestScript,
      collection.postResponseScript,
    ),
    item: collection.items.map(exportNode),
    variable: collection.variables.map(exportKeyValue),
  }
}

function cloneKeyValue(item: HttpKeyValue): HttpKeyValue {
  return { ...item, id: newPostmanId('kv') }
}

function cloneRequest(request: HttpRequestDef): HttpRequestDef {
  let body: HttpBody
  switch (request.body.mode) {
    case 'none':
    case 'raw':
    case 'graphql':
      body = { ...request.body }
      break
    case 'urlencoded':
    case 'formdata':
      body = {
        ...request.body,
        items: request.body.items.map(cloneKeyValue),
      }
      break
  }
  return {
    ...request,
    params: request.params.map(cloneKeyValue),
    headers: request.headers.map(cloneKeyValue),
    body,
    auth: { ...request.auth },
    settings: { ...request.settings },
  }
}

function cloneNodes(nodes: CollectionNode[]): CollectionNode[] {
  return nodes.map((node) => {
    if (node.kind === 'folder') {
      return {
        ...node,
        id: newPostmanId('fld'),
        variables: (node.variables ?? []).map(cloneKeyValue),
        items: cloneNodes(node.items),
      }
    }
    const cloned: CollectionRequestItem = {
      ...node,
      id: newPostmanId('req'),
      request: cloneRequest(node.request),
    }
    if (node.examples?.length) {
      cloned.examples = node.examples.map(cloneMockExample)
    } else {
      delete cloned.examples
    }
    return cloned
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
