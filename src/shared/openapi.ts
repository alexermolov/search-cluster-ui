/**
 * Convert an OpenAPI 2.0 (Swagger) or OpenAPI 3.x document into the app's
 * Postman-like collection model.
 *
 * The converter is intentionally dependency-free: the caller is expected to
 * hand in a parsed JavaScript object (JSON.parse or a YAML loader). Local
 * `$ref` pointers (`#/components/...`, `#/definitions/...`) are resolved; remote
 * references are left untouched because the app is offline-first.
 *
 * The result is a single collection:
 * - `baseUrl` collection variable built from `servers[0]` (v3) or
 *   `schemes`/`host`/`basePath` (v2);
 * - requests grouped into folders by their first tag;
 * - path/query/header parameters, request bodies and security schemes mapped
 *   onto the request fields the editor already understands.
 */

import {
  DEFAULT_HTTP_TIMEOUT_MS,
  makeFolder,
  makeKeyValue,
  makeRequestItem,
  newPostmanId,
  type CollectionNode,
  type HttpAuth,
  type HttpBody,
  type HttpKeyValue,
  type HttpRequestDef,
  type PostmanCollection,
} from './postman'

type Dict = Record<string, unknown>

const OPERATION_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const


function isObject(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function decodePointer(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~')
}

/** Resolve local `#/...` JSON pointers against the document root. */
function createRefResolver(root: Dict) {
  const cache = new Map<string, unknown>()

  function resolvePointer(ref: string): unknown {
    if (!ref.startsWith('#/')) return undefined
    const segments = ref.slice(2).split('/').map(decodePointer)
    let current: unknown = root
    for (const segment of segments) {
      if (isObject(current)) {
        current = current[segment]
      } else if (Array.isArray(current)) {
        current = current[Number(segment)]
      } else {
        return undefined
      }
    }
    return current
  }

  function deref(value: unknown, depth = 0): unknown {
    if (depth > 25 || !isObject(value)) return value
    const ref = asString(value.$ref)
    if (ref === '') return value
    if (cache.has(ref)) return cache.get(ref)
    const target = resolvePointer(ref)
    cache.set(ref, target)
    return deref(target, depth + 1)
  }

  return { deref }
}

/** True when the parsed document looks like an OpenAPI/Swagger spec. */
export function isOpenApiDocument(value: unknown): boolean {
  if (!isObject(value)) return false
  const hasVersion =
    typeof value.openapi === 'string' || typeof value.swagger === 'string'
  return hasVersion && isObject(value.info)
}

function scalarString(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return 'null'
  }
}

function stringExample(schema: Dict): string {
  const format = asString(schema.format).toLowerCase()
  switch (format) {
    case 'date-time':
      return '2024-01-01T00:00:00Z'
    case 'date':
      return '2024-01-01'
    case 'time':
      return '00:00:00'
    case 'email':
      return 'user@example.com'
    case 'uuid':
      return '00000000-0000-0000-0000-000000000000'
    case 'uri':
    case 'url':
      return 'https://example.com'
    case 'hostname':
      return 'example.com'
    case 'ipv4':
      return '127.0.0.1'
    case 'ipv6':
      return '::1'
    case 'byte':
      return 'c3RyaW5n'
    case 'password':
      return 'password'
    case 'binary':
      return ''
    default:
      return 'string'
  }
}

/** Build a representative value for a JSON schema, for generated bodies. */
function exampleFromSchema(
  schema: unknown,
  deref: (value: unknown, depth?: number) => unknown,
  depth: number,
): unknown {
  if (depth > 10) return null
  const node = deref(schema)
  if (!isObject(node)) return null

  if (node.example !== undefined) return node.example
  if (node.default !== undefined) return node.default
  const examples = asArray(node.examples)
  if (examples.length > 0) return deref(examples[0])
  const enumValues = asArray(node.enum)
  if (enumValues.length > 0) return enumValues[0]

  if (Array.isArray(node.allOf)) {
    const merged: Dict = {}
    for (const part of node.allOf) {
      const value = exampleFromSchema(part, deref, depth + 1)
      if (isObject(value)) Object.assign(merged, value)
    }
    return merged
  }
  for (const key of ['oneOf', 'anyOf'] as const) {
    const options = asArray(node[key])
    if (options.length > 0) {
      return exampleFromSchema(options[0], deref, depth + 1)
    }
  }

  const type = asString(node.type)
  switch (type) {
    case 'object': {
      const properties = isObject(node.properties) ? node.properties : {}
      const result: Dict = {}
      for (const [name, property] of Object.entries(properties)) {
        result[name] = exampleFromSchema(property, deref, depth + 1)
      }
      return result
    }
    case 'array':
      return [exampleFromSchema(node.items, deref, depth + 1)]
    case 'integer':
    case 'number':
      return 0
    case 'boolean':
      return true
    case 'string':
      return stringExample(node)
    default:
      if (isObject(node.properties)) {
        return exampleFromSchema({ ...node, type: 'object' }, deref, depth)
      }
      return null
  }
}

