import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

interface PersistedFile {
  version: number
  /** Starred names per storage key (see `bookmarkStorageKey` in the renderer). */
  bookmarks: Record<string, string[]>
}

/**
 * Persistence for user bookmarks (topics, indices, Postman collections…): one
 * JSON file in the app's userData dir, next to the other settings. Keeping them
 * out of the renderer's localStorage makes them survive an app update, which
 * recreates the renderer storage partition.
 */
export class BookmarkStore {
  private readonly file = path.join(app.getPath('userData'), 'bookmarks.json')

  list(): Record<string, string[]> {
    return this.read().bookmarks
  }

  save(key: string, names: string[]): string[] {
    const file = this.read()
    const cleaned = normalizeNames(names)
    const bookmarks = { ...file.bookmarks }
    if (cleaned.length === 0) delete bookmarks[key]
    else bookmarks[key] = cleaned
    this.write({ version: file.version, bookmarks })
    return cleaned
  }

  private read(): PersistedFile {
    let raw: string
    try {
      raw = fs.readFileSync(this.file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { version: 1, bookmarks: {} }
      }
      throw error
    }
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedFile>
      if (parsed && typeof parsed.bookmarks === 'object' && parsed.bookmarks !== null) {
        const bookmarks: Record<string, string[]> = {}
        for (const [key, value] of Object.entries(parsed.bookmarks)) {
          if (Array.isArray(value)) bookmarks[key] = normalizeNames(value)
        }
        return { version: parsed.version ?? 1, bookmarks }
      }
    } catch {
      // Fall through to the corruption path below.
    }
    // Preserve the unreadable file instead of silently dropping every bookmark
    // on the next save.
    const backup = `${this.file}.corrupt-${Date.now()}`
    try {
      fs.copyFileSync(this.file, backup)
    } catch {
      // best-effort backup
    }
    throw new Error(
      `Bookmarks file is unreadable; a copy was saved to ${backup}. ` +
        'Fix or restore it, then restart.',
    )
  }

  private write(file: PersistedFile): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    // Atomic replace: write to a temp file in the same dir, then rename over.
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(file, null, 2), 'utf8')
    fs.renameSync(tmp, this.file)
  }
}

/** Keep only non-empty string names, dropping duplicates. */
function normalizeNames(values: unknown[]): string[] {
  const names = new Set<string>()
  for (const value of values) {
    if (typeof value === 'string' && value !== '') names.add(value)
  }
  return [...names]
}
