import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type { Stats } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { HttpKeyValue, PostmanCollection } from '../../shared/postman'

interface PersistedFile {
  version: number
  collections: PostmanCollection[]
  /** Application-wide variables available to every collection. */
  globals?: HttpKeyValue[]
}

/**
 * Persistence for Postman collections: one JSON file in the app's userData
 * dir. Writes are atomic and an unreadable file is preserved for recovery
 * instead of silently dropping every saved request.
 *
 * Unlike connection passwords, collection contents (including auth tokens) are
 * stored as plain JSON because they are meant to be exported to/from Postman
 * files. See the security section of the README.
 */
export class PostmanCollectionStore {
  private readonly file: string
  private listCache: {
    mtimeMs: number
    size: number
    collections: PostmanCollection[]
  } | null = null

  constructor() {
    this.file = path.join(app.getPath('userData'), 'postman-collections.json')
  }

  list(): PostmanCollection[] {
    let stat: Stats
    try {
      stat = fs.statSync(this.file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.listCache = null
        return []
      }
      throw error
    }
    if (
      this.listCache &&
      this.listCache.mtimeMs === stat.mtimeMs &&
      this.listCache.size === stat.size
    ) {
      return this.listCache.collections
    }
    const collections = this.read().collections
    this.listCache = { mtimeMs: stat.mtimeMs, size: stat.size, collections }
    return collections
  }

  get(id: string): PostmanCollection | undefined {
    return this.list().find((collection) => collection.id === id)
  }

  save(input: PostmanCollection): PostmanCollection {
    const name = input.name.trim() || 'Untitled collection'
    const file = this.read()
    const now = Date.now()
    const existing = file.collections.find(
      (collection) => collection.id === input.id,
    )
    const id = input.id?.trim() || existing?.id || randomUUID()

    const collection: PostmanCollection = {
      ...input,
      id,
      name,
      createdAt: input.createdAt ?? existing?.createdAt ?? now,
      updatedAt: now,
    }

    const collections = [
      ...file.collections.filter((candidate) => candidate.id !== id),
      collection,
    ].sort((a, b) => a.name.localeCompare(b.name))
    this.write({
      version: file.version,
      collections,
      globals: file.globals ?? [],
    })
    return collection
  }

  getGlobals(): HttpKeyValue[] {
    return this.read().globals ?? []
  }

  saveGlobals(globals: HttpKeyValue[]): HttpKeyValue[] {
    const file = this.read()
    this.write({
      version: file.version,
      collections: file.collections,
      globals: globals.filter((item) => item.key.trim() !== ''),
    })
    return this.getGlobals()
  }

  delete(id: string): void {
    const file = this.read()
    this.write({
      version: file.version,
      collections: file.collections.filter((collection) => collection.id !== id),
      globals: file.globals ?? [],
    })
  }

  private read(): PersistedFile {
    let raw: string
    try {
      raw = fs.readFileSync(this.file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { version: 1, collections: [] }
      }
      throw error
    }
    try {
      const parsed = JSON.parse(raw) as PersistedFile
      if (
        parsed &&
        Array.isArray(parsed.collections) &&
        parsed.collections.every(isCollection)
      ) {
        return {
          version: parsed.version ?? 1,
          collections: parsed.collections.map(normalizeCollection),
          globals: Array.isArray(parsed.globals)
            ? parsed.globals.filter(isKeyValue)
            : [],
        }
      }
    } catch {
      // Fall through to the corruption path below.
    }
    const backup = `${this.file}.corrupt-${Date.now()}`
    try {
      fs.copyFileSync(this.file, backup)
    } catch {
      // Best-effort backup.
    }
    throw new Error(
      `Postman collections file is unreadable; a copy was saved to ${backup}. ` +
        'Fix or restore it, then restart.',
    )
  }

  private write(file: PersistedFile): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(file, null, 2), 'utf8')
    fs.renameSync(tmp, this.file)
    this.listCache = null
  }
}

function isKeyValue(value: unknown): value is HttpKeyValue {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<HttpKeyValue>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.key === 'string' &&
    typeof candidate.value === 'string' &&
    typeof candidate.enabled === 'boolean'
  )
}

/**
 * Collections written before collection variables existed lack the field. Fill
 * it in so older files keep loading instead of being reported as corrupt.
 */
function normalizeCollection(collection: PostmanCollection): PostmanCollection {
  return {
    ...collection,
    variables: Array.isArray(collection.variables)
      ? collection.variables.filter(isKeyValue)
      : [],
    items: collection.items.map(normalizeNode),
  }
}

function normalizeNode(
  node: PostmanCollection['items'][number],
): PostmanCollection['items'][number] {
  if (node.kind === 'request') return node
  return {
    ...node,
    description: typeof node.description === 'string' ? node.description : '',
    variables: Array.isArray(node.variables)
      ? node.variables.filter(isKeyValue)
      : [],
    items: node.items.map(normalizeNode),
  }
}

function isCollection(value: unknown): value is PostmanCollection {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PostmanCollection>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    Array.isArray(candidate.items)
  )
}