/** Example value for a single parameter (path/query/header). */
function parameterValue(
  parameter: unknown,
  deref: (value: unknown, depth?: number) => unknown,
): string {
  const node = deref(parameter)
  if (!isObject(node)) return ''
  if (node.example !== undefined) return scalarString(node.example)
  if (isObject(node.examples)) {
    const first = Object.values(node.examples)[0]
    const resolved = deref(first)
    if (isObject(resolved) && resolved.value !== undefined) {
      return scalarString(resolved.value)
    }
  }
  const schema = deref(node.schema)
  if (isObject(schema)) {
    if (schema.example !== undefined) return scalarString(schema.example)
    if (schema.default !== undefined) return scalarString(schema.default)
    const enumValues = asArray(schema.enum)
    if (enumValues.length > 0) return scalarString(enumValues[0])
  }
  if (node.default !== undefined) return scalarString(node.default)
  return ''
}

function parameterDescription(
  parameter: unknown,
  deref: (value: unknown, depth?: number) => unknown,
): string | undefined {
  const node = deref(parameter)
  if (!isObject(node)) return undefined
  const description = asString(node.description)
  return description === '' ? undefined : description
}

function collectParameters(
  pathItem: Dict,
  operation: Dict,
  deref: (value: unknown, depth?: number) => unknown,
): Dict[] {
  const merged = new Map<string, Dict>()
  for (const source of [pathItem.parameters, operation.parameters]) {
    for (const parameter of asArray(source)) {
      const node = deref(parameter)
      if (!isObject(node)) continue
      const name = asString(node.name)
      const location = asString(node.in)
      if (name === '' || location === '') continue
      merged.set(`${location}:${name}`, node)
    }
  }
  return [...merged.values()]
}

function itemsFromSchema(
  schema: unknown,
  deref: (value: unknown, depth?: number) => unknown,
  example: unknown,
): HttpKeyValue[] {
  const node = deref(schema)
  const properties = isObject(node) && isObject(node.properties) ? node.properties : {}
  const source = isObject(example) ? example : null
  const items: HttpKeyValue[] = []
  for (const [key, property] of Object.entries(properties)) {
    const value =
      source !== null && key in source
        ? source[key]
        : exampleFromSchema(property, deref, 0)
    items.push(makeKeyValue(key, scalarString(value)))
  }
  if (items.length === 0 && source !== null) {
    for (const [key, value] of Object.entries(source)) {
      items.push(makeKeyValue(key, scalarString(value)))
    }
  }
  return items
}

function pickMediaType(content: Dict): string | null {
  const keys = Object.keys(content)
  if (keys.length === 0) return null
  const json = keys.find((key) => /json/i.test(key))
  return json ?? keys[0]
}

function bodyFromMedia(
  mediaType: string,
  media: unknown,
  deref: (value: unknown, depth?: number) => unknown,
): HttpBody {
  const node = isObject(media) ? media : {}
  let example = node.example
  if (example === undefined && isObject(node.examples)) {
    const first = Object.values(node.examples)[0]
    const resolved = deref(first)
    if (isObject(resolved) && resolved.value !== undefined) {
      example = resolved.value
    }
  }
  const schema = deref(node.schema)
  const lower = mediaType.toLowerCase()

  if (lower.includes('json')) {
    const value =
      example !== undefined ? example : exampleFromSchema(schema, deref, 0)
    return { mode: 'raw', language: 'json', content: safeStringify(value) }
  }
  if (lower.includes('x-www-form-urlencoded')) {
    return { mode: 'urlencoded', items: itemsFromSchema(schema, deref, example) }
  }
  if (lower.includes('multipart/form-data')) {
    return { mode: 'formdata', items: itemsFromSchema(schema, deref, example) }
  }

  const text = example !== undefined ? scalarString(example) : ''
  if (text === '') return { mode: 'none' }
  const language = lower.includes('xml')
    ? 'xml'
    : lower.includes('html')
      ? 'html'
      : 'text'
  return { mode: 'raw', language, content: text }
}

interface SecurityResult {
  auth: HttpAuth
  /** Placeholder variable names that should exist in the collection. */
  variables: string[]
}

