import http from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createPostmanCollection,
  emptyHttpRequest,
  makeKeyValue,
  makeMockExample,
  makeRequestItem,
  type HttpKeyValue,
  type MockResponseExample,
  type PostmanCollection,
} from '../shared/postman'
import { MockServerManager } from './mockServer'

interface TestResponse {
  status: number
  headers: http.IncomingHttpHeaders
  body: string
  buffer: Buffer
}

function request(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        })
        res.on('end', () => {
          const buffer = Buffer.concat(chunks)
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: buffer.toString('utf8'),
            buffer,
          })
        })
      },
    )
    req.on('error', reject)
    if (body === undefined) req.end()
    else req.end(body)
  })
}

function collectionWith(
  method: string,
  url: string,
  examples: MockResponseExample[],
  variables: HttpKeyValue[] = [
    makeKeyValue('baseUrl', 'http://api.example.test'),
  ],
  requestName = 'Get user',
): PostmanCollection {
  const collection = createPostmanCollection('Mock API')
  collection.variables = variables
  collection.items = [
    {
      ...makeRequestItem(requestName, { ...emptyHttpRequest(), method, url }),
      examples,
    },
  ]
  return collection
}

function managerFor(collection: PostmanCollection): MockServerManager {
  return new MockServerManager({
    getCollection: (id) => (id === collection.id ? collection : undefined),
    getGlobals: () => [],
    getEnvironmentVariables: () => [],
  })
}

const managers: MockServerManager[] = []

async function startServer(
  collection: PostmanCollection,
): Promise<{ manager: MockServerManager; port: number }> {
  const manager = managerFor(collection)
  managers.push(manager)
  const status = await manager.start({
    collectionId: collection.id,
    host: '127.0.0.1',
    port: 0,
  })
  if (status.port === null) throw new Error('Server did not report a port')
  return { manager, port: status.port }
}

afterEach(async () => {
  for (const manager of managers.splice(0)) {
    await manager.stop()
  }
})

