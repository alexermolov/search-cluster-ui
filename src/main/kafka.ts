import { createHash, randomUUID } from 'node:crypto'
import {
  Kafka,
  logLevel,
  type Admin,
  type Consumer,
  type EachMessagePayload,
  type Producer,
  CompressionCodecs,
  CompressionTypes,
} from 'kafkajs'
import { compressSnappy, decompressSnappy } from './snappy'

;(CompressionCodecs as any)[CompressionTypes.Snappy] = () => ({
  compress: async (encoder: any) => compressSnappy(encoder.buffer),
  decompress: async (buffer: Buffer) => decompressSnappy(buffer),
})

// kafkajs ships no LZ4/ZSTD codecs; fail loudly instead of throwing the
// generic KafkaJSNotImplemented error so the UI can explain the limitation.
const unsupportedCompressionCodec = (name: string) => () => {
  throw new Error(
    `${name} compressed messages are not supported. Use gzip or snappy instead.`,
  )
}
;(CompressionCodecs as any)[CompressionTypes.LZ4] = unsupportedCompressionCodec('LZ4')
;(CompressionCodecs as any)[CompressionTypes.ZSTD] = unsupportedCompressionCodec('ZSTD')
import type {
  KafkaBatchProduceInput,
  KafkaMessageProduceInput,
  KafkaMessagesInput,
  KafkaSearchInput,
  KafkaTopicCreateInput,
} from '../shared/ipc'
import { applyTemplate, applyTemplateToValue } from './batchTemplate'
import { compileCel, kafkaMessageCelContext, KAFKA_CEL_FIELDS } from '../shared/cel'
import type { CelPredicate } from '../shared/cel'
import { serializeAvro } from './avro'
import { serializeProtobuf } from './protobuf'
import type {
  KafkaAuthConfig,
  KafkaConnectionInput,
  KafkaConsumerGroupInfo,
  KafkaConsumerGroupMember,
  KafkaMessage,
  KafkaMessagesResult,
  KafkaSearchProgress,
  KafkaSearchResult,
  KafkaPartitionInfo,
  KafkaTopicInfo,
  StoredKafkaConnection,
} from '../shared/types'
import { parseThriftIDL, serializeThriftBinary, serializeThriftCompact } from './thrift'
import type { ThriftAST } from './thrift'

export type KafkaConnection = KafkaConnectionInput | StoredKafkaConnection
const KAFKA_OFFSET_CONCURRENCY = 8
// Kafka's default fetch.max.wait.ms is 5s. With it, an empty tail fetch sits on
// the broker for up to 5s, and `consumer.stop()` waits for that in-flight fetch
// even when we already collected enough messages. A short wait keeps tail reads
// responsive without changing what is fetched.
const KAFKA_FETCH_MAX_WAIT_MS = 100
const KAFKA_SEARCH_PROGRESS_INTERVAL_MS = 500
const KAFKA_SEARCH_IDLE_TIMEOUT_MS = 30_000
const KAFKA_SEARCH_BATCH_YIELD_SIZE = 1_000
// Read-only fetches use a per-request consumer group so two concurrent reads
// never rebalance against each other. The group is deleted after use and hidden
// from the consumer-group listing; the prefix identifies these internal groups.
const KAFKA_INTERNAL_GROUP_PREFIX = 'search-cluster-ui-'

// Builds the ephemeral consumer-group id used by a single read request. Every
// read gets a unique suffix so concurrent reads never rebalance against each
// other, and the group can be safely deleted afterwards. A connection may
// override the prefix because some clusters authorize consumers by group-name
// ACL (for example only groups matching `prefix*` are allowed to read).
function readConsumerGroupId(config: KafkaConnection, topic: string): string {
  const connectionId = 'id' in config && config.id ? config.id : 'draft'
  const custom = config.consumerGroupPrefix?.trim()
  const prefix = custom
    ? custom.endsWith('-')
      ? custom
      : `${custom}-`
    : KAFKA_INTERNAL_GROUP_PREFIX
  return `${prefix}${connectionId.slice(0, 8)}-${hashString(topic)}-${randomUUID()}`
}

function hashString(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 8)
}

function hashConfig(config: KafkaConnection): string {
  return JSON.stringify({
    brokers: config.brokers,
    auth: config.auth,
    tls: config.tls,
    timeoutMs: config.timeoutMs,
  })
}

function saslOptions(auth: KafkaAuthConfig) {
  const credentials = { username: auth.username, password: auth.password }
  switch (auth.mechanism) {
    case 'plain':
      return { mechanism: 'plain' as const, ...credentials }
    case 'scram-sha-256':
      return { mechanism: 'scram-sha-256' as const, ...credentials }
    case 'scram-sha-512':
      return { mechanism: 'scram-sha-512' as const, ...credentials }
  }
}

function buildKafka(config: KafkaConnection): Kafka {
  const brokers = config.brokers
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean)
  if (brokers.length === 0) throw new Error('At least one Kafka broker is required')
  if (config.auth && (!config.auth.username.trim() || !config.auth.password))
    throw new Error('SASL username and password are required')
  if (Boolean(config.tls.cert.trim()) !== Boolean(config.tls.key.trim()))
    throw new Error('Both client certificate and private key are required for mutual TLS')

  return new Kafka({
    clientId: 'search-cluster-ui',
    brokers,
    connectionTimeout: config.timeoutMs,
    requestTimeout: config.timeoutMs,
    logLevel: logLevel.ERROR,
    ...(config.tls.enabled
      ? {
          ssl: {
            rejectUnauthorized: config.tls.rejectUnauthorized,
            ...(config.tls.ca.trim() ? { ca: [config.tls.ca] } : {}),
            ...(config.tls.cert.trim() ? { cert: config.tls.cert } : {}),
            ...(config.tls.key.trim() ? { key: config.tls.key } : {}),
            ...(config.tls.passphrase ? { passphrase: config.tls.passphrase } : {}),
          },
        }
      : {}),
    ...(config.auth
      ? {
          sasl: saslOptions(config.auth),
        }
      : {}),
  })
}

class CachedClient {
  kafka: Kafka
  adminInstance: Admin | null = null
  producerInstance: Producer | null = null
  private adminConnecting: Promise<Admin> | null = null
  private producerConnecting: Promise<Producer> | null = null

