import type {
  HttpHeaderPair,
  HttpKeyValue,
  MockResponseExample,
  PostmanCollection,
} from './postman'
import {
  findParentFolders,
  flattenRequests,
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

/**
 * One mockable endpoint compiled from a collection request. Routes match on
 * HTTP method plus path; query strings and request bodies are ignored.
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
    })
  }
  return routes
}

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
): MockRouteMatch | null {
  let best: { match: MockRouteMatch; score: number } | null = null
  const normalizedPath = normalizeMockPath(pathname)
  for (const route of routes) {
    if (route.method !== method) continue
    const params = matchMockPath(route.path, normalizedPath)
    if (!params) continue
    const score = routeMatchScore(route.path)
    if (!best || score > best.score) {
      best = { match: { route, params }, score }
    }
  }
  return best ? best.match : null
}

/**
 * Find the best route for a request. HEAD requests fall back to GET routes,
 * matching normal HTTP server behaviour.
 */
export function findMockRoute(
  routes: MockRoute[],
  method: string,
  pathname: string,
): MockRouteMatch | null {
  const normalizedMethod = method.trim().toUpperCase() || 'GET'
  const direct = bestRouteMatch(routes, normalizedMethod, pathname)
  if (direct) return direct
  if (normalizedMethod === 'HEAD') return bestRouteMatch(routes, 'GET', pathname)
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
