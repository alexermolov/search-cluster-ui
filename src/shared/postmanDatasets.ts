/**
 * Postman-style datasets: named tables of CSV/JSON data that can be reused
 * across collection runs. One row drives one runner iteration; during that
 * iteration each column is available as a `{{column}}` variable and through
 * `pm.iterationData` in scripts.
 *
 * Dependency-free on purpose so the main process (store normalization) and
 * the renderer (parsing, dialogs, runner) can both import it.
 */

import type { HttpKeyValue } from './postman'
import { makeKeyValue } from './postman'

export interface PostmanDataset {
  id: string
  name: string
  /** Column names; each row array is aligned with these. */
  columns: string[]
  /** Data rows; rows[i][c] belongs to column columns[c]. */
  rows: string[][]
  createdAt: number
  updatedAt: number
}

/** Tabular data extracted from CSV or JSON text, before it becomes a dataset. */
export interface ParsedDatasetData {
  columns: string[]
  rows: string[][]
}

function randomId(): string {
  try {
    return `dataset_${crypto.randomUUID()}`
  } catch {
    return `dataset_${Date.now()}_${Math.random().toString(36).slice(2)}`
  }
}

function isObjectLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Make column names unique and non-empty so `{{name}}` lookups stay sane. */
function uniqueColumnName(raw: string, index: number, seen: Set<string>): string {
  let name = raw.trim()
  if (name === '') name = `column${index + 1}`
  let candidate = name
  let suffix = 2
  while (seen.has(candidate)) {
    candidate = `${name}_${suffix}`
    suffix += 1
  }
  seen.add(candidate)
  return candidate
}

/** Cell value for JSON data: nullish → "", objects → JSON, rest → String. */
function cellValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? ''
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/**
 * Parse RFC 4180-style CSV: quoted cells may contain commas, double quotes
 * (doubled) and newlines; both LF and CRLF line breaks are accepted.
 */
export function parseCsv(text: string): ParsedDatasetData {
  const cleaned = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]
    if (quoted) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      quoted = true
      continue
    }
    if (ch === ',') {
      row.push(cell)
      cell = ''
      continue
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i += 1
      row.push(cell)
      cell = ''
      rows.push(row)
      row = []
      continue
    }
    cell += ch
  }
  // Final cell/row when the text does not end with a line break.
  row.push(cell)
  rows.push(row)
  // Drop trailing rows that are entirely empty (common after final newlines).
  while (rows.length > 0 && rows[rows.length - 1].every((value) => value.trim() === '')) {
    rows.pop()
  }
  if (rows.length === 0) return { columns: [], rows: [] }
  const seen = new Set<string>()
  const columns = rows[0].map((name, index) => uniqueColumnName(name, index, seen))
  const width = columns.length
  const dataRows = rows.slice(1).map((cells) => {
    const next = cells.slice(0, width)
    while (next.length < width) next.push('')
    return next
  })
  return { columns, rows: dataRows }
}

/** Parse a JSON table: an array of objects, or an array of arrays. */
export function parseJsonTable(text: string): ParsedDatasetData {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(
      `Invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (!Array.isArray(parsed)) {
    throw new Error('JSON data must be an array of objects or arrays')
  }
  if (parsed.length === 0) return { columns: [], rows: [] }
  const seen = new Set<string>()
  if (parsed.every(isObjectLike)) {
    // Union of keys in order of first appearance; the same key in later
    // objects maps to the same column.
    const rawColumns: string[] = []
    for (const item of parsed) {
      for (const key of Object.keys(item)) {
        if (!rawColumns.includes(key)) rawColumns.push(key)
      }
    }
    const seen = new Set<string>()
    const columns = rawColumns.map((key, index) => uniqueColumnName(key, index, seen))
    return {
      columns,
      rows: parsed.map((item) =>
        columns.map((column) => cellValue((item as Record<string, unknown>)[column])),
      ),
    }
  }
  if (parsed.every((item) => Array.isArray(item))) {
    const width = Math.max(...parsed.map((item) => item.length))
    if (width === 0) return { columns: [], rows: [] }
    const columns: string[] = []
    for (let i = 0; i < width; i += 1) columns.push(uniqueColumnName('', i, seen))
    return {
      columns,
      rows: parsed.map((item) => columns.map((_, i) => cellValue(item[i]))),
    }
  }
  throw new Error('JSON data must be an array of objects or arrays')
}

/** Auto-detect JSON (starts with `[`) vs CSV for pasted or imported text. */
export function parseDatasetText(text: string): ParsedDatasetData {
  const trimmed = text.trim()
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    return parseJsonTable(trimmed)
  }
  return parseCsv(trimmed)
}

/** Serialize one CSV cell: quote only when needed, double embedded quotes. */
function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export function datasetToCsv(dataset: PostmanDataset): string {
  const lines = [dataset.columns.map(csvCell).join(',')]
  for (const row of dataset.rows) {
    lines.push(row.map(csvCell).join(','))
  }
  return lines.join('\n')
}

export function datasetToJson(dataset: PostmanDataset): string {
  return JSON.stringify(
    dataset.rows.map((row) => {
      const item: Record<string, string> = {}
      dataset.columns.forEach((column, index) => {
        item[column] = row[index] ?? ''
      })
      return item
    }),
    null,
    2,
  )
}

export function createPostmanDataset(
  name: string,
  data: ParsedDatasetData = { columns: [], rows: [] },
): PostmanDataset {
  const now = Date.now()
  return {
    id: randomId(),
    name,
    columns: [...data.columns],
    rows: data.rows.map((row) => [...row]),
    createdAt: now,
    updatedAt: now,
  }
}

/** Build a dataset from raw CSV/JSON text (format auto-detected). */
export function datasetFromText(name: string, text: string): PostmanDataset {
  return createPostmanDataset(name, parseDatasetText(text))
}

/**
 * One dataset row as a variable list for the runner's data scope. Values are
 * used as-is; row cells missing past the column count resolve to "".
 */
export function datasetRowAsVariables(
  dataset: PostmanDataset,
  rowIndex: number,
): HttpKeyValue[] {
  const row = dataset.rows[rowIndex]
  if (!row) return []
  return dataset.columns.map((column, index) =>
    makeKeyValue(column, row[index] ?? '', true),
  )
}

export function isPostmanDataset(value: unknown): value is PostmanDataset {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PostmanDataset>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    Array.isArray(candidate.columns) &&
    Array.isArray(candidate.rows)
  )
}

/**
 * Clamp a persisted dataset to a well-formed shape: string columns (deduped,
 * non-empty), string rows padded/truncated to the column count.
 */
export function normalizeDataset(value: unknown): PostmanDataset | null {
  if (!isPostmanDataset(value)) return null
  const seen = new Set<string>()
  const columns = value.columns.map((column, index) => {
    const name = typeof column === 'string' ? column : String(column ?? '')
    return uniqueColumnName(name, index, seen)
  })
  const rows = value.rows.map((row) => {
    if (!Array.isArray(row)) return columns.map(() => '')
    const next = row.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? '')))
    while (next.length < columns.length) next.push('')
    return next.slice(0, columns.length)
  })
  return {
    id: value.id,
    name: typeof value.name === 'string' ? value.name : 'Untitled dataset',
    columns,
    rows,
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : Date.now(),
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : Date.now(),
  }
}

/** Drop malformed entries from a persisted dataset list. */
export function normalizeDatasets(value: unknown): PostmanDataset[] {
  if (!Array.isArray(value)) return []
  const result: PostmanDataset[] = []
  for (const item of value) {
    const normalized = normalizeDataset(item)
    if (normalized) result.push(normalized)
  }
  return result
}