  constructor(kafka: Kafka) {
    this.kafka = kafka
  }

  async admin() {
    if (this.adminInstance) return this.adminInstance
    // Share a single in-flight connect so concurrent callers never receive an
    // admin that has not finished connecting (kafkajs admin methods throw
    // "The admin is not connected" until connect() resolves).
    if (!this.adminConnecting) {
      this.adminConnecting = (async () => {
        const admin = this.kafka.admin()
        await admin.connect()
        return admin
      })()
    }
    try {
      const admin = await this.adminConnecting
      this.adminInstance = admin
      return admin
    } finally {
      this.adminConnecting = null
    }
  }

  async producer() {
    if (this.producerInstance) return this.producerInstance
    if (!this.producerConnecting) {
      this.producerConnecting = (async () => {
        const producer = this.kafka.producer()
        await producer.connect()
        return producer
      })()
    }
    try {
      const producer = await this.producerConnecting
      this.producerInstance = producer
      return producer
    } finally {
      // Clear the connect promise so a failed connect can be retried instead of
      // being cached as a permanently rejected promise.
      this.producerConnecting = null
    }
  }

  async send(record: { topic: string; messages: { key?: string; value: string | Buffer; headers?: Record<string, string> }[] }): Promise<void> {
    const attempt = async () => {
      const producer = await this.producer()
      await producer.send(record as any)
    }
    try {
      await attempt()
    } catch (err: any) {
      if (
        err.message?.includes('The producer is disconnected') ||
        err.message?.includes('disconnected')
      ) {
        this.producerInstance = null
        await attempt()
      } else {
        throw err
      }
    }
  }

  async disconnect() {
    if (this.adminInstance || this.adminConnecting) {
      try {
        const admin = this.adminInstance ?? (await this.adminConnecting!.catch(() => null))
        if (admin) await admin.disconnect()
      } catch {
        /* ignore */
      }
      this.adminInstance = null
      this.adminConnecting = null
    }
    if (this.producerInstance || this.producerConnecting) {
      try {
        const producer = this.producerInstance ?? (await this.producerConnecting!)
        await producer.disconnect()
      } catch {
        /* ignore */
      }
      this.producerInstance = null
      this.producerConnecting = null
    }
  }
}

export class KafkaClientCache {
  private entries = new Map<string, { client: CachedClient; hash: string }>()

  get(config: KafkaConnection): CachedClient {
    const id = ('id' in config && config.id) ? config.id : 'draft'
    const hash = hashConfig(config)
    const existing = this.entries.get(id)
    if (existing && existing.hash === hash) return existing.client

    existing?.client.disconnect().catch(() => undefined)
    const client = new CachedClient(buildKafka(config))
    this.entries.set(id, { client, hash })
    return client
  }

  drop(id: string): void {
    const existing = this.entries.get(id)
    if (existing) {
      existing.client.disconnect().catch(() => undefined)
      this.entries.delete(id)
    }
  }

  async disconnectAll(): Promise<void> {
    await Promise.all(
      Array.from(this.entries.values()).map((e) => e.client.disconnect().catch(() => undefined)),
    )
    this.entries.clear()
  }
}

export async function testKafkaConnection(
  config: KafkaConnection,
): Promise<{ brokers: number; clusterId: string }> {
  const admin = buildKafka(config).admin()
  try {
    await admin.connect()
    const cluster = await admin.describeCluster()
    return { brokers: cluster.brokers.length, clusterId: cluster.clusterId }
  } finally {
    try {
      await admin.disconnect()
    } catch {
      /* ignore */
    }
  }
}

