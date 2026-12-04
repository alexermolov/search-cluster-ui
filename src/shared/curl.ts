/**
 * cURL import/export for the Postman mode.
 *
 * Import understands the subset of flags that carry request semantics
 * (method, URL, headers, body, auth, timeout, TLS verification) and lays them
 * out into the request model. Unknown flags are ignored so pasting a command
 * copied from a browser devtools network panel just works.
 *
 * Export targets two shells: Windows `cmd.exe` (`curl.exe`, double-quoted
 * arguments with `\"` escapes and `^` line continuations) and POSIX `bash`
 * (`curl`, single-quoted arguments and `\` continuations).
 */

import {
  DEFAULT_HTTP_TIMEOUT_MS,
  type HttpAuth,
  type HttpBody,
  type HttpKeyValue,
  type HttpRequestDef,
  appendQueryPairs,
  buildRequestBody,
  buildUrl,
  makeKeyValue,
  parseQueryString,
  resolveHeaders,
  splitUrlQuery,
} from './postman'

/** Flags that consume the next token as their value. */
const VALUE_FLAGS = new Set([
  '--request',
  '--header',
  '--data',
  '--data-raw',
  '--data-ascii',
  '--data-binary',
  '--data-urlencode',
  '--json',
  '--url',
  '--user',
  '--user-agent',
  '--referer',
  '--cookie',
  '--cookie-jar',
  '--form',
  '--form-string',
  '--max-time',
  '--connect-timeout',
  '--oauth2-bearer',
  '--proxy',
  '--proxy-user',
  '--cacert',
  '--cert',
  '--key',
  '--output',
  '--upload-file',
  '--resolve',
  '--interface',
  '--limit-rate',
  '--retry',
  '--retry-delay',
  '--retry-max-time',
  '--dump-header',
  '--write-out',
])

const BOOLEAN_LONG_FLAGS = new Set([
  '--get',
  '--head',
  '--insecure',
  '--location',
  '--location-trusted',
  '--compressed',
  '--silent',
  '--show-error',
  '--verbose',
  '--include',
  '--fail',
  '--fail-with-body',
  '--globoff',
  '--no-buffer',
  '--http1.0',
  '--http1.1',
  '--http2',
  '--http2-prior-knowledge',
  '--tlsv1.2',
  '--tlsv1.3',
  '--ipv4',
  '--ipv6',
  '--no-progress-meter',
  '--path-as-is',
])

interface ParsedCurl {
  method: string | null
  url: string | null
  headers: Array<[string, string]>
  data: string[]
  formFields: Array<[string, string]>
  json: boolean
  get: boolean
  head: boolean
  verifyTls: boolean
  basicUser: string | null
  bearerToken: string | null
  timeoutMs: number | null
}

/**
 * Join Windows (`^`), Unix (`\`) and PowerShell (`` ` ``) line continuations,
 * then drop a leading shell prompt if the user copied one.
 *
 * A doubled backslash (`\\`) is accepted as well: commands copied from docs,
 * JSON strings or chat clients often escape the trailing backslash, and
 * collapsing only one of the two would leave a stray `\` behind that swallows
 * the following flag.
 */
