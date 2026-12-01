/**
 * Standalone functional check for produceKafkaBatch (Batch send).
 * Runs without a real Kafka broker by injecting a fake client cache.
 */
import avro from 'avsc'
import protobuf from 'protobufjs'
import { produceKafkaBatch } from '../src/main/kafka'

type OutMessage = {
  key?: string
  value: string | Buffer
  headers?: Record<string, string>
}
type OutRecord = { topic: string; messages: OutMessage[] }

type Handler = (record: OutRecord, index: number) => void

function makeCache(handler?: Handler): { cache: any; sent: OutRecord[] } {
  const sent: OutRecord[] = []
  const cache = {
    get: () => ({
      send: async (record: OutRecord) => {
        sent.push(record)
        if (handler) handler(record, sent.length - 1)
      },
    }),
  }
  return { cache, sent }
}

const config: any = { id: 'test-conn' }

let passed = 0
let failed = 0
function check(name: string, cond: boolean, detail?: unknown): void {
  if (cond) {
    passed++
    console.log(`PASS  ${name}`)
  } else {
    failed++
    console.log(`FAIL  ${name}${detail !== undefined ? ` :: ${JSON.stringify(detail)}` : ''}`)
  }
}

function allMessages(sent: OutRecord[]): OutMessage[] {
  return sent.flatMap((r) => r.messages)
}

