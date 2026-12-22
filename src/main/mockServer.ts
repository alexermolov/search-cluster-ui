import http from 'node:http'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type {
  HttpKeyValue,
  MockResponseExample,
  PostmanCollection,
} from '../shared/postman'
import {
  DEFAULT_MOCK_SERVER_HOST,
  DEFAULT_MOCK_SERVER_PORT,
  allowedMockMethods,
  compileMockRoutes,
  filterMockResponseHeaders,
  findMockRoute,
  inferMockContentType,
  mockServerBaseUrl,
  normalizeMockPath,
  normalizeMockStatus,
  parseGraphqlQueryString,
  parseMockGraphqlRequest,
  selectMockExample,
  type MockRoute,
  type MockServerRequestLog,
  type MockServerStartInput,
  type MockServerStatus,
} from '../shared/mockServer'

/** Where the manager reads its live data from (the persisted store). */
export interface MockServerSources {
  getCollection(id: string): PostmanCollection | undefined
  getGlobals(): HttpKeyValue[]
  getEnvironmentVariables(): HttpKeyValue[]
}

interface ActiveServer {
  server: Server
  collectionId: string
  host: string
  port: number
  startedAt: number
}

const MAX_LOGS = 500
const STOP_TIMEOUT_MS = 1000
/** Requests bigger than this are drained but not parsed for GraphQL matching. */
const MAX_REQUEST_BODY_BYTES = 1024 * 1024

function stoppedStatus(): MockServerStatus {
  return {
    running: false,
    collectionId: null,
    collectionName: null,
    host: DEFAULT_MOCK_SERVER_HOST,
    port: null,
    baseUrl: null,
    startedAt: null,
    routeCount: 0,
    exampleCount: 0,
  }
}

function describeListenError(
  error: NodeJS.ErrnoException,
  host: string,
  port: number,
): Error {
  switch (error.code) {
    case 'EADDRINUSE':
      return new Error(
        `Port ${port} is already in use on ${host}. Stop the other process or choose a different port.`,
      )
    case 'EACCES':
      return new Error(
        `Permission denied binding ${host}:${port}. Try a port above 1024.`,
      )
    case 'EADDRNOTAVAIL':
      return new Error(`Address ${host} is not available on this machine.`)
    case 'ENOTFOUND':
      return new Error(`Host "${host}" could not be resolved.`)
    default:
      return new Error(
        `Failed to start mock server on ${host}:${port}: ${error.message}`,
      )
  }
}

function closeAllConnections(server: Server): void {
  const closable = server as Server & { closeAllConnections?: () => void }
  closable.closeAllConnections?.()
}

function writeJsonResponse(
  res: ServerResponse,
  method: string,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const body = Buffer.from(JSON.stringify(payload, null, 2), 'utf8')
  for (const [key, value] of Object.entries(extraHeaders)) {
    try {
      res.setHeader(key, value)
    } catch {
      // Ignore invalid header names/values from internal payloads.
    }
  }
  if (!res.hasHeader('Content-Type')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
  }
  if (!res.hasHeader('Access-Control-Allow-Origin')) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  }
  if (status !== 204 && status !== 304) {
    res.setHeader('Content-Length', String(body.length))
  }
  res.statusCode = status
  if (method === 'HEAD' || status === 204 || status === 304) res.end()
  else res.end(body)
}

function applyExampleHeaders(
  res: ServerResponse,
  example: MockResponseExample,
): Set<string> {
  const filtered = filterMockResponseHeaders(example.headers)
  // Group duplicates by lower-cased name while keeping the first spelling.
  const grouped = new Map<string, { name: string; values: string[] }>()
  for (const header of filtered) {
    const lower = header.key.toLowerCase()
    const existing = grouped.get(lower)
    if (existing) existing.values.push(header.value)
    else grouped.set(lower, { name: header.key, values: [header.value] })
  }
  const applied = new Set<string>()
  for (const [lower, { name, values }] of grouped) {
    try {
      res.setHeader(name, values.length === 1 ? values[0] : values)
      applied.add(lower)
    } catch {
      // Node rejects some header names/values; skip those entries.
    }
  }
  return applied
}

function parseRequestPath(rawUrl: string): string {
  try {
    return normalizeMockPath(new URL(rawUrl, 'http://mock.local').pathname)
  } catch {
    return normalizeMockPath(rawUrl)
  }
}

function buildBody(example: MockResponseExample): Buffer {
  if (example.binary) return Buffer.from(example.body, 'base64')
  return Buffer.from(example.body, 'utf8')
}

/**
 * Read the request body, keeping keep-alive connections healthy. Bodies above
 * `limit` are drained but reported as empty so GraphQL matching falls back to
 * path-only selection instead of parsing a truncated document.
 */
function readRequestBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let stored = 0
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      resolve(
        stored > limit ? '' : Buffer.concat(chunks).toString('utf8'),
      )
    }
    req.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      if (stored <= limit) {
        chunks.push(buffer)
        stored += buffer.length
      }
    })
    req.on('end', finish)
    req.on('error', finish)
    req.on('aborted', finish)
  })
}

function sanitizeStatusText(statusText: string): string {
  // Node rejects non-ASCII and control characters in statusMessage.
  return statusText.replace(/[^\x20-\x7E]/g, '').trim()
}

/**
 * Runs a local HTTP server that answers requests with saved Postman response
 * examples. Only one server is active at a time; routes are recompiled from the
 * live store on every request so edits apply without restarting.
 */
export class MockServerManager {
  private readonly sources: MockServerSources
  private active: ActiveServer | null = null
  private logs: MockServerRequestLog[] = []
  private queue: Promise<void> = Promise.resolve()

  constructor(sources: MockServerSources) {
    this.sources = sources
  }

  start(input: MockServerStartInput): Promise<MockServerStatus> {
    return this.enqueue(() => this.startInternal(input))
  }

  stop(): Promise<MockServerStatus> {
    return this.enqueue(() => this.stopInternal())
  }

  getStatus(): MockServerStatus {
    const active = this.active
    if (!active) return stoppedStatus()
    const collection = this.sources.getCollection(active.collectionId)
    const routes = this.compileRoutes(active.collectionId)
    let exampleCount = 0
    for (const route of routes) exampleCount += route.examples.length
    return {
      running: true,
      collectionId: active.collectionId,
      collectionName: collection?.name ?? null,
      host: active.host,
      port: active.port,
      baseUrl: mockServerBaseUrl(active.host, active.port),
      startedAt: active.startedAt,
      routeCount: routes.length,
      exampleCount,
    }
  }

  /** Request log, newest first. Survives stopping the server. */
  getLogs(): MockServerRequestLog[] {
    return [...this.logs]
  }