function securitySchemeToAuth(scheme: Dict): SecurityResult | null {
  const type = asString(scheme.type).toLowerCase()
  if (type === 'apikey') {
    const key = asString(scheme.name) || 'X-API-Key'
    const location = asString(scheme.in).toLowerCase() === 'query' ? 'query' : 'header'
    return {
      auth: { mode: 'apikey', key, value: '{{apiKey}}', in: location },
      variables: ['apiKey'],
    }
  }
  if (type === 'http') {
    const schemeName = asString(scheme.scheme).toLowerCase()
    if (schemeName === 'basic') {
      return {
        auth: { mode: 'basic', username: '{{username}}', password: '{{password}}' },
        variables: ['username', 'password'],
      }
    }
    return {
      auth: { mode: 'bearer', token: '{{token}}' },
      variables: ['token'],
    }
  }
  if (type === 'basic') {
    return {
      auth: { mode: 'basic', username: '{{username}}', password: '{{password}}' },
      variables: ['username', 'password'],
    }
  }
  if (type === 'oauth2' || type === 'openidconnect') {
    return {
      auth: { mode: 'bearer', token: '{{accessToken}}' },
      variables: ['accessToken'],
    }
  }
  return null
}

function authFromSecurity(
  root: Dict,
  operation: Dict,
  deref: (value: unknown, depth?: number) => unknown,
): SecurityResult {
  const securitySource =
    operation.security !== undefined ? operation.security : root.security
  const requirements = asArray(securitySource)
  if (requirements.length === 0) {
    return { auth: { mode: 'none' }, variables: [] }
  }

  const isV3 = typeof root.openapi === 'string'
  const components = isObject(root.components) ? root.components : {}
  const schemes = isV3
    ? isObject(components.securitySchemes)
      ? components.securitySchemes
      : {}
    : isObject(root.securityDefinitions)
      ? root.securityDefinitions
      : {}

  for (const requirement of requirements) {
    if (!isObject(requirement)) continue
    for (const name of Object.keys(requirement)) {
      const scheme = deref(schemes[name])
      if (!isObject(scheme)) continue
      const mapped = securitySchemeToAuth(scheme)
      if (mapped !== null) return mapped
    }
  }
  return { auth: { mode: 'none' }, variables: [] }
}


function serverUrl(server: unknown): string {
  if (!isObject(server)) return ''
  let url = asString(server.url)
  if (url === '') return ''
  const variables = isObject(server.variables) ? server.variables : {}
  url = url.replace(/\{([^}]+)\}/g, (_match, name: string) => {
    const variable = variables[name]
    if (isObject(variable) && variable.default !== undefined) {
      return scalarString(variable.default)
    }
    return `{{${name}}}`
  })
  return url.replace(/\/+$/, '')
}

function baseUrlFromDocument(root: Dict): string {
  if (typeof root.openapi === 'string') {
    const servers = asArray(root.servers)
    const server = servers.length > 0 ? serverUrl(servers[0]) : ''
    if (server !== '') {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(server)) return server
      if (server.startsWith('/')) return `http://localhost${server}`
      return `https://${server}`
    }
    // OpenAPI 3 default is the host serving the document; be pragmatic.
    return 'http://localhost'
  }

  const schemes = asArray(root.schemes).map(asString).filter(Boolean)
  const scheme = schemes[0] || 'https'
  const host = asString(root.host)
  const basePath = asString(root.basePath).replace(/\/+$/, '')
  if (host === '') {
    return basePath === '' ? 'http://localhost' : `http://localhost${basePath}`
  }
  return `${scheme}://${host}${basePath}`
}

function requestName(operation: Dict, method: string, path: string): string {
  const summary = asString(operation.summary).trim()
  if (summary !== '') return summary
  const operationId = asString(operation.operationId).trim()
  if (operationId !== '') return operationId
  return `${method.toUpperCase()} ${path}`
}

function bodyForOperation(
  operation: Dict,
  parameters: Dict[],
  consumes: string[],
  deref: (value: unknown, depth?: number) => unknown,
): HttpBody {
  const requestBody = deref(operation.requestBody)
  if (isObject(requestBody)) {
    const content = isObject(requestBody.content) ? requestBody.content : {}
    const mediaType = pickMediaType(content)
    if (mediaType !== null) {
      return bodyFromMedia(mediaType, content[mediaType], deref)
    }
  }

  const formParameters = parameters.filter(
    (parameter) => asString(parameter.in) === 'formData',
  )
  if (formParameters.length > 0) {
    const items = formParameters.map((parameter) =>
      makeKeyValue(
        asString(parameter.name),
        parameterValue(parameter, deref),
      ),
    )
    const multipart = consumes.some((type) => /multipart/i.test(type))
    return multipart ? { mode: 'formdata', items } : { mode: 'urlencoded', items }
  }

  const bodyParameter = parameters.find(
    (parameter) => asString(parameter.in) === 'body',
  )
  if (bodyParameter !== undefined) {
    const mediaType = consumes.find((type) => /json/i.test(type)) ?? 'application/json'
    return bodyFromMedia(
      mediaType,
      { schema: bodyParameter.schema, example: bodyParameter.example },
      deref,
    )
  }

  return { mode: 'none' }
}

