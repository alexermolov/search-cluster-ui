import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import zlib from 'node:zlib'
import { URL } from 'node:url'
import {
  prepareHttpRequest,
  type HttpRequestDef,
  type HttpResponseData,
  type HttpHeaderPair,
  type HttpResponseTimings,
  type PreparedHttpRequest,
} from '../shared/postman'

const MAX_RESPONSE_BYTES = 20 * 1024 * 1024
const MAX_REDIRECTS = 10

/** Monotonic milliseconds for phase measurements. */
function now(): number {
  return performance.now()
}

/** Absolute marks captured while a single request hop is in flight. */
interface TimingMarks {
  start: number
  dnsEnd: number | null
  connectEnd: number | null
  tlsEnd: number | null
  firstByte: number | null
  end: number
}

interface RawResponse {
  status: number
  statusText: string
  headers: http.IncomingHttpHeaders
  body: Buffer
  truncated: boolean
  finalUrl: string
  redirects: number
  marks: TimingMarks
}

interface EncodedBody {
  buffer: Buffer | null
  headers: Array<[string, string]>
}

function abortError(): Error {
  const error = new Error('Request cancelled')
  error.name = 'AbortError'
  return error
}

function headerPresent(
  headers: Array<[string, string]>,
  name: string,
): boolean {
  const lower = name.toLowerCase()
  return headers.some(([key]) => key.toLowerCase() === lower)
}

function setHeader(
  headers: Array<[string, string]>,
  name: string,
  value: string,
): void {
  const lower = name.toLowerCase()
  const index = headers.findIndex(([key]) => key.toLowerCase() === lower)
  if (index >= 0) headers[index] = [headers[index][0], value]
  else headers.push([name, value])
}

function getHeader(
  headers: Array<[string, string]>,
  name: string,
): string | null {
  const lower = name.toLowerCase()
  const entry = headers.find(([key]) => key.toLowerCase() === lower)
  return entry ? entry[1] : null
}

function removeHeaders(
  headers: Array<[string, string]>,
  names: string[],
): Array<[string, string]> {
  const lowered = new Set(names.map((name) => name.toLowerCase()))
  return headers.filter(([key]) => !lowered.has(key.toLowerCase()))
}