describe('MockServerManager', () => {
  it('serves a matching example with inferred content type and logs the request', async () => {
    const collection = collectionWith('GET', '{{baseUrl}}/users/:id', [
      makeMockExample('Success', {
        status: 200,
        statusText: 'OK',
        headers: [],
        body: '{"id":42}',
      }),
    ])
    const manager = managerFor(collection)
    managers.push(manager)
    const status = await manager.start({
      collectionId: collection.id,
      host: '127.0.0.1',
      port: 0,
    })

    expect(status).toMatchObject({
      running: true,
      collectionId: collection.id,
      collectionName: 'Mock API',
      host: '127.0.0.1',
      routeCount: 1,
      exampleCount: 1,
    })
    expect(status.port).toBeGreaterThan(0)
    expect(status.baseUrl).toBe(`http://127.0.0.1:${status.port}`)

    const response = await request(
      status.port as number,
      'GET',
      '/users/42?verbose=true',
    )
    expect(response.status).toBe(200)
    expect(response.body).toBe('{"id":42}')
    expect(response.headers['content-type']).toBe('application/json')
    expect(response.headers['access-control-allow-origin']).toBe('*')
    expect(response.headers['content-length']).toBe(
      String(Buffer.byteLength('{"id":42}')),
    )

    const logs = manager.getLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      method: 'GET',
      path: '/users/42',
      url: '/users/42?verbose=true',
      status: 200,
      routeName: 'Get user',
      exampleName: 'Success',
      matched: true,
      error: null,
    })

    // HEAD falls back to GET and omits the body but keeps Content-Length.
    const head = await request(status.port as number, 'HEAD', '/users/42')
    expect(head.status).toBe(200)
    expect(head.body).toBe('')
    expect(head.headers['content-length']).toBe('9')
    expect(manager.getLogs()[0].matched).toBe(true)
  })

  it('selects examples by x-mock-response-name, -code and -id headers', async () => {
    const success = makeMockExample('Success', { status: 200, body: 'ok' })
    const notFound = makeMockExample('Not Found', {
      status: 404,
      statusText: 'Not Found',
      body: '{"error":"missing"}',
    })
    const created = makeMockExample('Created', { status: 201, body: 'made' })
    const collection = collectionWith('GET', '{{baseUrl}}/items', [
      success,
      notFound,
      created,
    ])
    const { port } = await startServer(collection)

    const fallback = await request(port, 'GET', '/items')
    expect(fallback.status).toBe(200)
    expect(fallback.body).toBe('ok')

    const byName = await request(port, 'GET', '/items', {
      'x-mock-response-name': 'not found',
    })
    expect(byName.status).toBe(404)
    expect(byName.body).toBe('{"error":"missing"}')

    const byCode = await request(port, 'GET', '/items', {
      'x-mock-response-code': '201',
    })
    expect(byCode.status).toBe(201)
    expect(byCode.body).toBe('made')

    const byId = await request(port, 'GET', '/items', {
      'x-mock-response-id': created.id,
    })
    expect(byId.status).toBe(201)
    expect(byId.body).toBe('made')
  })

  it('serves binary bodies and strips headers the server must control', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff])
    const example = makeMockExample('PNG', {
      status: 200,
      headers: [
        { key: 'Content-Type', value: 'image/png' },
        { key: 'Content-Length', value: '999' },
        { key: 'Connection', value: 'close' },
        { key: 'Content-Encoding', value: 'gzip' },
        { key: 'X-Custom', value: 'yes' },
      ],
      body: bytes.toString('base64'),
      binary: true,
    })
    const collection = collectionWith('GET', '{{baseUrl}}/image', [example])
    const { port } = await startServer(collection)

    const response = await request(port, 'GET', '/image')
    expect(response.status).toBe(200)
    expect(response.buffer.equals(bytes)).toBe(true)
    expect(response.headers['content-type']).toBe('image/png')
    expect(response.headers['content-length']).toBe(String(bytes.length))
    expect(response.headers['content-encoding']).toBeUndefined()
    expect(response.headers['x-custom']).toBe('yes')
  })

  it('answers 404 for unknown routes and 405 for a wrong method', async () => {
    const collection = createPostmanCollection('Routes')
    collection.variables = [makeKeyValue('baseUrl', 'http://api.example.test')]
    collection.items = [
      {
        ...makeRequestItem('Get user', {
          ...emptyHttpRequest(),
          method: 'GET',
          url: '{{baseUrl}}/users/:id',
        }),
        examples: [makeMockExample('OK', { body: '{}' })],
      },
      {
        ...makeRequestItem('Create user', {
          ...emptyHttpRequest(),
          method: 'POST',
          url: '{{baseUrl}}/users',
        }),
        examples: [makeMockExample('Created', { status: 201, body: '{}' })],
      },
    ]
    const { manager, port } = await startServer(collection)

    const wrongMethod = await request(port, 'DELETE', '/users/5')
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers['allow']).toBe('GET, HEAD')
    const methodPayload = JSON.parse(wrongMethod.body) as {
      allowedMethods: string[]
    }
    expect(methodPayload.allowedMethods).toEqual(['GET', 'HEAD'])

    const missing = await request(port, 'GET', '/unknown')
    expect(missing.status).toBe(404)
    const missingPayload = JSON.parse(missing.body) as {
      error: string
      availableRoutes: Array<{ method: string; path: string; examples: number }>
    }
    expect(missingPayload.error).toMatch(/No mock route/i)
    expect(missingPayload.availableRoutes).toEqual([
      { method: 'GET', path: '/users/:id', examples: 1 },
      { method: 'POST', path: '/users', examples: 1 },
    ])

    const logs = manager.getLogs()
    expect(logs).toHaveLength(2)
    expect(logs[0]).toMatchObject({
      method: 'GET',
      path: '/unknown',
      status: 404,
      matched: false,
    })
    expect(logs[1]).toMatchObject({
      method: 'DELETE',
      path: '/users/5',
      status: 405,
      matched: false,
    })
  })

  it('returns 404 for a route without examples and handles OPTIONS preflight', async () => {
    const collection = collectionWith('GET', '{{baseUrl}}/empty', [])
    const { manager, port } = await startServer(collection)

    const noExample = await request(port, 'GET', '/empty')
    expect(noExample.status).toBe(404)
    const payload = JSON.parse(noExample.body) as { error: string }
    expect(payload.error).toMatch(/No response example/i)
    expect(manager.getLogs()[0]).toMatchObject({
      status: 404,
      routeName: 'Get user',
      matched: false,
    })

    const preflight = await request(port, 'OPTIONS', '/empty', {
      'access-control-request-headers': 'x-mock-response-name',
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers['access-control-allow-origin']).toBe('*')
    expect(preflight.headers['access-control-allow-methods']).toContain('GET')
    expect(preflight.headers['access-control-allow-headers']).toBe(
      'x-mock-response-name',
    )
    expect(manager.getLogs()[0]).toMatchObject({ status: 204, matched: false })
  })

  it('reflects example edits live, keeps logs after stop and clears them on demand', async () => {
    const example = makeMockExample('Live', { body: 'one' })
    const collection = collectionWith('GET', '{{baseUrl}}/live', [example])
    const { manager, port } = await startServer(collection)

    const first = await request(port, 'GET', '/live')
    expect(first.body).toBe('one')

    example.body = 'two'
    const second = await request(port, 'GET', '/live')
    expect(second.body).toBe('two')

    const stopped = await manager.stop()
    expect(stopped).toMatchObject({
      running: false,
      collectionId: null,
      port: null,
      baseUrl: null,
      routeCount: 0,
      exampleCount: 0,
    })
    expect(manager.getLogs()).toHaveLength(2)

    manager.clearLogs()
    expect(manager.getLogs()).toEqual([])
  })

  it('validates start input', async () => {
    const collection = collectionWith('GET', '{{baseUrl}}/x', [])
    const manager = managerFor(collection)
    managers.push(manager)

    await expect(manager.start({ collectionId: 'missing' })).rejects.toThrow(
      /no longer exists/i,
    )
    await expect(
      manager.start({ collectionId: collection.id, port: 70000 }),
    ).rejects.toThrow(/Port must be an integer/i)
    await expect(
      manager.start({ collectionId: collection.id, port: -1 }),
    ).rejects.toThrow(/Port must be an integer/i)
    await expect(
      manager.start({ collectionId: collection.id, host: 'bad host' }),
    ).rejects.toThrow(/whitespace/i)
    expect(manager.getStatus().running).toBe(false)
  })

  it('matches GraphQL operations sharing one endpoint by operation name or query', async () => {
    const getUserQuery =
      'query GetUser($id: ID!) { user(id: $id) { id name } }'
    const listProductsQuery = 'query ListProducts { products { id } }'
    const graphqlItem = (
      name: string,
      query: string,
      body: string,
      method = 'POST',
    ) => ({
      ...makeRequestItem(name, {
        ...emptyHttpRequest(),
        method,
        url: '{{baseUrl}}/graphql',
        body: { mode: 'graphql' as const, query, variables: '' },
      }),
      examples: [
        makeMockExample(name, {
          status: 200,
          statusText: 'OK',
          headers: [],
          body,
        }),
      ],
    })

    const collection = createPostmanCollection('GraphQL API')
    collection.variables = [makeKeyValue('baseUrl', 'http://api.example.test')]
    collection.items = [
      graphqlItem(
        'Get user',
        getUserQuery,
        '{"data":{"user":{"id":1,"name":"Ada"}}}',
      ),
      graphqlItem('List products', listProductsQuery, '{"data":{"products":[]}}'),
    ]
    const { manager, port } = await startServer(collection)

    const products = await request(
      port,
      'POST',
      '/graphql',
      { 'content-type': 'application/json' },
      JSON.stringify({ query: listProductsQuery }),
    )
    expect(products.status).toBe(200)
    expect(JSON.parse(products.body)).toEqual({ data: { products: [] } })

    // A reformatted query with variables still matches the same operation.
    const user = await request(
      port,
      'POST',
      '/graphql',
      { 'content-type': 'application/json' },
      JSON.stringify({
        query:
          'query GetUser($id: ID!) {\n  user(id: $id) {\n    id\n    name\n  }\n}',
        variables: { id: 1 },
      }),
    )
    expect(user.status).toBe(200)
    expect(JSON.parse(user.body)).toEqual({
      data: { user: { id: 1, name: 'Ada' } },
    })

    // An operation that matches no saved route falls back to the first one.
    const unknown = await request(
      port,
      'POST',
      '/graphql',
      { 'content-type': 'application/json' },
      JSON.stringify({ query: 'query Unknown { x }' }),
    )
    expect(unknown.status).toBe(200)
    expect(JSON.parse(unknown.body)).toEqual({
      data: { user: { id: 1, name: 'Ada' } },
    })

    const logs = manager.getLogs()
    expect(logs).toHaveLength(3)
    expect(logs[0]).toMatchObject({ matched: true, routeName: 'Get user' })
    expect(logs[1]).toMatchObject({ matched: true, routeName: 'Get user' })
    expect(logs[2]).toMatchObject({ matched: true, routeName: 'List products' })
  })

  it('matches GraphQL GET requests whose query is in the URL', async () => {
    const collection = createPostmanCollection('GraphQL GET API')
    collection.variables = [makeKeyValue('baseUrl', 'http://api.example.test')]
    collection.items = [
      {
        ...makeRequestItem('Search', {
          ...emptyHttpRequest(),
          method: 'GET',
          url: '{{baseUrl}}/graphql',
          body: {
            mode: 'graphql',
            query: 'query Search { search { id } }',
            variables: '',
          },
        }),
        examples: [
          makeMockExample('Search ok', {
            status: 200,
            statusText: 'OK',
            headers: [],
            body: '{"data":{"search":[1]}}',
          }),
        ],
      },
    ]
    const { port } = await startServer(collection)

    const response = await request(
      port,
      'GET',
      `/graphql?query=${encodeURIComponent('query Search { search { id } }')}`,
    )
    expect(response.status).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ data: { search: [1] } })
  })
})
