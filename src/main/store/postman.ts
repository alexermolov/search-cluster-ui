import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import type { Stats } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type {
  HttpKeyValue,
  PostmanCollection,
  PostmanEnvironment,
} from '../../shared/postman'
import type { PostmanDataset } from '../../shared/postmanDatasets'
import { normalizeDatasets } from '../../shared/postmanDatasets'
import {
  isMockExample,
  isPostmanEnvironment,
  isPostmanKeyValue,
} from '../../shared/postman'

interface PersistedFile {
  version: number
  collections: PostmanCollection[]
  /** Application-wide variables available to every collection. */
  globals?: HttpKeyValue[]
  /** Named environments whose variables override collection/global scopes. */
  environments?: PostmanEnvironment[]
  /** Id of the environment currently active, if any. */
  activeEnvironmentId?: string | null
  /** Named CSV/JSON data tables reused by collection runs. */
  datasets?: PostmanDataset[]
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
      ...file,
      collections,
    })
    return collection
  }

  getGlobals(): HttpKeyValue[] {
    return this.read().globals ?? []
  }

  saveGlobals(globals: HttpKeyValue[]): HttpKeyValue[] {
    const file = this.read()
    this.write({
      ...file,
      globals: globals.filter((item) => item.key.trim() !== ''),
    })
    return this.getGlobals()
  }

  getEnvironments(): PostmanEnvironment[] {
    return this.read().environments ?? []
  }

  saveEnvironments(environments: PostmanEnvironment[]): PostmanEnvironment[] {
    const file = this.read()
    this.write({
      ...file,
      environments: normalizeEnvironments(environments),
    })
    return this.getEnvironments()
  }

  getActiveEnvironmentId(): string | null {
    const id = this.read().activeEnvironmentId
    return typeof id === 'string' ? id : null
  }

  saveActiveEnvironmentId(id: string | null): string | null {
    const file = this.read()
    const next = typeof id === 'string' && id.trim() !== '' ? id : null
    this.write({
      ...file,
      activeEnvironmentId: next,
    })
    return next
  }

  getDatasets(): PostmanDataset[] {
    return this.read().datasets ?? []
  }

  saveDatasets(datasets: PostmanDataset[]): PostmanDataset[] {
    const file = this.read()
    this.write({
      ...file,
      datasets: normalizeDatasets(datasets).map((dataset) => ({
        ...dataset,
        name: dataset.name.trim() || 'Untitled dataset',
      })),
    })
    return this.getDatasets()
  }

  delete(id: string): void {
    const file = this.read()
    this.write({
      ...file,
      collections: file.collections.filter((collection) => collection.id !== id),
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
            ? parsed.globals.filter(isPostmanKeyValue)
            : [],
          environments: normalizeEnvironments(parsed.environments),
          activeEnvironmentId:
            typeof parsed.activeEnvironmentId === 'string'
              ? parsed.activeEnvironmentId
              : null,
          datasets: normalizeDatasets(parsed.datasets),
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
  return isPostmanKeyValue(value)
}

/** Drop malformed environments and clamp each to a well-formed variable list. */
function normalizeEnvironments(
  value: unknown,
): PostmanEnvironment[] {
  if (!Array.isArray(value)) return []
  return value.filter(isPostmanEnvironment).map((environment) => ({
    id: environment.id,
    name: environment.name,
    variables: environment.variables.filter(isPostmanKeyValue),
  }))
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
  if (node.kind === 'request') {
    if (node.examples === undefined) return node
    const examples = Array.isArray(node.examples)
      ? node.examples.filter(isMockExample)
      : []
    if (examples.length === 0) {
      const next = { ...node }
      delete next.examples
      return next
    }
    return { ...node, examples }
  }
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
