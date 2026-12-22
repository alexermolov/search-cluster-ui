import type {
  HttpHeaderPair,
  HttpKeyValue,
  MockResponseExample,
  PostmanCollection,
} from './postman'
import {
  findParentFolders,
  flattenRequests,
  parseQueryString,
  resolveRequestVariables,
  resolvedUrl,
  splitUrlQuery,
} from './postman'

export const DEFAULT_MOCK_SERVER_HOST = '127.0.0.1'
export const DEFAULT_MOCK_SERVER_PORT = 4010

/** Request headers that select a specific response example, like Postman. */
export const MOCK_RESPONSE_NAME_HEADER = 'x-mock-response-name'
export const MOCK_RESPONSE_CODE_HEADER = 'x-mock-response-code'
export const MOCK_RESPONSE_ID_HEADER = 'x-mock-response-id'

/** GraphQL details of a route compiled from a request with a GraphQL body. */
export interface MockGraphqlRouteInfo {
  /** Query text with collection/global/environment variables resolved. */
  query: string
  /** Operation name parsed from the query, or null for anonymous operations. */
  operationName: string | null
}

/** A GraphQL request body as received by the mock server. */
export interface MockGraphqlRequest {
  query: string
  operationName: string | null
}

/**
 * One mockable endpoint compiled from a collection request. Routes match on
 * HTTP method plus path; query strings and non-GraphQL request bodies are
 * ignored. GraphQL routes also carry their query so parallel operations on the
 * same endpoint can be told apart by the request body.
 */
export interface MockRoute {
  /** Stable id, equal to the source request id. */
  id: string
  collectionId: string
  collectionName: string
  requestId: string
  requestName: string
  method: string
  /** Path pattern with `:name` / `{name}` / `{{name}}` segments supported. */
  path: string
  /** Resolved request URL (including query params) for display. */
  url: string
  examples: MockResponseExample[]
  /** Names of variables that stayed unresolved in the request URL. */
  unresolved: string[]
  /** Set when the source request has a GraphQL body. */
  graphql?: MockGraphqlRouteInfo
}

export interface MockRouteScope {
  globals?: HttpKeyValue[]
  environment?: HttpKeyValue[]
}

export interface MockRouteMatch {
  route: MockRoute
  /** Values captured from `:param` / `{param}` path segments. */
  params: Record<string, string>
}

export type MockHeaderLookup =
  | Record<string, string | string[] | undefined>
  | HttpHeaderPair[]

export interface MockServerStartInput {
  collectionId: string
  /** Bind address; defaults to 127.0.0.1. */
  host?: string
  /** Port; 0 lets the OS pick a free port. Defaults to 4010. */
  port?: number
}

export interface MockServerStatus {
  running: boolean
  collectionId: string | null
  collectionName: string | null
  host: string
  port: number | null
  /** URL to call, e.g. `http://127.0.0.1:4010`. */
  baseUrl: string | null
  startedAt: number | null
  routeCount: number
  exampleCount: number
}

export interface MockServerRequestLog {
  id: string
  timestamp: number
  method: string
  /** Path plus query string as received. */
  url: string
  path: string
  status: number
  durationMs: number
  routeId: string | null
  routeName: string | null
  exampleId: string | null
  exampleName: string | null
  /** True when a route and a response example were both found. */
  matched: boolean
  error: string | null
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function splitMockPath(rawPath: string): string[] {
  const withoutHash = rawPath.split('#')[0] ?? ''
  const base = splitUrlQuery(withoutHash).base
  const segments: string[] = []
  for (const rawSegment of base.split('/')) {
    if (rawSegment === '' || rawSegment === '.') continue
    if (rawSegment === '..') {
      segments.pop()
      continue
    }
    segments.push(safeDecode(rawSegment))
  }
  return segments
}

/** Normalise any path-like string to a leading-slash, decoded path. */
export function normalizeMockPath(rawPath: string): string {
  const segments = splitMockPath(rawPath)
  return segments.length === 0 ? '/' : `/${segments.join('/')}`
}

/**
 * Extract the path pattern from a request URL. Absolute URLs keep only their
 * pathname; relative URLs (and ones with an unresolved `{{baseUrl}}`) are
 * treated as paths directly.
 */
export function mockPathFromUrl(url: string): string {
  const trimmed = url.trim()
  if (trimmed === '') return '/'
  const base = splitUrlQuery(trimmed).base
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(base) || base.startsWith('//')) {
    try {
      return normalizeMockPath(new URL(base, 'http://mock.local').pathname)
    } catch {
      // Fall through to the raw-path path below.
    }
  }
  return normalizeMockPath(base)
}