/**
 * Convert an OpenAPI/Swagger document into a Postman collection.
 *
 * Throws only when `document` is not an object; malformed individual
 * operations are skipped so one bad path does not abort the whole import.
 */
export function parseOpenApiDocument(
  document: unknown,
  options: { name?: string } = {},
): PostmanCollection {
  if (!isObject(document)) {
    throw new Error('OpenAPI document must be a JSON or YAML object')
  }
  const root = document
  const { deref } = createRefResolver(root)
  const info = isObject(root.info) ? root.info : {}

  const variables = new Map<string, HttpKeyValue>()
  variables.set('baseUrl', makeKeyValue('baseUrl', baseUrlFromDocument(root)))

  const tagDescriptions = new Map<string, string>()
  for (const tag of asArray(root.tags)) {
    if (isObject(tag)) {
      const name = asString(tag.name)
      if (name !== '') tagDescriptions.set(name, asString(tag.description))
    }
  }

  const folders = new Map<string, CollectionNode[]>()
  const walk = (path: string, pathItem: Dict) => {
    for (const method of OPERATION_METHODS) {
      const operation = pathItem[method]
      if (!isObject(operation)) continue

      const parameters = collectParameters(pathItem, operation, deref)

      const queryParams: HttpKeyValue[] = []
      const headers: HttpKeyValue[] = []
      const pathValues = new Map<string, string>()
      for (const parameter of parameters) {
        const name = asString(parameter.name)
        const location = asString(parameter.in)
        const description = parameterDescription(parameter, deref)
        const value = parameterValue(parameter, deref)
        if (location === 'path') {
          pathValues.set(name, value)
        } else if (location === 'query') {
          queryParams.push(makeKeyValue(name, value, true, description))
        } else if (location === 'header') {
          if (name.toLowerCase() === 'content-type') continue
          headers.push(makeKeyValue(name, value, true, description))
        }
      }

      const pathVariables: string[] = []
      const url = '{{baseUrl}}' + path.replace(/\{([^}]+)\}/g, (_match, name: string) => {
        const value = pathValues.get(name)
        if (value !== undefined && value !== '') return value
        pathVariables.push(name)
        return `{{${name}}}`
      })

      const consumes = asArray(operation.consumes ?? root.consumes)
        .map(asString)
        .filter(Boolean)
      const body = bodyForOperation(operation, parameters, consumes, deref)

      const security = authFromSecurity(root, operation, deref)
      for (const name of security.variables) {
        if (!variables.has(name)) variables.set(name, makeKeyValue(name, ''))
      }
      for (const name of pathVariables) {
        if (!variables.has(name)) variables.set(name, makeKeyValue(name, ''))
      }

      const request: HttpRequestDef = {
        method: method.toUpperCase(),
        url: url === '{{baseUrl}}' ? '{{baseUrl}}/' : url,
        params: queryParams,
        headers,
        body,
        auth: security.auth,
        settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
        inheritSettings: true,
      }

      const tags = asArray(operation.tags).map(asString).filter(Boolean)
      const tag = tags.length > 0 ? tags[0] : 'default'
      const bucket = folders.get(tag) ?? []
      bucket.push(makeRequestItem(requestName(operation, method, path), request))
      folders.set(tag, bucket)
    }
  }

  const paths = isObject(root.paths) ? root.paths : {}
  for (const [path, pathValue] of Object.entries(paths)) {
    if (!path.startsWith('/')) continue
    const pathItem = deref(pathValue)
    if (!isObject(pathItem)) continue
    walk(path, pathItem)
  }

  const items: CollectionNode[] = []
  for (const [tag, nodes] of folders) {
    const folder = makeFolder(tag, nodes)
    folder.description = tagDescriptions.get(tag) ?? ''
    items.push(folder)
  }

  const now = Date.now()
  return {
    id: newPostmanId('col'),
    name: options.name?.trim() || asString(info.title).trim() || 'Imported OpenAPI',
    description: asString(info.description),
    variables: [...variables.values()],
    auth: { mode: 'none' },
    settings: { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS },
    items,
    createdAt: now,
    updatedAt: now,
  }
}
