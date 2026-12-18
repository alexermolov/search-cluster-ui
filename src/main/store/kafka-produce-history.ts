import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type {
  KafkaProduceHistoryEntry,
  KafkaProduceHistoryInput,
} from '../../shared/types'

interface PersistedFile {
  version: number
  entries: KafkaProduceHistoryEntry[]
}

/**
 * Persistent registry of the last produce request sent to each Kafka topic of
 * each connection (server -> topic -> request). Every send replaces the entry
 * for that topic, so the registry always holds the most recent body, headers
 * and encoding settings.
 */
export class KafkaProduceHistoryStore {
  private readonly file = path.join(
    app.getPath('userData'),
    'kafka-produce-history.json',
  )

  list(connectionId?: string): KafkaProduceHistoryEntry[] {
    const entries = this.read().entries
    return (connectionId
      ? entries.filter((entry) => entry.connectionId === connectionId)
      : entries
    ).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  record(input: KafkaProduceHistoryInput): KafkaProduceHistoryEntry {
    const connectionId = input.connectionId?.trim()
    const topic = input.topic?.trim()
    if (!connectionId) throw new Error('A Kafka connection is required')
    if (!topic) throw new Error('A Kafka topic is required')

    const file = this.read()
    const previous = file.entries.find(
      (entry) =>
        entry.connectionId === connectionId && entry.topic === topic,
    )
    const entry: KafkaProduceHistoryEntry = {
      ...input,
      connectionId,
      topic,
      sentCount: (previous?.sentCount ?? 0) + 1,
      updatedAt: Date.now(),
    }
    const entries = file.entries.filter(
      (item) => !(item.connectionId === connectionId && item.topic === topic),
    )
    entries.push(entry)
    this.write({ version: file.version, entries })
    return entry
  }

  delete(connectionId: string, topic: string): void {
    const file = this.read()
    this.write({
      version: file.version,
      entries: file.entries.filter(
        (entry) =>
          !(entry.connectionId === connectionId && entry.topic === topic),
      ),
    })
  }

  clear(connectionId: string): void {
    const file = this.read()
    this.write({
      version: file.version,
      entries: file.entries.filter(
        (entry) => entry.connectionId !== connectionId,
      ),
    })
  }

  private read(): PersistedFile {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as PersistedFile
      if (parsed && Array.isArray(parsed.entries))
        return { version: parsed.version ?? 1, entries: parsed.entries }
    } catch {
      // The store is optional on first launch.
    }
    return { version: 1, entries: [] }
  }

  private write(file: PersistedFile): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, JSON.stringify(file, null, 2), 'utf8')
  }
}