interface PatternSegment {
  kind: 'literal' | 'param'
  value: string
  name: string
}

function parsePatternSegments(patternPath: string): PatternSegment[] {
  return splitMockPath(patternPath).map((segment): PatternSegment => {
    if (segment.startsWith(':') && segment.length > 1) {
      return { kind: 'param', name: segment.slice(1), value: '' }
    }
    const braced = /^\{([^{}]+)\}$/.exec(segment)
    if (braced) return { kind: 'param', name: braced[1].trim(), value: '' }
    const mustache = /^\{\{([^{}]+)\}\}$/.exec(segment)
    if (mustache) return { kind: 'param', name: mustache[1].trim(), value: '' }
    return { kind: 'literal', name: '', value: segment }
  })
}

/**
 * Match a request path against a route pattern. Returns captured path params
 * on success, or `null` when the path does not match.
 */
export function matchMockPath(
  patternPath: string,
  requestPath: string,
): Record<string, string> | null {
  const pattern = parsePatternSegments(patternPath)
  const request = splitMockPath(requestPath)
  if (pattern.length !== request.length) return null
  const params: Record<string, string> = {}
  for (let index = 0; index < pattern.length; index += 1) {
    const segment = pattern[index]
    const value = request[index]
    if (segment.kind === 'literal') {
      if (segment.value !== value) return null
    } else {
      if (value === '') return null
      params[segment.name] = value
    }
  }
  return params
}

function isGraphqlIgnored(char: string): boolean {
  return (
    char === ' ' ||
    char === '\t' ||
    char === '\n' ||
    char === '\r' ||
    char === ',' ||
    char === '\uFEFF'
  )
}

function isGraphqlNameChar(char: string): boolean {
  return /[_0-9A-Za-z]/.test(char)
}

function skipGraphqlIgnored(source: string, index: number): number {
  let cursor = index
  while (cursor < source.length) {
    const char = source[cursor]
    if (isGraphqlIgnored(char)) {
      cursor += 1
      continue
    }
    if (char === '#') {
      const end = source.indexOf('\n', cursor)
      cursor = end === -1 ? source.length : end + 1
      continue
    }
    break
  }
  return cursor
}

function readGraphqlName(
  source: string,
  index: number,
): { name: string; next: number } | null {
  const match = /^[_A-Za-z][_0-9A-Za-z]*/.exec(source.slice(index))
  if (!match) return null
  return { name: match[0], next: index + match[0].length }
}

function skipGraphqlString(source: string, index: number): number {
  if (source.startsWith('"""', index)) {
    const end = source.indexOf('"""', index + 3)
    return end === -1 ? source.length : end + 3
  }
  let cursor = index + 1
  while (cursor < source.length) {
    const char = source[cursor]
    if (char === '\\') {
      cursor += 2
      continue
    }
    if (char === '"') return cursor + 1
    cursor += 1
  }
  return source.length
}

/**
 * Parse the operation name of a GraphQL document. Fragment definitions and
 * selection sets are skipped so field names like `query` are not mistaken for
 * the operation keyword.
 */