async function main(): Promise<void> {
  // ---- 1. raw format with variables ----
  {
    const { cache, sent } = makeCache()
    const res = await produceKafkaBatch(cache, config, {
      topic: 't1',
      key: 'k-${i}',
      value: 'v-${i}',
      format: 'raw',
      count: 10,
      threads: 4,
      batchSize: 3,
      headers: { 'h-${i}': 'val-${i}' },
    })
    const messages = allMessages(sent)
    check('raw: sent count == 10', res.sent === 10 && res.failed === 0, res)
    check('raw: total messages == 10', messages.length === 10, messages.length)
    check('raw: batch count == ceil(10/3) == 4', sent.length === 4, sent.length)
    check('raw: no batch exceeds batchSize', sent.every((r) => r.messages.length <= 3))
    const values = new Set(messages.map((m) => m.value))
    const expected = new Set(Array.from({ length: 10 }, (_, i) => `v-${i + 1}`))
    check(
      'raw: each index 1..10 appears once',
      values.size === expected.size && [...expected].every((v) => values.has(v)),
      [...values],
    )
    check(
      'raw: key templated per message',
      messages.every((m) => typeof m.key === 'string' && /^k-\d+$/.test(m.key)),
    )
    check(
      'raw: headers templated per message',
      messages.every((m) => {
        const entries = Object.entries(m.headers ?? {})
        return entries.length === 1 && /^h-\d+$/.test(entries[0][0]) && entries[0][1] === entries[0][0].replace(/^h-/, 'val-')
      }),
      messages[0]?.headers,
    )
  }

  // ---- 2. json format with type control ----
  {
    const { cache, sent } = makeCache()
    const res = await produceKafkaBatch(cache, config, {
      topic: 't2',
      key: null,
      value: '{"id":"${i}","name":"User ${i}","active":"${randBool}"}',
      format: 'json',
      count: 5,
      threads: 2,
      batchSize: 2,
    })
    const parsed = allMessages(sent).map((m) => JSON.parse(String(m.value)))
    check('json: sent count == 5', res.sent === 5, res)
    check(
      'json: id is a number 1..5',
      parsed.every((p) => typeof p.id === 'number') &&
        new Set(parsed.map((p) => p.id)).size === 5,
      parsed.map((p) => p.id),
    )
    check(
      'json: partial string stays string',
      parsed.every((p) => typeof p.name === 'string' && /^User \d+$/.test(p.name)),
    )
    check(
      'json: boolean type preserved',
      parsed.every((p) => typeof p.active === 'boolean'),
      parsed.map((p) => typeof p.active),
    )
  }

  // ---- 3. avro format with variables ----
  {
    const schema = JSON.stringify({
      type: 'record',
      name: 'T',
      fields: [
        { name: 'id', type: 'int' },
        { name: 'name', type: 'string' },
      ],
    })
    const { cache, sent } = makeCache()
    const res = await produceKafkaBatch(cache, config, {
      topic: 't3',
      key: null,
      value: '{"id":"${i}","name":"n-${i}"}',
      format: 'avro',
      avro: { schema },
      count: 3,
      threads: 1,
      batchSize: 3,
    })
    const type = avro.Type.forSchema(JSON.parse(schema))
    const decoded = allMessages(sent).map((m) => type.fromBuffer(m.value as Buffer))
    check('avro: sent count == 3', res.sent === 3, res)
    check(
      'avro: payload decodes with templated values',
      decoded.map((d: any) => d.id).join(',') === '1,2,3' &&
        decoded.map((d: any) => d.name).join(',') === 'n-1,n-2,n-3',
      decoded,
    )
  }

  // ---- 4. protobuf format with variables ----
  {
    const proto = 'syntax="proto3"; message T { int32 id = 1; string name = 2; }'
    const { cache, sent } = makeCache()
    const res = await produceKafkaBatch(cache, config, {
      topic: 't4',
      key: null,
      value: '{"id":"${i}","name":"n-${i}"}',
      format: 'protobuf',
      protobuf: { proto, messageName: 'T' },
      count: 3,
      threads: 1,
      batchSize: 3,
    })
    const root = protobuf.parse(proto).root
    const T = root.lookupType('T')
    const decoded = allMessages(sent).map((m) => T.decode(m.value as Buffer))
    check('protobuf: sent count == 3', res.sent === 3, res)
    check(
      'protobuf: payload decodes with templated values',
      decoded.map((d: any) => d.id).join(',') === '1,2,3',
      decoded.map((d: any) => d.id),
    )
  }

  // ---- 5. per-batch failure accounting ----
  {
    const { cache } = makeCache((_r, index) => {
      if (index === 1) throw new Error('boom')
    })
    const res = await produceKafkaBatch(cache, config, {
      topic: 't5',
      key: null,
      value: 'v-${i}',
      format: 'raw',
      count: 10,
      threads: 1,
      batchSize: 3,
    })
    check('failure: sent == 7', res.sent === 7, res)
    check('failure: failed == 3', res.failed === 3, res)
    check('failure: one error captured', res.errors.length === 1 && /boom/.test(res.errors[0]), res.errors)
  }

  // ---- 6. base64 / hex without variables ----
  {
    const { cache, sent } = makeCache()
    const res = await produceKafkaBatch(cache, config, {
      topic: 't6',
      key: null,
      value: Buffer.from('hello').toString('base64'),
      format: 'base64',
      count: 2,
      threads: 1,
      batchSize: 2,
    })
    const messages = allMessages(sent)
    check('base64: sent count == 2', res.sent === 2, res)
    check(
      'base64: value is decoded Buffer',
      messages.every((m) => Buffer.isBuffer(m.value) && (m.value as Buffer).toString() === 'hello'),
    )
  }
  {
    const { cache, sent } = makeCache()
    const res = await produceKafkaBatch(cache, config, {
      topic: 't6h',
      key: null,
      value: '68656c6c6f',
      format: 'hex',
      count: 2,
      threads: 1,
      batchSize: 2,
    })
    const messages = allMessages(sent)
    check('hex: sent count == 2', res.sent === 2, res)
    check(
      'hex: value is decoded Buffer',
      messages.every((m) => Buffer.isBuffer(m.value) && (m.value as Buffer).toString() === 'hello'),
    )
  }

  // ---- 7. base64 with variables (documented "templated before encoding") ----
  {
    const { cache, sent } = makeCache()
    const res = await produceKafkaBatch(cache, config, {
      topic: 't7',
      key: null,
      value: '${i}',
      format: 'base64',
      count: 2,
      threads: 1,
      batchSize: 2,
    })
    const messages = allMessages(sent)
    check(
      'base64+vars: value stays Buffer (template applied before encoding)',
      messages.every((m) => Buffer.isBuffer(m.value)),
      { sent: res.sent, types: messages.map((m) => typeof m.value) },
    )
  }

  // ---- 7b. base64/hex value without vars but key/header has vars (reachable from UI) ----
  {
    const { cache, sent } = makeCache()
    await produceKafkaBatch(cache, config, {
      topic: 't7b',
      key: 'k-${i}',
      value: Buffer.from('hello').toString('base64'),
      format: 'base64',
      count: 2,
      threads: 1,
      batchSize: 2,
    })
    const messages = allMessages(sent)
    check(
      'base64+keyvar: value still decoded Buffer',
      messages.every((m) => Buffer.isBuffer(m.value)),
      { types: messages.map((m) => typeof m.value) },
    )
  }
  {
    const { cache, sent } = makeCache()
    await produceKafkaBatch(cache, config, {
      topic: 't7c',
      key: null,
      value: '68656c6c6f',
      format: 'hex',
      count: 2,
      threads: 1,
      batchSize: 2,
      headers: { 'X-N': '${i}' },
    })
    const messages = allMessages(sent)
    check(
      'hex+headervar: value still decoded Buffer',
      messages.every((m) => Buffer.isBuffer(m.value)),
      { types: messages.map((m) => typeof m.value) },
    )
  }

  // ---- 8. input validation ----
  {
    const { cache } = makeCache()
    const expectThrow = async (name: string, input: any, re: RegExp) => {
      try {
        await produceKafkaBatch(cache, config, input)
        check(name, false, 'did not throw')
      } catch (e) {
        check(name, re.test(String((e as Error).message)), String((e as Error).message))
      }
    }
    const base = { topic: 't', key: null, value: 'v', format: 'raw', count: 1, threads: 1, batchSize: 1 }
    await expectThrow('validation: empty topic', { ...base, topic: '  ' }, /topic is required/)
    await expectThrow('validation: empty value', { ...base, value: '' }, /value is required/)
    await expectThrow('validation: count 0', { ...base, count: 0 }, /count must be greater than 0/)
    await expectThrow('validation: threads 0', { ...base, threads: 0 }, /Threads must be greater than 0/)
    await expectThrow('validation: batchSize 0', { ...base, batchSize: 0 }, /Batch size must be greater than 0/)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) process.exitCode = 1
}

main().catch((e) => {
  console.error('HARNESS ERROR', e)
  process.exitCode = 2
})
