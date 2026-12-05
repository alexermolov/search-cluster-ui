/**
 * Parser for the plain-text `.http` / `.rest` request format used by the
 * IntelliJ HTTP Client and the VS Code "REST Client" extension.
 *
 * The format is deliberately line based:
 *
 *   @baseUrl = https://api.example.com
 *   @token = abc123
 *
 *   ### List users
 *   GET {{baseUrl}}/users?limit=10
 *   Authorization: Bearer {{token}}
 *
 *   ### Create user
 *   POST {{baseUrl}}/users
 *   Content-Type: application/json
 *
 *   { "name": "John" }
 *
 * Requests are separated by lines that start with `###`. File-level (and
 * request-level) variables declared with `@name = value` are lifted into the
 * resulting collection so that `{{name}}` references keep resolving.
 */

import {
  DEFAULT_HTTP_TIMEOUT_MS,
  HTTP_METHODS,
  makeKeyValue,
  makeRequestItem,
  newPostmanId,
  parseQueryString,
  splitUrlQuery,
  type CollectionNode,
  type HttpBodyLanguage,
  type HttpKeyValue,
  type HttpRequestDef,
  type PostmanCollection,
} from './postman'

const KNOWN_METHODS: ReadonlySet<string> = new Set(HTTP_METHODS)