export function parseGraphqlOperationName(query: string): string | null {
  let index = 0
  let depth = 0
  while (index < query.length) {
    index = skipGraphqlIgnored(query, index)
    if (index >= query.length) break
    const char = query[index]
    if (char === '{') {
      depth += 1
      index += 1
      continue
    }
    if (char === '}') {
      depth = Math.max(0, depth - 1)
      index += 1
      continue
    }
    if (char === '"') {
      index = skipGraphqlString(query, index)
      continue
    }
    const token = readGraphqlName(query, index)
    if (!token) {
      index += 1
      continue
    }
    if (
      depth === 0 &&
      (token.name === 'query' ||
        token.name === 'mutation' ||
        token.name === 'subscription')
    ) {
      const afterKeyword = skipGraphqlIgnored(query, token.next)
      const operationName = readGraphqlName(query, afterKeyword)
      if (operationName) return operationName.name
      // Anonymous operation (`query { … }` or `query ($id: ID) { … }`).
      index = token.next
      continue
    }
    index = token.next
  }
  return null
}

/**
 * Canonical form of a GraphQL document: comments and insignificant
 * whitespace/commas are dropped, string literals are kept verbatim. Two
 * queries that differ only in formatting normalize to the same string.
 */
export function normalizeGraphqlQuery(query: string): string {
  let result = ''
  let pendingSpace = false
  let index = 0
  while (index < query.length) {
    const char = query[index]
    if (char === '#') {
      const end = query.indexOf('\n', index)
      index = end === -1 ? query.length : end + 1
      pendingSpace = result !== ''
      continue
    }
    if (char === '"') {
      const next = skipGraphqlString(query, index)
      result += query.slice(index, next)
      pendingSpace = false
      index = next
      continue
    }
    if (isGraphqlIgnored(char)) {
      pendingSpace = result !== ''
      index += 1
      continue
    }
    if (pendingSpace) {
      const last = result[result.length - 1]
      if (
        last !== undefined &&
        isGraphqlNameChar(last) &&
        isGraphqlNameChar(char)
      ) {
        result += ' '
      }
      pendingSpace = false
    }
    result += char
    index += 1
  }
  return result
}

/**
 * Parse a GraphQL request payload (`{ query, operationName, variables }`).
 * Returns `null` for anything that is not a JSON object with a query string.
 */
export function parseMockGraphqlRequest(text: string): MockGraphqlRequest | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null
  }
  const record = parsed as Record<string, unknown>
  const query = record.query
  if (typeof query !== 'string' || query.trim() === '') return null
  const bodyName =
    typeof record.operationName === 'string' ? record.operationName.trim() : ''
  return {
    query,
    operationName: bodyName !== '' ? bodyName : parseGraphqlOperationName(query),
  }
}

/**
 * Extract a GraphQL request from query-string parameters, as sent by GraphQL
 * clients that use GET (`?query=…&operationName=…`).
 */
export function parseGraphqlQueryString(rawUrl: string): MockGraphqlRequest | null {
  const { query } = splitUrlQuery(rawUrl)
  if (query === '') return null
  const params = parseQueryString(query)
  const queryParam = params.find((param) => param.key === 'query')
  if (!queryParam || queryParam.value.trim() === '') return null
  const nameParam = params.find((param) => param.key === 'operationName')
  const operationName =
    nameParam && nameParam.value.trim() !== ''
      ? nameParam.value.trim()
      : parseGraphqlOperationName(queryParam.value)
  return { query: queryParam.value, operationName }
}

/** True when an incoming GraphQL request matches a route's GraphQL body. */
export function graphqlRouteMatches(
  routeGraphql: MockGraphqlRouteInfo,
  request: MockGraphqlRequest,
): boolean {
  if (
    routeGraphql.operationName !== null &&
    request.operationName !== null &&
    routeGraphql.operationName === request.operationName
  ) {
    return true
  }
  return (
    normalizeGraphqlQuery(routeGraphql.query) ===
    normalizeGraphqlQuery(request.query)
  )
}

/**
 * Compile every request in a collection into a mock route. Request variables
 * are resolved with the same scopes the API client uses so `{{baseUrl}}/users`
 * becomes `/users`.
 */
