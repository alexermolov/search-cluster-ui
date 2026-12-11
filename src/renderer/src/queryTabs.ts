/**
 * Per-connection query tab workspace — renderer-side persistence in
 * localStorage so the query console is restored when a cluster is opened
 * or the app is restarted.
 *
 * This is intentionally separate from query history: history is a global,
 * chronological log; the workspace is the set of open tabs (query text +
 * selected index) tied to a specific connection.
 */

export interface StoredQueryTab {
  id: string;
  title: string;
  index: string;
  text: string;
}

export interface StoredQueryWorkspace {
  tabs: StoredQueryTab[];
  activeTabId: string;
}

const WORKSPACES_KEY = "queryTabWorkspaces";

/** Default editor text for a freshly opened query tab. */
export const DEFAULT_QUERY = `{
  "size": 20,
  "query": { "match_all": {} }
}`;

function readAll(): Record<string, StoredQueryWorkspace | undefined> {
  try {
    const raw = localStorage.getItem(WORKSPACES_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed != null && typeof parsed === "object"
      ? (parsed as Record<string, StoredQueryWorkspace | undefined>)
      : {};
  } catch {
    return {};
  }
}

function writeAll(map: Record<string, StoredQueryWorkspace | undefined>): void {
  try {
    localStorage.setItem(WORKSPACES_KEY, JSON.stringify(map));
  } catch {
    // localStorage unavailable (quota, disabled) — silently ignore
  }
}

function sanitize(value: unknown): StoredQueryWorkspace | null {
  if (value == null || typeof value !== "object") return null;
  const ws = value as Partial<StoredQueryWorkspace>;
  if (!Array.isArray(ws.tabs) || ws.tabs.length === 0) return null;
  const tabs: StoredQueryTab[] = [];
  for (const item of ws.tabs) {
    if (item == null || typeof item !== "object") continue;
    const t = item as Partial<StoredQueryTab>;
    if (typeof t.id !== "string") continue;
    tabs.push({
      id: t.id,
      title: typeof t.title === "string" ? t.title : "Query",
      index: typeof t.index === "string" ? t.index : "",
      text: typeof t.text === "string" ? t.text : "",
    });
  }
  if (tabs.length === 0) return null;
  const activeTabId =
    typeof ws.activeTabId === "string" &&
    tabs.some((t) => t.id === ws.activeTabId)
      ? ws.activeTabId
      : tabs[0].id;
  return { tabs, activeTabId };
}

export function loadWorkspace(connectionId: string): StoredQueryWorkspace | null {
  return sanitize(readAll()[connectionId]);
}

export function saveWorkspace(
  connectionId: string,
  workspace: StoredQueryWorkspace,
): void {
  const map = readAll();
  map[connectionId] = workspace;
  writeAll(map);
}

export function removeWorkspace(connectionId: string): void {
  const map = readAll();
  if (!(connectionId in map)) return;
  delete map[connectionId];
  writeAll(map);
}