function normalizeCommand(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/(?:\\{1,2}|\^|`)[ \t]*\n/g, ' ')
    .replace(/^\s*(?:\$|>|PS[^>\n]*>|[A-Za-z]:\\[^>\n]*>)\s*/i, '')
    .trim()
}

/**
 * Shell-like tokenizer that accepts single quotes, double quotes (with `\"` /
 * `\\` escapes) and unquoted backslash / caret escapes. It intentionally does
 * not expand variables or globs.
 */
function tokenize(command: string): string[] {
  const tokens: string[] = []
  let current = ''
  let hasCurrent = false
  let index = 0

  const flush = () => {
    if (hasCurrent) {
      tokens.push(current)
      current = ''
      hasCurrent = false
    }
  }

  while (index < command.length) {
    const char = command[index]

    if (/\s/.test(char)) {
      flush()
      index += 1
      continue
    }

    if (char === "'") {
      hasCurrent = true
      index += 1
      while (index < command.length && command[index] !== "'") {
        current += command[index]
        index += 1
      }
      index += 1
      continue
    }

    if (char === '"') {
      hasCurrent = true
      index += 1
      while (index < command.length && command[index] !== '"') {
        if (command[index] === '\\' && index + 1 < command.length) {
          const next = command[index + 1]
          if (
            next === '"' ||
            next === '\\' ||
            next === '$' ||
            next === '`'
          ) {
            current += next
            index += 2
            continue
          }
          current += '\\'
          index += 1
          continue
        }
        current += command[index]
        index += 1
      }
      index += 1
      continue
    }

    if (char === '\\' && index + 1 < command.length) {
      current += command[index + 1]
      hasCurrent = true
      index += 2
      continue
    }

    if (char === '^' && index + 1 < command.length) {
      const next = command[index + 1]
      if (next === '"' || next === '^' || next === ' ' || next === '\t') {
        current += next
        hasCurrent = true
        index += 2
        continue
      }
    }

    current += char
    hasCurrent = true
    index += 1
  }

  flush()
  return tokens
}

function parseHeaderToken(value: string): [string, string] | null {
  const separator = value.indexOf(':')
  if (separator <= 0) return null
  const key = value.slice(0, separator).trim()
  if (!key) return null
  return [key, value.slice(separator + 1).replace(/^\s+/, '')]
}

function headerValue(
  headers: Array<[string, string]>,
  name: string,
): string | null {
  const lower = name.toLowerCase()
  for (const [key, value] of headers) {
    if (key.toLowerCase() === lower) return value
  }
  return null
}

function hasHeader(headers: Array<[string, string]>, name: string): boolean {
  return headerValue(headers, name) !== null
}

function setDefaultHeader(
  headers: Array<[string, string]>,
  name: string,
  value: string,
): void {
  if (!hasHeader(headers, name)) headers.push([name, value])
}

function encodeDataUrlencode(value: string): string {
  // File-backed data (`--data-urlencode name@file`) cannot be read here;
  // keep it literal so the user can replace it with the real value.
  if (/^[^=]*@[^=]*$/.test(value) && !value.includes('=')) return value
  const separator = value.indexOf('=')
  if (separator >= 0) {
    return `${value.slice(0, separator)}=${encodeURIComponent(
      value.slice(separator + 1),
    )}`
  }
  if (value.startsWith('=')) return encodeURIComponent(value.slice(1))
  return encodeURIComponent(value)
}

function looksLikeJson(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false
  try {
    JSON.parse(trimmed)
    return true
  } catch {
    return false
  }
}

function parseFlags(tokens: string[]): ParsedCurl {
  const state: ParsedCurl = {
    method: null,
    url: null,
    headers: [],
    data: [],
    formFields: [],
    json: false,
    get: false,
    head: false,
    verifyTls: true,
    basicUser: null,
    bearerToken: null,
    timeoutMs: null,
  }

  const addData = (value: string) => {
    state.data.push(value)
  }

  const nextShortValue = (
    rest: string,
    tokensList: string[],
    cursor: number,
  ): { value: string; consumedNext: boolean } => {
    if (rest !== '') return { value: rest, consumedNext: false }
    if (cursor + 1 < tokensList.length) {
      return { value: tokensList[cursor + 1], consumedNext: true }
    }
    return { value: '', consumedNext: false }
  }

  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index]

    if (token.startsWith('--')) {
      let name = token
      let inline: string | null = null
      const equals = token.indexOf('=')
      if (equals > 0) {
        name = token.slice(0, equals)
        inline = token.slice(equals + 1)
      }
      const takeValue = (): string => {
        if (inline !== null) return inline
        if (index + 1 < tokens.length) {
          index += 1
          return tokens[index]
        }
        return ''
      }

      if (name === '--get') {
        state.get = true
        continue
      }
      if (name === '--head') {
        state.head = true
        continue
      }
      if (name === '--insecure') {
        state.verifyTls = false
        continue
      }
      if (name === '--json') {
        state.json = true
        addData(takeValue())
        continue
      }
      if (name === '--oauth2-bearer') {
        state.bearerToken = takeValue()
        continue
      }

      if (VALUE_FLAGS.has(name)) {
        const value = takeValue()
        switch (name) {
          case '--request':
            state.method = value.toUpperCase()
            break
          case '--header': {
            const header = parseHeaderToken(value)
            if (header) state.headers.push(header)
            break
          }
          case '--data':
          case '--data-raw':
          case '--data-ascii':
          case '--data-binary':
            addData(value)
            break
          case '--data-urlencode':
            addData(encodeDataUrlencode(value))
            break
          case '--url':
            state.url = value
            break
          case '--user':
            state.basicUser = value
            break
          case '--user-agent':
            setDefaultHeader(state.headers, 'User-Agent', value)
            break
          case '--referer':
            setDefaultHeader(state.headers, 'Referer', value)
            break
          case '--cookie':
            setDefaultHeader(state.headers, 'Cookie', value)
            break
          case '--form':
          case '--form-string': {
            const separator = value.indexOf('=')
            if (separator >= 0) {
              state.formFields.push([
                value.slice(0, separator),
                value.slice(separator + 1),
              ])
            }
            break
          }
          case '--max-time': {
            const seconds = Number(value)
            if (Number.isFinite(seconds) && seconds > 0) {
              state.timeoutMs = Math.round(seconds * 1000)
            }
            break
          }
          default:
            // Value consumed, flag intentionally ignored.
            break
        }
        continue
      }

      if (BOOLEAN_LONG_FLAGS.has(name) || name.startsWith('--')) {
        continue
      }
      continue
    }

    if (token.startsWith('-') && token.length > 1) {
      let rest = token.slice(1)
      while (rest.length > 0) {
        const flag = rest[0]
        rest = rest.slice(1)
        switch (flag) {
          case 'X': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            state.method = value.toUpperCase()
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'H': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            const header = parseHeaderToken(value)
            if (header) state.headers.push(header)
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'd': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            addData(value)
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'u': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            state.basicUser = value
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'A': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            setDefaultHeader(state.headers, 'User-Agent', value)
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'e': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            setDefaultHeader(state.headers, 'Referer', value)
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'b': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            setDefaultHeader(state.headers, 'Cookie', value)
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'F': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            const separator = value.indexOf('=')
            if (separator >= 0) {
              state.formFields.push([
                value.slice(0, separator),
                value.slice(separator + 1),
              ])
            }
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'm': {
            const { value, consumedNext } = nextShortValue(
              rest,
              tokens,
              index,
            )
            const seconds = Number(value)
            if (Number.isFinite(seconds) && seconds > 0) {
              state.timeoutMs = Math.round(seconds * 1000)
            }
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'o':
          case 'T':
          case 'x':
          case 'c': {
            const { consumedNext } = nextShortValue(rest, tokens, index)
            rest = ''
            if (consumedNext) index += 1
            break
          }
          case 'G':
            state.get = true
            break
          case 'I':
            state.head = true
            break
          case 'k':
            state.verifyTls = false
            break
          default:
            // Boolean or unknown short flag; ignore.
            break
        }
      }
      continue
    }

    // Leftover continuation characters (`` ` ``, `^`, `\\`) are paste
    // artifacts, never a URL.
    if (/^[\\^`\s]*$/.test(token)) continue

    // First bare token is the URL; extras are ignored.
    if (state.url === null) state.url = token
  }

  return state
}

function buildBody(
  state: ParsedCurl,
  contentType: string | null,
): HttpBody {
  if (state.formFields.length > 0) {
    const items: HttpKeyValue[] = state.formFields.map(([key, value]) =>
      makeKeyValue(key, value),
    )
    return { mode: 'formdata', items }
  }

  if (state.data.length === 0) return { mode: 'none' }
  const joined = state.data.join('&')

  if (state.json) {
    return { mode: 'raw', content: joined, language: 'json' }
  }

  if (contentType && /application\/x-www-form-urlencoded/i.test(contentType)) {
    return { mode: 'urlencoded', items: parseQueryString(joined) }
  }

  if (contentType && /json/i.test(contentType)) {
    return { mode: 'raw', content: joined, language: 'json' }
  }

  if (!contentType && looksLikeJson(joined)) {
    return { mode: 'raw', content: joined, language: 'json' }
  }

  if (!contentType) {
    // cURL's default Content-Type for `-d` is form-urlencoded.
    return { mode: 'urlencoded', items: parseQueryString(joined) }
  }

  return { mode: 'raw', content: joined, language: 'text' }
}

/**
 * Parse a cURL command into a request. Throws a user-facing error when the
 * command is not cURL or lacks a URL.
 */
export function parseCurl(input: string): HttpRequestDef {
  const command = normalizeCommand(input)
  if (!command) throw new Error('Paste a cURL command to import')

  const tokens = tokenize(command)
  if (tokens.length === 0) throw new Error('Paste a cURL command to import')

  const executable = tokens[0].replace(/^.*[\\/]/, '').toLowerCase()
  if (executable !== 'curl' && executable !== 'curl.exe') {
    throw new Error('Only cURL commands are supported (the command must start with "curl")')
  }

  const state = parseFlags(tokens)
  if (!state.url) throw new Error('The cURL command has no URL')

  // cURL defaults to http:// when the URL has no scheme.
  let url = state.url
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !url.startsWith('{{')) {
    url = `http://${url}`
  }

  const { base, query } = splitUrlQuery(url)
  let params: HttpKeyValue[]
  let body: HttpBody

  if (state.get) {
    const combined = [query, ...state.data].filter(Boolean).join('&')
    params = parseQueryString(combined)
    body = { mode: 'none' }
  } else {
    params = parseQueryString(query)
    body = buildBody(state, headerValue(state.headers, 'content-type'))
  }

  // Keep --json faithful: cURL adds both headers automatically.
  if (state.json) {
    setDefaultHeader(state.headers, 'Content-Type', 'application/json')
    setDefaultHeader(state.headers, 'Accept', 'application/json')
  }

  const auth: HttpAuth = state.basicUser
    ? (() => {
        const separator = state.basicUser.indexOf(':')
        return separator >= 0
          ? {
              mode: 'basic' as const,
              username: state.basicUser.slice(0, separator),
              password: state.basicUser.slice(separator + 1),
            }
          : {
              mode: 'basic' as const,
              username: state.basicUser,
              password: '',
            }
      })()
    : state.bearerToken
      ? { mode: 'bearer', token: state.bearerToken }
      : { mode: 'none' }

  const method = state.get
    ? 'GET'
    : state.method ??
      (state.head
        ? 'HEAD'
        : body.mode !== 'none' || state.formFields.length > 0
          ? 'POST'
          : 'GET')

  return {
    method,
    url: base,
    params,
    headers: state.headers.map(([key, value]) => makeKeyValue(key, value)),
    body,
    auth,
    settings: {
      verifyTls: state.verifyTls,
      timeoutMs: state.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS,
    },
  }
}

/** Shell flavour targeted by cURL export. */
export type CurlFormat = 'windows' | 'bash'

/** Quote one argument for `cmd.exe` / CreateProcess. */
function quoteCmd(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`
}

/** Quote one argument for `bash` using POSIX single quotes. */
function quotePosix(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/**
 * Render the request as cURL arguments, quoting with the supplied shell
 * function. Shared by the Windows and bash exporters so both stay in sync.
 */
function buildCurl(
  request: HttpRequestDef,
  executable: string,
  quote: (value: string) => string,
  continuation: string,
): string {
  const method = (request.method || 'GET').toUpperCase()
  const preparedBody = buildRequestBody(request)
  const hasBody = preparedBody.kind !== 'none'

  let url = buildUrl(request)
  if (request.auth.mode === 'apikey' && request.auth.in === 'query') {
    url = appendQueryPairs(url, [[request.auth.key, request.auth.value]])
  }

  const args: string[] = []
  if (method !== 'GET' || hasBody) args.push(`-X ${method}`)
  args.push(quote(url))

  for (const [key, value] of resolveHeaders(request, {
    basicAuthHeader: false,
  })) {
    args.push(`-H ${quote(`${key}: ${value}`)}`)
  }

  if (request.auth.mode === 'basic') {
    args.push(
      `-u ${quote(`${request.auth.username}:${request.auth.password}`)}`,
    )
  }

  switch (request.body.mode) {
    case 'raw':
      if (request.body.content !== '') {
        args.push(`--data-raw ${quote(request.body.content)}`)
      }
      break
    case 'urlencoded':
      for (const item of request.body.items) {
        if (!item.enabled || !item.key.trim()) continue
        args.push(
          `--data-urlencode ${quote(`${item.key.trim()}=${item.value}`)}`,
        )
      }
      break
    case 'formdata':
      for (const item of request.body.items) {
        if (!item.enabled || !item.key.trim()) continue
        args.push(`-F ${quote(`${item.key.trim()}=${item.value}`)}`)
      }
      break
    case 'graphql':
      if (preparedBody.kind === 'text') {
        args.push(`--data-raw ${quote(preparedBody.text)}`)
      }
      break
    case 'none':
      break
  }

  if (!request.settings?.verifyTls) args.push('-k')

  if (args.length === 1) return `${executable} ${args[0]}`
  return `${executable} ${args.join(continuation)}`
}

/**
 * Render a request as a Windows cURL command using `curl.exe`, `^`
 * continuations and double-quoted arguments.
 */
export function toCurlWindows(request: HttpRequestDef): string {
  return buildCurl(request, 'curl.exe', quoteCmd, ' ^\r\n  ')
}

/**
 * Render a request as a POSIX cURL command using `curl`, `\` continuations
 * and single-quoted arguments.
 */
export function toCurlBash(request: HttpRequestDef): string {
  return buildCurl(request, 'curl', quotePosix, ' \\\r\n  ')
}

/** Render a request in the requested shell flavour. */
export function toCurl(request: HttpRequestDef, format: CurlFormat): string {
  return format === 'bash' ? toCurlBash(request) : toCurlWindows(request)
}