export function compileMockRoutes(
  collection: PostmanCollection,
  scope: MockRouteScope = {},
): MockRoute[] {
  const routes: MockRoute[] = []
  for (const item of flattenRequests(collection.items)) {
    if (item.request.url.trim() === '') continue
    const folders = findParentFolders(collection.items, item.id) ?? []
    const resolved = resolveRequestVariables(
      item.request,
      {
        globals: scope.globals ?? [],
        environment: scope.environment ?? [],
        collection: collection.variables ?? [],
        folders: folders.map((folder) => folder.variables ?? []),
      },
      // Dynamic variables ({{$guid}}, …) would produce a different path every
      // time; mock routes need a stable pattern.
      { dynamic: false },
    )
    const url = resolvedUrl(resolved.request)
    const method = (resolved.request.method || 'GET').trim().toUpperCase() || 'GET'
    const body = resolved.request.body
    const graphql =
      body.mode === 'graphql'
        ? {
            query: body.query,
            operationName: parseGraphqlOperationName(body.query),
          }
        : undefined
    routes.push({
      id: item.id,
      collectionId: collection.id,
      collectionName: collection.name,
      requestId: item.id,
      requestName: item.name,
      method,
      path: mockPathFromUrl(url),
      url,
      examples: item.examples ?? [],
      unresolved: resolved.unresolved,
      ...(graphql ? { graphql } : {}),
    })
  }
  return routes
}

const GRAPHQL_ROUTE_BONUS = 1_000_000
const GRAPHQL_MATCH_BONUS = 1_000_000

function routeMatchScore(patternPath: string): number {
  const segments = parsePatternSegments(patternPath)
  let literals = 0
  for (const segment of segments) {
    if (segment.kind === 'literal') literals += 1
  }
  // Route length is fixed by the segment count check, so literal count decides:
  // `/users/me` wins over `/users/:id`.
  return literals * 1000 + segments.length
}

function bestRouteMatch(
  routes: MockRoute[],
  method: string,
  pathname: string,
  graphql: MockGraphqlRequest | null = null,
): MockRouteMatch | null {
  let best: { match: MockRouteMatch; score: number } | null = null
  const normalizedPath = normalizeMockPath(pathname)
  for (const route of routes) {
    if (route.method !== method) continue
    const params = matchMockPath(route.path, normalizedPath)
    if (!params) continue
    let score = routeMatchScore(route.path)
    // Several GraphQL operations can share one endpoint; prefer a GraphQL route
    // whose operation name or query matches the request body.
    if (graphql !== null && route.graphql) {
      score += GRAPHQL_ROUTE_BONUS
      if (graphqlRouteMatches(route.graphql, graphql)) {
        score += GRAPHQL_MATCH_BONUS
      }
    }
    if (!best || score > best.score) {
      best = { match: { route, params }, score }
    }
  }
  return best ? best.match : null
}

/**
 * Find the best route for a request. HEAD requests fall back to GET routes,
 * matching normal HTTP server behaviour. When the request carries a GraphQL
 * body, GraphQL routes win and the matching operation name or query is
 * preferred over a plain path match.
 */
export function findMockRoute(
  routes: MockRoute[],
  method: string,
  pathname: string,
  graphql: MockGraphqlRequest | null = null,
): MockRouteMatch | null {
  const normalizedMethod = method.trim().toUpperCase() || 'GET'
  const direct = bestRouteMatch(routes, normalizedMethod, pathname, graphql)
  if (direct) return direct
  if (normalizedMethod === 'HEAD') {
    return bestRouteMatch(routes, 'GET', pathname, graphql)
  }
  return null
}

/** Methods that have a route for `pathname`, used to answer 405 responses. */
export function allowedMockMethods(
  routes: MockRoute[],
  pathname: string,
): string[] {
  const normalizedPath = normalizeMockPath(pathname)
  const methods = new Set<string>()
  for (const route of routes) {
    if (!matchMockPath(route.path, normalizedPath)) continue
    methods.add(route.method)
    if (route.method === 'GET') methods.add('HEAD')
  }
  return [...methods].sort()
}