  clearLogs(): void {
    this.logs = []
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private compileRoutes(collectionId: string): MockRoute[] {
    const collection = this.sources.getCollection(collectionId)
    if (!collection) return []
    return compileMockRoutes(collection, {
      globals: this.sources.getGlobals(),
      environment: this.sources.getEnvironmentVariables(),
    })
  }

  private async startInternal(
    input: MockServerStartInput,
  ): Promise<MockServerStatus> {
    const collectionId =
      typeof input.collectionId === 'string' ? input.collectionId.trim() : ''
    if (collectionId === '') {
      throw new Error('Select a collection to start the mock server.')
    }
    if (!this.sources.getCollection(collectionId)) {
      throw new Error('The selected collection no longer exists.')
    }

    let host = input.host === undefined ? DEFAULT_MOCK_SERVER_HOST : input.host.trim()
    if (host === '') host = DEFAULT_MOCK_SERVER_HOST
    if (/\s/.test(host)) {
      throw new Error('Host must not contain whitespace.')
    }

    const port = input.port === undefined ? DEFAULT_MOCK_SERVER_PORT : input.port
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error('Port must be an integer between 0 and 65535.')
    }

    // Starting always replaces a running server.
    await this.stopInternal()

    let activeServer: ActiveServer | null = null
    const server = http.createServer((req, res) => {
      if (!activeServer) {
        writeJsonResponse(res, req.method ?? 'GET', 503, {
          error: 'Mock server is stopping.',
        })
        return
      }
      void this.handleRequest(activeServer, req, res)
    })

    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: NodeJS.ErrnoException): void => {
          server.removeListener('listening', onListening)
          reject(describeListenError(error, host, port))
        }
        const onListening = (): void => {
          server.removeListener('error', onError)
          resolve()
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port, host)
      })
    } catch (listenError) {
      try {
        server.close()
      } catch {
        // Server never started listening; nothing to close.
      }
      throw listenError
    }

    const address = server.address()
    const actualPort =
      typeof address === 'object' && address !== null ? address.port : port
    activeServer = {
      server,
      collectionId,
      host,
      port: actualPort,
      startedAt: Date.now(),
    }
    // Keep the process alive if the socket errors after startup.
    server.on('error', () => undefined)

    this.active = activeServer
    this.logs = []
    return this.getStatus()
  }

  private async stopInternal(): Promise<MockServerStatus> {
    const active = this.active
    if (!active) return this.getStatus()
    this.active = null
    await new Promise<void>((resolve) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const finish = (): void => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        resolve()
      }
      timer = setTimeout(finish, STOP_TIMEOUT_MS)
      active.server.close(() => finish())
      closeAllConnections(active.server)
    })
    return this.getStatus()
  }

  private appendLog(entry: MockServerRequestLog): void {
    this.logs.unshift(entry)
    if (this.logs.length > MAX_LOGS) this.logs.length = MAX_LOGS
  }

  private async handleRequest(
    activeServer: ActiveServer,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const startedAt = Date.now()
    const method = (req.method ?? 'GET').trim().toUpperCase() || 'GET'
    const rawUrl = req.url ?? '/'
    const pathname = parseRequestPath(rawUrl)

    let status = 0
    let routeId: string | null = null
    let routeName: string | null = null
    let exampleId: string | null = null
    let exampleName: string | null = null
    let matched = false
    let error: string | null = null

    // Read any request body so keep-alive connections stay healthy and GraphQL
    // requests can be matched by operation name or query.
    const bodyText = await readRequestBody(req, MAX_REQUEST_BODY_BYTES)

    try {
      const routes = this.compileRoutes(activeServer.collectionId)
      const graphqlRequest =
        parseMockGraphqlRequest(bodyText) ?? parseGraphqlQueryString(rawUrl)
      const match = findMockRoute(routes, method, pathname, graphqlRequest)

      if (!match && method === 'OPTIONS') {
        const allowed = allowedMockMethods(routes, pathname)
        const allowMethods =
          allowed.length > 0
            ? [...new Set([...allowed, 'OPTIONS'])].sort().join(', ')
            : 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'
        const requestedHeaders = req.headers['access-control-request-headers']
        const allowHeaders =
          typeof requestedHeaders === 'string' && requestedHeaders.trim() !== ''
            ? requestedHeaders
            : 'Content-Type, Authorization'
        try {
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.setHeader('Access-Control-Allow-Methods', allowMethods)
          res.setHeader('Access-Control-Allow-Headers', allowHeaders)
          res.setHeader('Access-Control-Max-Age', '600')
        } catch {
          // Ignore header errors; the 204 still answers the preflight.
        }
        status = 204
        res.statusCode = 204
        res.end()
        return
      }

      if (!match) {
        const allowed = allowedMockMethods(routes, pathname)
        if (allowed.length > 0) {
          status = 405
          writeJsonResponse(
            res,
            method,
            405,
            {
              error: `Method ${method} is not allowed for ${pathname}.`,
              allowedMethods: allowed,
            },
            { Allow: allowed.join(', ') },
          )
        } else {
          status = 404
          writeJsonResponse(res, method, 404, {
            error: 'No mock route matches this request.',
            detail: `${method} ${pathname}`,
            availableRoutes: routes.map((route) => ({
              method: route.method,
              path: route.path,
              examples: route.examples.length,
            })),
          })
        }
        return
      }

      const route = match.route
      routeId = route.id
      routeName = route.requestName
      const example = selectMockExample(route.examples, req.headers)
      if (!example) {
        status = 404
        writeJsonResponse(res, method, 404, {
          error: 'No response example is saved for this route.',
          detail: `${method} ${route.path}`,
          request: route.requestName,
          method,
          path: pathname,
          params: match.params,
        })
        return
      }

      matched = true
      exampleId = example.id
      exampleName = example.name
      status = normalizeMockStatus(example.status)
      const body = buildBody(example)
      const appliedHeaders = applyExampleHeaders(res, example)
      if (!appliedHeaders.has('content-type') && body.length > 0) {
        const inferred = inferMockContentType(example)
        if (inferred) res.setHeader('Content-Type', inferred)
      }
      if (!appliedHeaders.has('access-control-allow-origin')) {
        res.setHeader('Access-Control-Allow-Origin', '*')
      }

      res.statusCode = status
      const statusText = sanitizeStatusText(example.statusText)
      if (statusText !== '') {
        try {
          res.statusMessage = statusText
        } catch {
          // Fall back to the default reason phrase.
        }
      }

      if (status !== 204 && status !== 304) {
        res.setHeader('Content-Length', String(body.length))
      }
      if (method === 'HEAD' || status === 204 || status === 304) {
        res.end()
      } else {
        res.end(body)
      }
    } catch (handlerError) {
      error =
        handlerError instanceof Error ? handlerError.message : String(handlerError)
      if (!res.headersSent) {
        status = 500
        try {
          writeJsonResponse(res, method, 500, {
            error: 'Mock server failed to build a response.',
            detail: error,
          })
        } catch {
          // Nothing else we can do for this response.
        }
      } else {
        if (status === 0) status = 500
        try {
          res.end()
        } catch {
          // Connection already broken.
        }
      }
    } finally {
      if (this.active === activeServer) {
        this.appendLog({
          id: randomUUID(),
          timestamp: startedAt,
          method,
          url: rawUrl,
          path: pathname,
          status: status || 500,
          durationMs: Date.now() - startedAt,
          routeId,
          routeName,
          exampleId,
          exampleName,
          matched,
          error,
        })
      }
    }
  }
}