export async function listKafkaTopics(
  cache: KafkaClientCache,
  config: KafkaConnection,
): Promise<KafkaTopicInfo[]> {
  const client = cache.get(config)
  const admin = await client.admin()
  const metadata = await admin.fetchTopicMetadata()
  return metadata.topics
    .map((topic) => ({ name: topic.name, partitions: topic.partitions.length }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function createKafkaTopic(
  cache: KafkaClientCache,
  config: KafkaConnection,
  { topic, numPartitions, replicationFactor }: KafkaTopicCreateInput,
): Promise<boolean> {
  if (!topic.trim()) throw new Error('A Kafka topic name is required')
  if (!Number.isInteger(numPartitions) || numPartitions < 1)
    throw new Error('Partition count must be a positive integer')
  if (!Number.isInteger(replicationFactor) || replicationFactor < 1)
    throw new Error('Replication factor must be a positive integer')

  const client = cache.get(config)
  const admin = await client.admin()
  return await admin.createTopics({
    topics: [{ topic: topic.trim(), numPartitions, replicationFactor }],
    waitForLeaders: true,
  })
}

export async function deleteKafkaTopic(
  cache: KafkaClientCache,
  config: KafkaConnection,
  topic: string,
): Promise<void> {
  if (!topic.trim()) throw new Error('A Kafka topic name is required')
  const client = cache.get(config)
  const admin = await client.admin()
  await admin.deleteTopics({ topics: [topic.trim()] })
}

export async function fetchKafkaTopicPartitions(
  _cache: KafkaClientCache,
  config: KafkaConnection,
  topic: string,
): Promise<KafkaPartitionInfo[]> {
  if (!topic.trim()) throw new Error('A Kafka topic name is required')
  const admin = buildKafka(config).admin()
  try {
    await admin.connect()
    const [metadata, offsets] = await Promise.all([
      admin.fetchTopicMetadata({ topics: [topic.trim()] }),
      admin.fetchTopicOffsets(topic.trim()),
    ])
    const topicMeta = metadata.topics.find((t) => t.name === topic.trim())
    if (!topicMeta) throw new Error(`Topic "${topic}" not found`)

    const offsetMap = new Map(offsets.map((o) => [o.partition, o]))
    return topicMeta.partitions
      .map((p): KafkaPartitionInfo => {
        const off = offsetMap.get(p.partitionId)
        return {
          partition: p.partitionId,
          leader: p.leader ?? null,
          replicas: p.replicas,
          isr: p.isr,
          lowOffset: off?.low ?? '0',
          highOffset: off?.high ?? '0',
        }
      })
      .sort((a, b) => a.partition - b.partition)
  } finally {
    try {
      await admin.disconnect()
    } catch {
      /* ignore */
    }
  }
}

function parseMemberAssignment(buffer: Buffer): Record<string, number[]> {
  try {
    let offset = 0
    const readInt16 = (): number => {
      if (offset + 2 > buffer.length) throw new Error('Invalid member assignment')
      const val = buffer.readInt16BE(offset)
      offset += 2
      return val
    }
    const readInt32 = (): number => {
      if (offset + 4 > buffer.length) throw new Error('Invalid member assignment')
      const val = buffer.readInt32BE(offset)
      offset += 4
      return val
    }
    const readString = (): string => {
      const len = readInt16()
      if (len < 0) return ''
      if (offset + len > buffer.length) throw new Error('Invalid member assignment')
      const str = buffer.toString('utf8', offset, offset + len)
      offset += len
      return str
    }
    // MemberAssignment v0: version, topic/partition arrays, then user data.
    readInt16()
    const assignmentCount = readInt32()
    if (assignmentCount < 0 || assignmentCount > buffer.length / 6) {
      throw new Error('Invalid member assignment')
    }
    const result: Record<string, number[]> = {}
    for (let i = 0; i < assignmentCount; i++) {
      const topic = readString()
      const partitionCount = readInt32()
      if (!topic || partitionCount < 0 || partitionCount > buffer.length / 4) {
        throw new Error('Invalid member assignment')
      }
      const partitions: number[] = []
      for (let j = 0; j < partitionCount; j++) {
        partitions.push(readInt32())
      }
      result[topic] = partitions
    }
    return result
  } catch {
    return {}
  }
}

export async function fetchKafkaConsumerGroups(
  _cache: KafkaClientCache,
  config: KafkaConnection,
  topic?: string,
  includeLag = true,
): Promise<KafkaConsumerGroupInfo[]> {
  const admin = buildKafka(config).admin()
  try {
    await admin.connect()
    const groupsResponse = await admin.listGroups()
  const groupIds = groupsResponse.groups
    .map((g) => g.groupId)
    .filter((groupId) => !groupId.startsWith(KAFKA_INTERNAL_GROUP_PREFIX))
  if (groupIds.length === 0) return []

  const { groups: allDescriptions } = await admin.describeGroups(groupIds)

  // Filter by topic in memory using the member assignments already returned by
  // describeGroups. Scanning every group's offsets on the broker to find stored
  // offsets for the topic stalls on clusters with many consumer groups.
  const descriptions = topic
    ? allDescriptions.filter((desc) =>
        desc.members.some((member) => topic in parseMemberAssignment(member.memberAssignment)),
      )
    : allDescriptions
  if (descriptions.length === 0) return []

  const relevantGroupIds = descriptions.map((desc) => desc.groupId)

  // Keep the number of concurrent broker requests bounded on large clusters.
  const offsetMap = new Map<string, Map<string, Map<number, string>>>()
  const offsetErrors = new Map<string, string>()
  if (includeLag) {
    const fetchGroupOffsets = async (groupId: string, topics?: string[]) => {
      try {
        // When filtering by topic, request only that topic and skip
        // `resolveOffsets`, which otherwise fetches metadata for every topic of
        // the group and writes resolved offsets back to the broker.
        const offsets = topics
          ? await admin.fetchOffsets({ groupId, topics })
          : await admin.fetchOffsets({ groupId, resolveOffsets: true })
        const topicMap = new Map<string, Map<number, string>>()
        for (const topicOffset of offsets) {
          const partitionMap = new Map<number, string>()
          for (const po of topicOffset.partitions) {
            // A negative offset means the group has no committed offset.
            if (topics && Number(po.offset) < 0) continue
            partitionMap.set(po.partition, po.offset)
          }
          topicMap.set(topicOffset.topic, partitionMap)
        }
        offsetMap.set(groupId, topicMap)
      } catch (reason) {
        offsetErrors.set(
          groupId,
          reason instanceof Error ? reason.message : String(reason),
        )
      }
    }
    const offsetTopics = topic ? [topic] : undefined
    for (let offset = 0; offset < relevantGroupIds.length; offset += KAFKA_OFFSET_CONCURRENCY) {
      await Promise.all(
        relevantGroupIds
          .slice(offset, offset + KAFKA_OFFSET_CONCURRENCY)
          .map((groupId) => fetchGroupOffsets(groupId, offsetTopics)),
      )
    }
  }

  // Fetch high watermarks for relevant topics in parallel
  const allTopics = new Set<string>()
  if (includeLag) {
    for (const desc of descriptions) {
      for (const member of desc.members) {
        const assignments = parseMemberAssignment(member.memberAssignment)
        for (const assignedTopic of Object.keys(assignments)) {
          allTopics.add(assignedTopic)
        }
      }
    }
    for (const topicMap of offsetMap.values()) {
      for (const offsetTopic of topicMap.keys()) {
        allTopics.add(offsetTopic)
      }
    }
  }

  const topicsToFetch = includeLag ? (topic ? [topic] : Array.from(allTopics)) : []
  const topicHighOffsets = new Map<string, Map<number, string>>()
  const highOffsetErrors = new Map<string, string>()
  for (let offset = 0; offset < topicsToFetch.length; offset += KAFKA_OFFSET_CONCURRENCY) {
    await Promise.all(
      topicsToFetch.slice(offset, offset + KAFKA_OFFSET_CONCURRENCY).map(async (topicToFetch) => {
        try {
          const topicOffsets = await admin.fetchTopicOffsets(topicToFetch)
          const map = new Map<number, string>()
          for (const o of topicOffsets) {
            map.set(o.partition, o.high)
          }
          topicHighOffsets.set(topicToFetch, map)
        } catch (reason) {
          highOffsetErrors.set(
            topicToFetch,
            reason instanceof Error ? reason.message : String(reason),
          )
        }
      }),
    )
  }

  return descriptions.map((desc): KafkaConsumerGroupInfo => {
      const lag: Record<string, Record<string, number>> = {}
      const lagErrors: Record<string, string> = {}
      const offsets: Record<string, Record<string, string>> = {}
      const groupOffsets = offsetMap.get(desc.groupId)

      if (groupOffsets) {
        for (const [offsetTopic, partitionMap] of groupOffsets) {
          if (topic && offsetTopic !== topic) continue
          const highMap = topicHighOffsets.get(offsetTopic)
          const topicOffset: Record<string, string> = {}
          const topicLag: Record<string, number> = {}
          for (const [partition, currentOffset] of partitionMap) {
            topicOffset[String(partition)] = currentOffset
            const high = highMap?.get(partition)
            if (high !== undefined) {
              const lagValue = Number(high) - Number(currentOffset)
              topicLag[String(partition)] = lagValue >= 0 ? lagValue : 0
            }
          }
          if (Object.keys(topicOffset).length > 0) {
            offsets[offsetTopic] = topicOffset
          }
          if (Object.keys(topicLag).length > 0) {
            lag[offsetTopic] = topicLag
          }
        }
      }
      for (const [errorTopic, error] of highOffsetErrors) {
        if (!topic || topic === errorTopic) {
          lagErrors[errorTopic] = error
        }
      }

      return {
        groupId: desc.groupId,
        protocol: desc.protocol,
        state: desc.state,
        members: desc.members.map(
          (m): KafkaConsumerGroupMember => ({
            clientId: m.clientId,
            clientHost: m.clientHost,
            memberId: m.memberId,
            assignments: Object.entries(parseMemberAssignment(m.memberAssignment)).map(
              ([topic, partitions]) => ({ topic, partitions }),
            ),
          }),
        ),
        lag,
        lagErrors,
        offsets,
        ...(offsetErrors.has(desc.groupId)
          ? { offsetError: offsetErrors.get(desc.groupId) }
          : {}),
      }
    })
  } finally {
    try {
      await admin.disconnect()
    } catch {
      /* ignore */
    }
  }
}

async function buildMessageValue(
  value: string,
  format?: 'raw' | 'json' | 'base64' | 'hex' | 'thrift' | 'avro' | 'protobuf',
  thrift?: { idl: string; structName: string; protocol?: 'binary' | 'compact' },
  avro?: { schema: string },
  protobuf?: { proto: string; messageName: string },
): Promise<string | Buffer> {
  if (format === 'base64') {
    if (!value.trim()) throw new Error('Message value is required')
    try {
      return Buffer.from(value.trim(), 'base64')
    } catch {
      throw new Error('Message value must be valid Base64')
    }
  }
  if (format === 'hex') {
    if (!value.trim()) throw new Error('Message value is required')
    const hex = value.trim().replace(/\s+/g, '')
    if (hex.length % 2 !== 0) throw new Error('Hex value must have an even number of digits')
    if (!/^[0-9a-fA-F]+$/.test(hex)) throw new Error('Message value must be valid hex')
    try {
      return Buffer.from(hex, 'hex')
    } catch {
      throw new Error('Message value must be valid hex')
    }
  }
  if (format === 'thrift') {
    if (!thrift?.idl.trim()) throw new Error('Thrift IDL is required')
    if (!thrift.structName) throw new Error('Thrift struct name is required')
    let ast: ThriftAST
    try {
      ast = parseThriftIDL(thrift.idl)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new Error(`Invalid Thrift IDL: ${msg}`)
    }
    let data: unknown
    try {
      data = JSON.parse(value)
    } catch {
      throw new Error('Message value must be valid JSON for Thrift serialization')
    }
    try {
      return thrift.protocol === 'compact'
        ? serializeThriftCompact(ast, thrift.structName, data)
        : serializeThriftBinary(ast, thrift.structName, data)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new Error(`Thrift serialization failed: ${msg}`)
    }
  }
  if (format === 'avro') {
    if (!avro?.schema.trim()) throw new Error('Avro schema is required')
    let data: unknown
    try {
      data = JSON.parse(value)
    } catch {
      throw new Error('Message value must be valid JSON for Avro serialization')
    }
    try {
      return serializeAvro(avro.schema, data)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new Error(`Avro serialization failed: ${msg}`)
    }
  }
  if (format === 'protobuf') {
    if (!protobuf?.proto.trim()) throw new Error('Protobuf proto is required')
    if (!protobuf.messageName) throw new Error('Protobuf message name is required')
    let data: unknown
    try {
      data = JSON.parse(value)
    } catch {
      throw new Error('Message value must be valid JSON for Protobuf serialization')
    }
    try {
      return serializeProtobuf(protobuf.proto, protobuf.messageName, data)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new Error(`Protobuf serialization failed: ${msg}`)
    }
  }
  return value
}

export async function produceKafkaMessage(
  cache: KafkaClientCache,
  config: KafkaConnection,
  { topic, key, value, format, thrift, avro, protobuf, headers }: KafkaMessageProduceInput,
): Promise<void> {
  if (!topic.trim()) throw new Error('A Kafka topic is required')
  if (!value) throw new Error('A message value is required')

  const messageValue = await buildMessageValue(value, format, thrift, avro, protobuf)

  const client = cache.get(config)
  await client.send({
    topic: topic.trim(),
    messages: [{ ...(key !== null ? { key } : {}), value: messageValue, ...(headers ? { headers } : {}) }],
  })
}

export async function produceKafkaBatch(
  cache: KafkaClientCache,
  config: KafkaConnection,
  input: KafkaBatchProduceInput,
): Promise<{ sent: number; failed: number; errors: string[]; tookMs: number }> {
  if (!input.topic.trim()) throw new Error('A Kafka topic is required')
  if (!input.value) throw new Error('A message value is required')
  if (input.count <= 0) throw new Error('Event count must be greater than 0')
  if (input.threads <= 0) throw new Error('Threads must be greater than 0')
  if (input.batchSize <= 0) throw new Error('Batch size must be greater than 0')

  // Pre-serialize the value once when it has no template variables; key/header
  // templates are applied per message independently, so they don't affect this.
  const valueHasVariable = /\$\{[^}]+\}/.test(input.value)

  const thriftAst =
    input.format === 'thrift' && input.thrift
      ? parseThriftIDL(input.thrift.idl)
      : null

  let cachedValue: string | Buffer | undefined
  if (!valueHasVariable) {
    cachedValue = await buildMessageValue(input.value, input.format, input.thrift, input.avro, input.protobuf)
  }

  const encode = (rawValue: string, idx: number): string | Buffer => {
    if (cachedValue !== undefined) return cachedValue
    if (input.format === 'json') {
      const parsed = JSON.parse(rawValue)
      const templated = applyTemplateToValue(parsed, idx)
      return JSON.stringify(templated)
    }
    if (thriftAst && input.thrift) {
      const parsed = JSON.parse(rawValue)
      const templated = applyTemplateToValue(parsed, idx)
      return input.thrift.protocol === 'compact'
        ? serializeThriftCompact(thriftAst, input.thrift.structName, templated)
        : serializeThriftBinary(thriftAst, input.thrift.structName, templated)
    }
    if (input.format === 'avro' && input.avro) {
      const parsed = JSON.parse(rawValue)
      const templated = applyTemplateToValue(parsed, idx)
      return serializeAvro(input.avro.schema, templated)
    }
    if (input.format === 'protobuf' && input.protobuf) {
      const parsed = JSON.parse(rawValue)
      const templated = applyTemplateToValue(parsed, idx)
      return serializeProtobuf(input.protobuf.proto, input.protobuf.messageName, templated)
    }
    if (input.format === 'base64') {
      const templated = applyTemplate(rawValue, idx).replace(/\s+/g, '')
      if (!templated) throw new Error('Message value is required')
      return Buffer.from(templated, 'base64')
    }
    if (input.format === 'hex') {
      const hex = applyTemplate(rawValue, idx).trim().replace(/\s+/g, '')
      if (!hex) throw new Error('Message value is required')
      if (hex.length % 2 !== 0) throw new Error('Hex value must have an even number of digits')
      if (!/^[0-9a-fA-F]+$/.test(hex)) throw new Error('Message value must be valid hex')
      return Buffer.from(hex, 'hex')
    }
    return applyTemplate(rawValue, idx)
  }

  const client = cache.get(config)

  const { topic, count, threads, batchSize, key, headers } = input
  const startTime = Date.now()

  const totalBatches = Math.ceil(count / batchSize)

  const worker = async (workerId: number): Promise<{ sent: number; failed: number; errors: string[] }> => {
    let wSent = 0
    let wFailed = 0
    const wErrors: string[] = []
    for (let batchId = workerId; batchId < totalBatches; batchId += threads) {
      const start = batchId * batchSize
      const end = Math.min(start + batchSize, count)
      const messages: { key?: string; value: string | Buffer; headers?: Record<string, string> }[] = []
      for (let i = start; i < end; i++) {
        const idx = i + 1
        const value = encode(input.value, idx)
        const finalKey = key ? applyTemplate(key, idx) : undefined
        const finalHeaders = headers ? Object.fromEntries(
          Object.entries(headers).map(([k, v]) => [applyTemplate(k, idx), applyTemplate(v, idx)]),
        ) : undefined
        messages.push({ ...(finalKey !== undefined ? { key: finalKey } : {}), value, ...(finalHeaders !== undefined ? { headers: finalHeaders } : {}) })
      }
      try {
        await client.send({ topic: topic.trim(), messages })
        wSent += messages.length
      } catch (err) {
        wFailed += messages.length
        wErrors.push(String(err))
      }
    }
    return { sent: wSent, failed: wFailed, errors: wErrors }
  }

  const results = await Promise.all(Array.from({ length: threads }, (_, i) => worker(i)))
  const sent = results.reduce((sum, r) => sum + r.sent, 0)
  const failed = results.reduce((sum, r) => sum + r.failed, 0)
  const errors = results.flatMap((r) => r.errors)
  return { sent, failed, errors, tookMs: Date.now() - startTime }
}

function decode(buffer: Buffer | null): string | null {
  if (!buffer) return null
  const text = buffer.toString('utf8')
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function toKafkaMessage({
  topic,
  partition,
  message,
}: Pick<EachMessagePayload, 'topic' | 'partition' | 'message'>): KafkaMessage {
  const headers: Record<string, string | null> = {}
  for (const [key, value] of Object.entries(message.headers ?? {})) {
    headers[key] = Array.isArray(value)
      ? value.map((item) => item.toString('utf8')).join(', ')
      : value?.toString('utf8') ?? null
  }
  const valueBuf = message.value ?? null
  return {
    topic,
    partition,
    offset: message.offset,
    timestamp: message.timestamp || null,
    key: decode(message.key),
    value: decode(message.value),
    valueBase64: valueBuf?.toString('base64') ?? null,
    valueHex: valueBuf?.toString('hex') ?? null,
    headers,
  }
}

function compareKafkaMessages(
  a: Pick<KafkaMessage, 'timestamp' | 'offset' | 'partition'>,
  b: Pick<KafkaMessage, 'timestamp' | 'offset' | 'partition'>,
): number {
  const timeDiff = Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0)
  if (timeDiff) return timeDiff
  const offsetA = BigInt(a.offset)
  const offsetB = BigInt(b.offset)
  return offsetA > offsetB ? -1 : offsetA < offsetB ? 1 : a.partition - b.partition
}

function kafkaMessageMatches(
  topic: string,
  partition: number,
  message: EachMessagePayload['message'],
  query: string,
): boolean {
  const matches = (value: string | Buffer | null | undefined) => {
    if (value == null) return false
    const text = typeof value === 'string' ? value : value.toString('utf8')
    return text.toLowerCase().includes(query)
  }

  if (topic.toLowerCase().includes(query)) return true
  if (
    matches(message.key) ||
    matches(message.value) ||
    message.timestamp.toLowerCase().includes(query) ||
    message.offset.includes(query) ||
    String(partition).includes(query)
  ) {
    return true
  }
  return Object.entries(message.headers ?? {}).some(
    ([key, value]) =>
      key.toLowerCase().includes(query) ||
      (Array.isArray(value) ? value.some(matches) : matches(value)),
  )
}

export async function fetchKafkaMessages(
  cache: KafkaClientCache,
  config: KafkaConnection,
  input: KafkaMessagesInput,
  signal?: AbortSignal,
): Promise<KafkaMessagesResult> {
  const { topic, limit, cursor } = input
  if (!topic.trim()) throw new Error('A Kafka topic is required')
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error('Message limit must be between 1 and 100')

  const client = cache.get(config)
  const admin = await client.admin()
  const groupId = readConsumerGroupId(config, topic)
  let consumer: Consumer | undefined

  try {
    const offsets = await admin.fetchTopicOffsets(topic)
    if (!offsets.length) throw new Error(`Topic "${topic}" has no partitions`)

    const total = offsets.reduce((sum, item) => sum + (BigInt(item.high) - BigInt(item.low)), 0n)
    const lowByPartition = new Map(offsets.map((item) => [item.partition, BigInt(item.low)]))
    const highByPartition = new Map(offsets.map((item) => [item.partition, BigInt(item.high)]))
    const activeOffsets =
      input.mode === 'offset'
        ? offsets.filter((item) => item.partition === input.partition)
        : offsets
    const offsetPartition = input.mode === 'offset' ? input.partition : null
    const offsetStart = input.mode === 'offset' ? BigInt(input.offset) : 0n
    if (input.mode === 'offset') {
      if (!Number.isInteger(input.partition) || input.partition < 0)
        throw new Error('Partition must be a non-negative integer')
      if (!/^\d+$/.test(input.offset))
        throw new Error('Offset must be a non-negative integer')
      const selected = activeOffsets[0]
      if (!selected) throw new Error(`Partition ${input.partition} does not exist in "${topic}"`)
      const low = BigInt(selected.low)
      const high = BigInt(selected.high)
      if (offsetStart < low || offsetStart > high)
        throw new Error(`Offset must be between ${low} and ${high} for partition ${input.partition}`)
    }

    // Resume from the page cursor the caller received from the previous page.
    // Offsets are validated defensively; anything missing or malformed falls
    // back to the natural start/end of that partition.
    const cursorOffsets = new Map<number, bigint>()
    if (cursor) {
      for (const item of offsets) {
        const raw = cursor.offsets[String(item.partition)]
        if (raw !== undefined && /^\d+$/.test(raw)) {
          cursorOffsets.set(item.partition, BigInt(raw))
        }
      }
    }

    // For `end`/`beginning` we read up to `limit` messages from every partition
    // and keep the globally correct page. Dividing the budget across partitions
    // would miss the newest/oldest messages when they are concentrated in a
    // single partition or when partitions > limit.
    const window = BigInt(limit)
    const endOffsets = new Map<number, bigint>()
    const starts = new Map<number, bigint>()
    for (const item of offsets) {
      const low = BigInt(item.low)
      const high = BigInt(item.high)
      if (input.mode === 'beginning') {
        const requestedStart = cursorOffsets.get(item.partition) ?? low
        const start = requestedStart > low ? (requestedStart < high ? requestedStart : high) : low
        starts.set(item.partition, start)
        const end = start + window
        endOffsets.set(item.partition, end < high ? end : high)
      } else if (input.mode === 'end') {
        const requestedEnd = cursorOffsets.get(item.partition) ?? high
        const end = requestedEnd > low ? (requestedEnd < high ? requestedEnd : high) : low
        endOffsets.set(item.partition, end)
        const start = end > window ? end - window : 0n
        starts.set(item.partition, start > low ? start : low)
      } else if (item.partition === offsetPartition) {
        const requestedStart = cursorOffsets.get(item.partition) ?? offsetStart
        const start = requestedStart > low ? (requestedStart < high ? requestedStart : high) : low
        starts.set(item.partition, start)
        endOffsets.set(item.partition, high)
      } else {
        starts.set(item.partition, high)
        endOffsets.set(item.partition, high)
      }
    }
    type Candidate = {
      partition: number
      offset: string
      timestamp: string | null
      message: EachMessagePayload['message']
    }
    const candidates: Candidate[] = []
    const finished = new Set<number>()
    // Keep the raw messages for the current top `limit` only. Encoding (pretty
    // JSON, base64, hex) is deferred until the end, so the up to `limit`
    // messages read from every partition are not all decoded just to be
    // discarded.
    const newestFirst = input.mode === 'end'
    const keepTop = (candidate: Candidate) => {
      const compare = newestFirst
        ? compareKafkaMessages
        : (a: Candidate, b: Candidate) => compareKafkaMessages(b, a)
      let low = 0
      let high = candidates.length
      while (low < high) {
        const middle = Math.floor((low + high) / 2)
        if (compare(candidates[middle], candidate) <= 0) low = middle + 1
        else high = middle
      }
      candidates.splice(low, 0, candidate)
      if (candidates.length > limit) candidates.pop()
    }
    consumer = client.kafka.consumer({
      groupId,
      maxWaitTimeInMs: KAFKA_FETCH_MAX_WAIT_MS,
    })
    await consumer.connect()
    await consumer.subscribe({ topic, fromBeginning: true })
    let completed = false
    let resolveDone!: () => void
    let rejectDone!: (reason: Error) => void
    const done = new Promise<void>((resolve, reject) => {
      resolveDone = resolve
      rejectDone = reject
    })
    let timer: ReturnType<typeof setTimeout>
    let idleTimer: ReturnType<typeof setTimeout> | null = null

    const finish = (error?: Error) => {
      if (completed) return
      completed = true
      clearTimeout(timer)
      if (idleTimer) clearTimeout(idleTimer)
      void consumer?.stop().then(
        () => (error ? rejectDone(error) : resolveDone()),
        (reason: unknown) =>
          rejectDone(reason instanceof Error ? reason : new Error(String(reason))),
      )
    }

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(finish, Math.max(10_000, config.timeoutMs))
    }

    timer = setTimeout(
      () => {
        if (completed) return
        completed = true
        if (idleTimer) clearTimeout(idleTimer)
        rejectDone(new Error(`Timed out while reading messages from "${topic}"`))
      },
      Math.max(30_000, config.timeoutMs),
    )

    const onAbort = () => {
      if (completed) return
      completed = true
      clearTimeout(timer)
      if (idleTimer) clearTimeout(idleTimer)
      rejectDone(new Error('Request cancelled'))
    }
    signal?.addEventListener('abort', onAbort)

    consumer.on(consumer.events.GROUP_JOIN, ({ payload }) => {
      const assigned = payload.memberAssignment[topic] ?? []
      resetIdleTimer()
      const exhausted: number[] = []
      for (const partition of assigned) {
        const start = starts.get(partition)
        const end = endOffsets.get(partition)
        if (start === undefined || end === undefined || start >= end) {
          finished.add(partition)
          exhausted.push(partition)
        } else {
          consumer?.seek({ topic, partition, offset: start.toString() })
        }
      }
      // Pause partitions with nothing to read in their window. Otherwise KafkaJS
      // fetches them from the earliest offset (very slow on large topics, and in
      // `offset` mode it would also leak unrelated partitions into the result).
      if (exhausted.length) consumer?.pause([{ topic, partitions: exhausted }])
      if (assigned.length === 0) {
        finish(new Error(`Kafka assigned no partitions for topic "${topic}"`))
      } else if (finished.size === offsets.length) {
        finish()
      }
    })

    void consumer
      .run({
        autoCommit: false,
        partitionsConsumedConcurrently: Math.min(offsets.length, KAFKA_OFFSET_CONCURRENCY),
        eachMessage: async (payload) => {
          const start = starts.get(payload.partition)
          const end = endOffsets.get(payload.partition)
          const offset = BigInt(payload.message.offset)
          if (start !== undefined && end !== undefined && offset >= start && offset < end) {
            keepTop({
              partition: payload.partition,
              offset: payload.message.offset,
              timestamp: payload.message.timestamp || null,
              message: payload.message,
            })
            resetIdleTimer()
          }
          if (end !== undefined && offset + 1n >= end && !finished.has(payload.partition)) {
            finished.add(payload.partition)
            consumer?.pause([{ topic, partitions: [payload.partition] }])
          }
          if (
            finished.size === offsets.length ||
            (input.mode === 'offset' && candidates.length >= limit)
          )
            finish()
        },
      })
      .catch((reason: unknown) => {
        if (completed) return
        completed = true
        clearTimeout(timer)
        if (idleTimer) clearTimeout(idleTimer)
        rejectDone(reason instanceof Error ? reason : new Error(String(reason)))
      })

    try {
      await done
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }

    // Derive the cursor for the next page. Start from the bounds this page was
    // allowed to touch, then advance each partition that actually contributed
    // messages. `hasMore` is then just "does any partition still have room".
    const nextOffsets: Record<string, string> = {}
    for (const item of offsets) {
      const bound =
        input.mode === 'end'
          ? endOffsets.get(item.partition) ?? highByPartition.get(item.partition)!
          : starts.get(item.partition) ?? lowByPartition.get(item.partition)!
      nextOffsets[String(item.partition)] = bound.toString()
    }
    for (const candidate of candidates) {
      const partition = String(candidate.partition)
      const offset = BigInt(candidate.offset)
      const current = BigInt(nextOffsets[partition])
      if (input.mode === 'end') {
        if (offset < current) nextOffsets[partition] = offset.toString()
      } else {
        const after = offset + 1n
        if (after > current) nextOffsets[partition] = after.toString()
      }
    }
    let hasMore = false
    for (const [partition, low] of lowByPartition) {
      const high = highByPartition.get(partition)!
      const bound = BigInt(nextOffsets[String(partition)])
      if (input.mode === 'end' ? bound > low : bound < high) {
        hasMore = true
        break
      }
    }

    return {
      messages: candidates.map((candidate) =>
        toKafkaMessage({ topic, partition: candidate.partition, message: candidate.message }),
      ),
      total: Number(total),
      nextCursor: hasMore ? { offsets: nextOffsets } : null,
    }
  } finally {
    try {
      if (consumer) {
        await consumer.stop().catch(() => undefined)
        await consumer.disconnect().catch(() => undefined)
        // The consumer registered this group on the broker. It never commits
        // offsets, so delete it now rather than leaving an extra empty group
        // on the cluster after every read.
        await admin.deleteGroups([groupId]).catch(() => undefined)
      }
    } catch {
      /* ignore */
    }
  }
}

export async function searchKafkaMessages(
    cache: KafkaClientCache,
    config: KafkaConnection,
    { topic, query, limit, mode = 'text', startTime = null, endTime = null }:
      KafkaSearchInput,
    signal: AbortSignal | undefined,
    onProgress: (progress: KafkaSearchProgress) => void,
  ): Promise<KafkaSearchResult> {
    const normalizedTopic = topic.trim()
    const rawQuery = query.trim()
    if (!normalizedTopic) throw new Error('A Kafka topic is required')
    const hasTimeRange = startTime != null || endTime != null
    if (!rawQuery && !hasTimeRange)
      throw new Error('A search query or time range is required')
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error('Search result limit must be between 1 and 100')
    if (startTime != null && !Number.isFinite(startTime))
      throw new Error('Search start time must be a valid timestamp')
    if (endTime != null && !Number.isFinite(endTime))
      throw new Error('Search end time must be a valid timestamp')
    if (startTime != null && endTime != null && startTime > endTime)
      throw new Error('Search start time must not be after the end time')
    if (signal?.aborted) throw new Error('Request cancelled')
    let celPredicate: CelPredicate | null = null
    if (mode === 'cel' && rawQuery) {
      try {
        celPredicate = compileCel(rawQuery, { allowedIdentifiers: KAFKA_CEL_FIELDS })
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : String(reason)
        throw new Error(`Invalid CEL expression: ${message}`)
      }
    }
    const normalizedQuery = rawQuery.toLowerCase()

    const client = cache.get(config)
    const admin = await client.admin()
    const groupId = readConsumerGroupId(config, normalizedTopic)
    let consumer: Consumer | undefined

    try {
      const offsets = await admin.fetchTopicOffsets(normalizedTopic)
      if (!offsets.length) throw new Error(`Topic "${normalizedTopic}" has no partitions`)

      const starts = new Map(offsets.map((item) => [item.partition, BigInt(item.low)]))
      const ends = new Map(offsets.map((item) => [item.partition, BigInt(item.high)]))
      // Narrow each partition's scan window with the broker's timestamp index
      // so bounded searches do not walk the whole log.
      if (startTime != null) {
        try {
          const byTime = await admin.fetchTopicOffsetsByTimestamp(normalizedTopic, startTime)
          for (const { partition, offset } of byTime) {
            const low = starts.get(partition)
            const high = ends.get(partition)
            if (low === undefined || high === undefined) continue
            const candidate = BigInt(offset)
            const bounded = candidate > high ? high : candidate
            if (bounded > low) starts.set(partition, bounded)
          }
        } catch {
          // Timestamp lookup unsupported or failed: fall back to a full scan;
          // per-message timestamp filtering below still bounds the results.
        }
      }
      if (endTime != null) {
        try {
          const byTime = await admin.fetchTopicOffsetsByTimestamp(normalizedTopic, endTime + 1)
          for (const { partition, offset } of byTime) {
            const low = starts.get(partition)
            const high = ends.get(partition)
            if (low === undefined || high === undefined) continue
            const candidate = BigInt(offset)
            const bounded = candidate < low ? low : candidate
            if (bounded < high) ends.set(partition, bounded)
          }
        } catch {
          /* fall back to per-message timestamp filtering */
        }
      }
      const finished = new Set<number>()
      const messages: KafkaMessage[] = []
      let scanned = 0
      let completed = false
      let resolveDone!: () => void
      let rejectDone!: (reason: Error) => void
      let idleTimer: ReturnType<typeof setTimeout> | null = null
      let progressTimer: ReturnType<typeof setInterval> | null = null
      let lastReportedScanned = -1

      const done = new Promise<void>((resolve, reject) => {
        resolveDone = resolve
        rejectDone = reject
      })
      consumer = client.kafka.consumer({
        groupId,
        maxWaitTimeInMs: KAFKA_FETCH_MAX_WAIT_MS,
      })

      const flushProgress = () => {
        if (scanned === lastReportedScanned) return
        lastReportedScanned = scanned
        onProgress({ messages: messages.slice(), scanned })
      }
      const clearTimers = () => {
        if (idleTimer) clearTimeout(idleTimer)
        if (progressTimer) clearInterval(progressTimer)
      }
      const finish = (error?: Error) => {
        if (completed) return
        completed = true
        clearTimers()
        void consumer?.stop().then(
          () => (error ? rejectDone(error) : resolveDone()),
          (reason: unknown) =>
            rejectDone(reason instanceof Error ? reason : new Error(String(reason))),
        )
      }
      const resetIdleTimer = () => {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(
          () =>
            finish(
              new Error(
                `Timed out while scanning "${normalizedTopic}" after reading ${scanned} messages`,
              ),
            ),
          Math.max(KAFKA_SEARCH_IDLE_TIMEOUT_MS, config.timeoutMs * 2),
        )
      }
      const onAbort = () => finish(new Error('Request cancelled'))

      await consumer.connect()
      await consumer.subscribe({ topic: normalizedTopic, fromBeginning: true })
      signal?.addEventListener('abort', onAbort)
      if (signal?.aborted) onAbort()
      progressTimer = setInterval(flushProgress, KAFKA_SEARCH_PROGRESS_INTERVAL_MS)
      resetIdleTimer()

      consumer.on(consumer.events.GROUP_JOIN, ({ payload }) => {
        const assigned = payload.memberAssignment[normalizedTopic] ?? []
        const exhausted: number[] = []
        for (const partition of assigned) {
          const start = starts.get(partition)
          const end = ends.get(partition)
          if (start === undefined || end === undefined || start >= end) {
            finished.add(partition)
            exhausted.push(partition)
          } else {
            consumer?.seek({ topic: normalizedTopic, partition, offset: start.toString() })
          }
        }
        if (exhausted.length)
          consumer?.pause([{ topic: normalizedTopic, partitions: exhausted }])
        if (assigned.length === 0) {
          finish(new Error(`Kafka assigned no partitions for topic "${normalizedTopic}"`))
        } else if (finished.size === offsets.length) {
          finish()
        }
        else resetIdleTimer()
      })

      void consumer.run({
        autoCommit: false,
        partitionsConsumedConcurrently: Math.min(offsets.length, KAFKA_OFFSET_CONCURRENCY),
        eachBatch: async ({ batch, resolveOffset, heartbeat, isRunning, isStale }) => {
          resetIdleTimer()
          const start = starts.get(batch.partition)
          const end = ends.get(batch.partition)
          if (start === undefined || end === undefined) return

          let sinceYield = 0
          for (const message of batch.messages) {
            if (!isRunning() || isStale() || completed) return
            const offset = BigInt(message.offset)
            if (offset >= start && offset < end) {
              scanned += 1
              let candidate: KafkaMessage | null = null
              let matched = false
              const timestamp = message.timestamp ? Number(message.timestamp) : null
              const withinTimeRange =
                (startTime == null || (timestamp !== null && timestamp >= startTime)) &&
                (endTime == null || (timestamp !== null && timestamp <= endTime))
              if (withinTimeRange) {
                if (!rawQuery) {
                  matched = true
                } else if (celPredicate) {
                  candidate = toKafkaMessage({
                    topic: normalizedTopic,
                    partition: batch.partition,
                    message,
                  })
                  matched = celPredicate(kafkaMessageCelContext(candidate))
                } else {
                  matched = kafkaMessageMatches(
                    normalizedTopic,
                    batch.partition,
                    message,
                    normalizedQuery,
                  )
                }
              }
              if (matched) {
                const candidatePosition = {
                  timestamp: message.timestamp || null,
                  offset: message.offset,
                  partition: batch.partition,
                }
                let low = 0
                let high = messages.length
                while (low < high) {
                  const middle = Math.floor((low + high) / 2)
                  if (compareKafkaMessages(candidatePosition, messages[middle]) < 0) high = middle
                  else low = middle + 1
                }
                if (low < limit) {
                  messages.splice(
                    low,
                    0,
                    candidate ??
                      toKafkaMessage({
                        topic: normalizedTopic,
                        partition: batch.partition,
                        message,
                      }),
                  )
                  if (messages.length > limit) messages.pop()
                }
              }
              if (offset + 1n >= end && !finished.has(batch.partition)) {
                finished.add(batch.partition)
                consumer?.pause([{ topic: normalizedTopic, partitions: [batch.partition] }])
              }
            }
            resolveOffset(message.offset)
            sinceYield += 1
            if (sinceYield >= KAFKA_SEARCH_BATCH_YIELD_SIZE) {
              sinceYield = 0
              await heartbeat()
              await new Promise<void>((resolve) => setImmediate(resolve))
            }
          }
          resetIdleTimer()
          if (finished.size === offsets.length) finish()
        },
      }).catch((reason: unknown) => {
        if (!completed) finish(reason instanceof Error ? reason : new Error(String(reason)))
      })

      try {
        await done
        flushProgress()
      } finally {
        signal?.removeEventListener('abort', onAbort)
      }
      return { messages, scanned }
    } finally {
      if (consumer) {
        await consumer.stop().catch(() => undefined)
        await consumer.disconnect().catch(() => undefined)
        // Remove the per-request group so searches do not accumulate empty
        // consumer groups on the cluster.
        await admin.deleteGroups([groupId]).catch(() => undefined)
      }
    }
  }