function toHeaderMap(headers: MockHeaderLookup): Map<string, string> {
  const map = new Map<string, string>()
  if (Array.isArray(headers)) {
    for (const header of headers) {
      const key = header.key.trim().toLowerCase()
      if (key !== '' && !map.has(key)) map.set(key, header.value)
    }
    return map
  }
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue
    const lower = key.trim().toLowerCase()
    const text = Array.isArray(value) ? value[0] ?? '' : value
    if (lower !== '' && !map.has(lower)) map.set(lower, text)
  }
  return map
}

/**
 * Pick the example to serve. The `x-mock-response-id`, `x-mock-response-name`
 * and `x-mock-response-code` request headers select a specific example like in
 * Postman; otherwise the first saved example is used.
 */
export function selectMockExample(
  examples: MockResponseExample[],
  headers: MockHeaderLookup = {},
): MockResponseExample | null {
  if (examples.length === 0) return null
  const lookup = toHeaderMap(headers)

  const id = lookup.get(MOCK_RESPONSE_ID_HEADER)?.trim()
  if (id) {
    const found = examples.find((example) => example.id === id)
    if (found) return found
  }

  const name = lookup.get(MOCK_RESPONSE_NAME_HEADER)?.trim()
  if (name) {
    const found =
      examples.find((example) => example.name === name) ??
      examples.find(
        (example) => example.name.toLowerCase() === name.toLowerCase(),
      )
    if (found) return found
  }

  const codePrefix = lookup.get(MOCK_RESPONSE_CODE_HEADER)?.trim()
  if (codePrefix) {
    const code = Number(codePrefix)
    if (Number.isFinite(code)) {
      const found = examples.find((example) => example.status === code)
      if (found) return found
    }
  }

  return examples[0]
}

const STRIPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  // Stored bodies are decoded, so a stale `Content-Encoding: gzip` would make
  // clients try to decompress plain text.
  'content-encoding',
])

/**
 * Drop headers the HTTP server must control itself (hop-by-hop, Content-Length,
 * Content-Encoding) and any entry Node would reject for invalid characters.
 */
export function filterMockResponseHeaders(
  headers: HttpHeaderPair[],
): HttpHeaderPair[] {
  const result: HttpHeaderPair[] = []
  for (const header of headers) {
    const key = header.key.trim()
    if (key === '') continue
    if (/[\r\n]/.test(key) || /[\r\n]/.test(header.value)) continue
    if (STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) continue
    result.push({ key, value: header.value })
  }
  return result
}

/**
 * Best-guess Content-Type for an example that does not define one itself.
 * Returns `null` for an empty body so no header is added.
 */
export function inferMockContentType(
  example: MockResponseExample,
): string | null {
  if (example.body === '') return null
  if (example.binary) return 'application/octet-stream'
  const trimmed = example.body.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed)
      return 'application/json'
    } catch {
      // Not valid JSON — fall back to plain text below.
    }
  }
  return 'text/plain; charset=utf-8'
}

/** Clamp an example status into a valid final HTTP status code. */
export function normalizeMockStatus(status: number): number {
  if (!Number.isFinite(status)) return 200
  const rounded = Math.trunc(status)
  if (rounded < 200 || rounded > 599) return 200
  return rounded
}

/** Base URL shown to the user; wildcard bind addresses are mapped to localhost. */
export function mockServerBaseUrl(host: string, port: number): string {
  const normalized = host.trim()
  let displayHost = normalized
  if (displayHost === '' || displayHost === '0.0.0.0' || displayHost === '::') {
    displayHost = 'localhost'
  }
  if (displayHost.includes(':') && !displayHost.startsWith('[')) {
    displayHost = `[${displayHost}]`
  }
  return `http://${displayHost}:${port}`
}