const VARIABLE_LINE = /^@([A-Za-z0-9_.-]+)\s*=\s*(.*)$/
const NAME_ANNOTATION = /^[#/]+\s*@name\s+(\S.*)$/
const REQUEST_LINE = /^([A-Za-z]+)\s+(\S.*)$/
const HEADER_LINE = /^([^:]+):\s*(.*)$/
const SEPARATOR_LINE = /^###/

interface ParsedBlock {
  variables: HttpKeyValue[]
  request: HttpRequestDef | null
  name: string
}

/** Split the file into blocks at every `###` separator line. */
function splitBlocks(lines: string[]): Array<{ nameHint: string; lines: string[] }> {
  const blocks: Array<{ nameHint: string; lines: string[] }> = []
  let current = { nameHint: '', lines: [] as string[] }
  for (const line of lines) {
    if (SEPARATOR_LINE.test(line)) {
      blocks.push(current)
      current = { nameHint: line.replace(SEPARATOR_LINE, '').trim(), lines: [] }
    } else {
      current.lines.push(line)
    }
  }
  blocks.push(current)
  return blocks
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (
    trimmed.length >= 2 &&
    (trimmed[0] === '"' || trimmed[0] === "'") &&
    trimmed[trimmed.length - 1] === trimmed[0]
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function looksLikeUrl(text: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:\/\/|\/|\{\{|localhost)/i.test(text)
}

/** Drop the trailing response handler (`> {% ... %}`) / reference section. */
function cleanBody(bodyLines: string[]): string {
  const kept: string[] = []
  for (const line of bodyLines) {
    const trimmed = line.trimStart()
    if (trimmed.startsWith('>') || trimmed.startsWith('??')) break
    kept.push(line)
  }
  return kept.join('\n').replace(/\s+$/, '')
}

function bodyLanguage(headers: HttpKeyValue[], body: string): HttpBodyLanguage {
  const contentType =
    headers
      .find(
        (header) =>
          header.enabled && header.key.trim().toLowerCase() === 'content-type',
      )
      ?.value.toLowerCase() ?? ''
  if (contentType.includes('json')) return 'json'
  if (contentType.includes('xml')) return 'xml'
  if (contentType.includes('html')) return 'html'
  const start = body.trimStart()
  if (start.startsWith('{') || start.startsWith('[')) return 'json'
  if (start.startsWith('<')) return 'xml'
  return 'text'
}

function deriveName(method: string, url: string): string {
  const { base } = splitUrlQuery(url.trim())
  const withHost = /^[a-z][a-z0-9+.-]*:\/\/[^/]+(\/.*)?$/i.exec(base)
  const path = withHost ? withHost[1] || '/' : base || url
  return `${method} ${path}`.trim().slice(0, 80)
}

function parseBlock(block: { nameHint: string; lines: string[] }): ParsedBlock {
  const variables: HttpKeyValue[] = []
  const headers: HttpKeyValue[] = []
  const bodyLines: string[] = []
  let nameAnnotation = ''
  let method: string | null = null
  let url = ''
  let phase: 'preamble' | 'headers' | 'body' = 'preamble'

  const readVariable = (trimmed: string): boolean => {
    const match = VARIABLE_LINE.exec(trimmed)
    if (!match) return false
    variables.push(makeKeyValue(match[1], unquote(match[2])))
    return true
  }

  for (const rawLine of block.lines) {
    if (phase === 'body') {
      bodyLines.push(rawLine)
      continue
    }

    const trimmed = rawLine.trim()

    if (phase === 'preamble') {
      if (trimmed === '') continue
      const annotation = NAME_ANNOTATION.exec(trimmed)
      if (annotation) {
        nameAnnotation = annotation[1].trim()
        continue
      }
      if (trimmed.startsWith('//') || trimmed.startsWith('#')) continue
      if (readVariable(trimmed)) continue

      const requestMatch = REQUEST_LINE.exec(trimmed)
      if (requestMatch && KNOWN_METHODS.has(requestMatch[1].toUpperCase())) {
        method = requestMatch[1].toUpperCase()
        url = requestMatch[2].trim()
        phase = 'headers'
        continue
      }
      if (looksLikeUrl(trimmed)) {
        method = 'GET'
        url = trimmed
        phase = 'headers'
        continue
      }
      continue
    }

    // phase === 'headers'
    if (trimmed === '') {
      phase = 'body'
      continue
    }
    const annotation = NAME_ANNOTATION.exec(trimmed)
    if (annotation) {
      nameAnnotation = annotation[1].trim()
      continue
    }
    if (readVariable(trimmed)) continue

    let headerText = trimmed
    let enabled = true
    if (headerText.startsWith('//')) {
      headerText = headerText.slice(2).trim()
      enabled = false
    } else if (headerText.startsWith('#')) {
      headerText = headerText.slice(1).trim()
      enabled = false
    }
    const header = HEADER_LINE.exec(headerText)
    if (header) {
      headers.push(makeKeyValue(header[1].trim(), header[2].trim(), enabled))
    }
  }

  if (method === null) {
    return { variables, request: null, name: '' }
  }

  const body = cleanBody(bodyLines)
  const { base, query } = splitUrlQuery(url)
  const request: HttpRequestDef = {
    method,
    url: base,
    params: query ? parseQueryString(query) : [],
    headers,
    body:
      body === ''
        ? { mode: 'none' }
        : { mode: 'raw', content: body, language: bodyLanguage(headers, body) },
    auth: { mode: 'none' },
    settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
    inheritSettings: true,
  }

  const name =
    block.nameHint || nameAnnotation || deriveName(method, url)
  return { variables, request, name }
}

/**
 * Parse a `.http` / `.rest` file into a single Postman collection.
 *
 * The function never throws on malformed input: unknown lines are ignored and
 * the resulting collection simply contains the requests that could be parsed.
 */
export function parseHttpFile(
  content: string,
  options: { name?: string } = {},
): PostmanCollection {
  const normalized = content.replace(/\r\n?/g, '\n')
  const blocks = splitBlocks(normalized.split('\n'))

  const variableMap = new Map<string, HttpKeyValue>()
  const items: CollectionNode[] = []

  for (const block of blocks) {
    const parsed = parseBlock(block)
    for (const variable of parsed.variables) {
      // Last definition wins, mirroring the format's sequential semantics.
      variableMap.set(variable.key, variable)
    }
    if (parsed.request) {
      items.push(makeRequestItem(parsed.name, parsed.request))
    }
  }

  const now = Date.now()
  return {
    id: newPostmanId('col'),
    name: options.name?.trim() || 'Imported HTTP file',
    description: '',
    variables: [...variableMap.values()],
    auth: { mode: 'none' },
    settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
    items,
    createdAt: now,
    updatedAt: now,
  }
}