function encodeBody(prepared: PreparedHttpRequest): EncodedBody {
  const headers = [...prepared.headers]
  const body = prepared.body

  if (body.kind === 'none') return { buffer: null, headers }
  if (body.kind === 'text') {
    return { buffer: Buffer.from(body.text, 'utf8'), headers }
  }

  let boundary: string
  const existing = getHeader(headers, 'Content-Type')
  const boundaryMatch = existing
    ? /boundary="?([^";]+)"?/i.exec(existing)
    : null
  if (boundaryMatch) {
    boundary = boundaryMatch[1]
  } else {
    boundary = `----SearchClusterUI${Date.now().toString(16)}${Math.random()
      .toString(16)
      .slice(2)}`
    setHeader(
      headers,
      'Content-Type',
      existing
        ? `${existing}; boundary=${boundary}`
        : `multipart/form-data; boundary=${boundary}`,
    )
  }

  const chunks: Buffer[] = []
  for (const field of body.fields) {
    const name = field.key.replace(/["\r\n]/g, '_')
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${field.value}\r\n`,
        'utf8',
      ),
    )
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'))
  return { buffer: Buffer.concat(chunks), headers }
}

function headersToRecord(
  headers: Array<[string, string]>,
): Record<string, string> {
  const record: Record<string, string> = {}
  for (const [key, value] of headers) record[key] = value
  return record
}

function decodeBody(buffer: Buffer, encoding: string): Buffer {
  const normalized = encoding.toLowerCase().trim()
  try {
    if (normalized === 'gzip' || normalized === 'x-gzip') {
      return zlib.gunzipSync(buffer, { maxOutputLength: MAX_RESPONSE_BYTES })
    }
    if (normalized === 'deflate') {
      return zlib.inflateSync(buffer, { maxOutputLength: MAX_RESPONSE_BYTES })
    }
    if (normalized === 'br') {
      return zlib.brotliDecompressSync(buffer)
    }
  } catch {
    // Corrupt or oversized; show the raw bytes instead of failing the request.
  }
  return buffer
}

function requestOnce(
  url: string,
  method: string,
  headers: Array<[string, string]>,
  body: Buffer | null,
  verifyTls: boolean,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<RawResponse> {
  return new Promise<RawResponse>((resolve, reject) => {
    let target: URL
    try {
      target = new URL(url)
    } catch {
      reject(
        new Error(
          /\{\{[^}]+\}\}/.test(url)
            ? `Unresolved variable in URL: ${url}`
            : `Invalid URL: ${url}`,
        ),
      )
      return
    }

    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      reject(new Error(`Unsupported protocol "${target.protocol}" (use http or https)`))
      return
    }

    const transport = target.protocol === 'https:' ? https : http
    const requestHeaders = headersToRecord(headers)
    if (body && !headerPresent(headers, 'Content-Length')) {
      requestHeaders['Content-Length'] = String(body.length)
    }

    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const marks: TimingMarks = {
      start: now(),
      dnsEnd: null,
      connectEnd: null,
      tlsEnd: null,
      firstByte: null,
      end: now(),
    }

    const finish = (value: RawResponse) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve(value)
    }

    const fail = (error: Error) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    }

    function onAbort() {
      request.destroy(abortError())
    }

    let request: http.ClientRequest
    try {
      request = transport.request(
        target,
        {
          method,
          headers: requestHeaders,
          rejectUnauthorized: verifyTls,
          lookup: (hostname, options, callback) => {
            dns.lookup(hostname, options, (error, address, family) => {
              marks.dnsEnd = now()
              ;(
                callback as (
                  err: NodeJS.ErrnoException | null,
                  address: string,
                  family: number,
                ) => void
              )(error, address as string, family)
            })
          },
        },
        (response) => {
          marks.firstByte = now()
          const chunks: Buffer[] = []
          let received = 0
          let truncated = false

          const done = () => {
            const raw = Buffer.concat(chunks)
            const encoding = response.headers['content-encoding']
            const encodingValue = Array.isArray(encoding)
              ? encoding.join(',')
              : encoding ?? ''
            const decoded =
              truncated || encodingValue === ''
                ? raw
                : decodeBody(raw, encodingValue)
            const responseHeaders: http.IncomingHttpHeaders = { ...response.headers }
            if (!truncated && encodingValue !== '') {
              delete responseHeaders['content-encoding']
              delete responseHeaders['content-length']
            }
            finish({
              status: response.statusCode ?? 0,
              statusText: response.statusMessage ?? '',
              headers: responseHeaders,
              body: decoded,
              truncated,
              finalUrl: target.toString(),
              redirects: 0,
              marks: { ...marks, end: now() },
            })
          }

          response.on('data', (chunk: Buffer) => {
            if (truncated) return
            received += chunk.length
            if (received > MAX_RESPONSE_BYTES) {
              const remaining = MAX_RESPONSE_BYTES - (received - chunk.length)
              if (remaining > 0) chunks.push(chunk.subarray(0, remaining))
              truncated = true
              done()
              response.destroy()
              return
            }
            chunks.push(chunk)
          })
          response.on('end', done)
          response.on('error', (error) => fail(error))
        },
      )
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)))
      return
    }

    request.on('error', (error) => fail(error))
    request.on('socket', (socket) => {
      if (socket.connecting) {
        socket.once('connect', () => {
          marks.connectEnd = now()
        })
      } else {
        marks.connectEnd = now()
      }
      socket.once('secureConnect', () => {
        marks.tlsEnd = now()
      })
    })
    timer = setTimeout(() => {
      request.destroy(new Error(`Request timed out after ${timeoutMs} ms`))
    }, timeoutMs)

    if (signal) {
      if (signal.aborted) {
        request.destroy(abortError())
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    if (body) request.end(body)
    else request.end()
  })
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}

function isTextMime(contentType: string): boolean {
  const mime = contentType.split(';')[0].trim().toLowerCase()
  if (mime === '') return true
  if (mime.startsWith('text/')) return true
  return /json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|ndjson|yaml|csv/.test(
    mime,
  )
}

function normalizeError(error: unknown, url: string): Error {
  if (error instanceof Error && error.name === 'AbortError') return error
  const candidate = error as NodeJS.ErrnoException
  let host = url
  try {
    host = new URL(url).host
  } catch {
    // keep the raw URL in the message
  }
  if (candidate.code === 'ENOTFOUND') {
    return new Error(`Host not found: ${host}`)
  }
  if (candidate.code === 'ECONNREFUSED') {
    return new Error(`Connection refused: ${host}`)
  }
  if (candidate.code === 'CERT_HAS_EXPIRED') {
    return new Error(`TLS certificate has expired: ${host}`)
  }
  if (candidate.code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || candidate.code === 'SELF_SIGNED_CERT_IN_CHAIN') {
    return new Error(
      `TLS certificate is self-signed: ${host}. Disable "Verify TLS" to send anyway.`,
    )
  }
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * Send an arbitrary HTTP request from the main process. Follows redirects,
 * decompresses gzip/deflate/br, caps the response body and supports
 * cancellation through the standard AbortSignal bridge.
 */
export async function sendHttpRequest(
  input: HttpRequestDef,
  signal?: AbortSignal,
): Promise<HttpResponseData> {
  const started = Date.now()
  const prepared = prepareHttpRequest(input)
  const encoded = encodeBody(prepared)

  let currentUrl = prepared.url
  let currentMethod = prepared.method
  let currentHeaders = encoded.headers
  let currentBody = encoded.buffer
  let redirects = 0

  try {
    for (;;) {
      if (signal?.aborted) throw abortError()
      const response = await requestOnce(
        currentUrl,
        currentMethod,
        currentHeaders,
        currentMethod === 'GET' || currentMethod === 'HEAD' ? null : currentBody,
        prepared.verifyTls,
        prepared.timeoutMs,
        signal,
      )

      const location = response.headers.location
      if (isRedirect(response.status) && location && redirects < MAX_REDIRECTS) {
        const next = new URL(location, currentUrl).toString()
        redirects += 1
        const previousUrl = new URL(currentUrl)
        const nextUrl = new URL(next)
        if (
          previousUrl.protocol !== nextUrl.protocol ||
          previousUrl.hostname !== nextUrl.hostname ||
          previousUrl.port !== nextUrl.port
        ) {
          currentHeaders = removeHeaders(currentHeaders, [
            'Authorization',
            'Proxy-Authorization',
            'Cookie',
          ])
        }
        // 301/302/303 turn non-GET requests into GET, matching browsers/cURL.
        if (
          response.status === 303 ||
          ((response.status === 301 || response.status === 302) &&
            currentMethod !== 'GET' &&
            currentMethod !== 'HEAD')
        ) {
          currentMethod = currentMethod === 'HEAD' ? 'HEAD' : 'GET'
          currentBody = null
          currentHeaders = removeHeaders(currentHeaders, [
            'Content-Type',
            'Content-Length',
            'Transfer-Encoding',
          ])
        }
        currentUrl = next
        continue
      }

      return finalize(response, redirects, started)
    }
  } catch (error) {
    throw normalizeError(error, currentUrl)
  }
}

function computeTimings(
  marks: TimingMarks,
  totalMs: number,
): HttpResponseTimings {
  const start = marks.start
  const dnsEnd = marks.dnsEnd ?? start
  const connectEnd = marks.connectEnd ?? dnsEnd
  const tlsEnd = marks.tlsEnd ?? connectEnd
  const firstByte = marks.firstByte ?? tlsEnd
  const end = marks.end
  const clamp = (value: number) =>
    Number.isFinite(value) && value > 0 ? value : 0
  return {
    dnsMs: clamp(dnsEnd - start),
    tcpMs: clamp(connectEnd - dnsEnd),
    tlsMs: clamp(tlsEnd - connectEnd),
    waitingMs: clamp(firstByte - tlsEnd),
    downloadMs: clamp(end - firstByte),
    totalMs,
  }
}

function finalize(
  response: RawResponse,
  redirects: number,
  started: number,
): HttpResponseData {
  const contentType = headerToString(response.headers['content-type'])
  const binary = !isTextMime(contentType)
  const headers: HttpHeaderPair[] = []
  for (const [key, value] of Object.entries(response.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      for (const entry of value) headers.push({ key, value: entry })
    } else {
      headers.push({ key, value: String(value) })
    }
  }

  return {
    status: response.status,
    statusText: response.statusText,
    headers,
    body: response.body.toString('utf8'),
    bodyBase64: binary ? response.body.toString('base64') : null,
    binary,
    contentType,
    truncated: response.truncated,
    sizeBytes: response.body.length,
    durationMs: Date.now() - started,
    finalUrl: response.finalUrl,
    redirects,
    timings: computeTimings(response.marks, Date.now() - started),
  }
}

function headerToString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.join(', ')
  return value ?? ''
}
