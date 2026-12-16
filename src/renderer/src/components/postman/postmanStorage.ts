import type {
  HttpRequestDef,
  HttpResponseData,
  PostmanEnvironment,
} from "../../../../shared/postman";
import {
  isPostmanEnvironment,
  isPostmanKeyValue,
} from "../../../../shared/postman";

export type { PostmanEnvironment } from "../../../../shared/postman";

export interface PostmanCookie {
  id: string;
  domain: string;
  path: string;
  name: string;
  value: string;
  secure: boolean;
  httpOnly: boolean;
  expiresAt: number | null;
  sameSite?: "strict" | "lax" | "none";
}

export interface PostmanHistoryEntry {
  id: string;
  at: number;
  name: string;
  request: HttpRequestDef;
  response: HttpResponseData | null;
  error: string | null;
}

const ENVIRONMENTS_KEY = "postman.environments";
const ACTIVE_ENVIRONMENT_KEY = "postman.activeEnvironment";
const COOKIES_KEY = "postman.cookies";
const HISTORY_KEY = "postman.history";
const LAYOUT_KEY = "postman.layout";
const TREE_STATE_KEY = "postman.treeState";
const MAX_HISTORY = 100;

export interface PostmanLayout {
  sidebarWidth?: number;
  requestPct?: number;
}

function newId(prefix: string): string {
  try {
    return `${prefix}_${crypto.randomUUID()}`;
  } catch {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is optional for short-lived browser state.
  }
}

function loadLegacyEnvironmentList(): PostmanEnvironment[] {
  const value = readJson<unknown>(ENVIRONMENTS_KEY, []);
  if (!Array.isArray(value)) return [];
  return value.filter(isPostmanEnvironment).map((environment) => ({
    id: environment.id,
    name: environment.name,
    variables: environment.variables.filter(isPostmanKeyValue),
  }));
}

/**
 * Read environments that older builds kept in localStorage. Used only for a
 * one-time migration into the file-backed store.
 */
export function loadLegacyEnvironments(): PostmanEnvironment[] {
  return loadLegacyEnvironmentList();
}

export function loadLegacyActiveEnvironmentId(): string | null {
  return readJson<string | null>(ACTIVE_ENVIRONMENT_KEY, null);
}

/** Drop the legacy localStorage copies once they have been migrated. */
export function clearLegacyEnvironmentState(): void {
  try {
    localStorage.removeItem(ENVIRONMENTS_KEY);
    localStorage.removeItem(ACTIVE_ENVIRONMENT_KEY);
  } catch {
    // Best-effort cleanup; the file-backed store is now the source of truth.
  }
}

export function createEnvironment(name: string): PostmanEnvironment {
  return { id: newId("env"), name, variables: [] };
}

export function loadCookies(): PostmanCookie[] {
  const value = readJson<unknown>(COOKIES_KEY, []);
  if (!Array.isArray(value)) return [];
  const now = Date.now();
  return (value as PostmanCookie[]).filter(
    (cookie) =>
      typeof cookie?.id === "string" &&
      typeof cookie?.domain === "string" &&
      typeof cookie?.name === "string" &&
      (cookie.expiresAt === null || cookie.expiresAt > now),
  );
}

export function saveCookies(cookies: PostmanCookie[]): void {
  writeJson(COOKIES_KEY, cookies);
}

export function loadHistory(): PostmanHistoryEntry[] {
  const value = readJson<unknown>(HISTORY_KEY, []);
  return Array.isArray(value)
    ? (value as PostmanHistoryEntry[]).slice(0, MAX_HISTORY)
    : [];
}

export function pushHistory(
  entry: Omit<PostmanHistoryEntry, "id" | "at">,
): PostmanHistoryEntry[] {
  const list = loadHistory();
  const last = list[0];
  if (
    last &&
    JSON.stringify(last.request) === JSON.stringify(entry.request) &&
    last.error === entry.error &&
    last.response?.status === entry.response?.status
  ) {
    return list;
  }
  const next = [
    { ...entry, id: newId("history"), at: Date.now() },
    ...list,
  ].slice(0, MAX_HISTORY);
  writeJson(HISTORY_KEY, next);
  return next;
}

export function removeHistoryEntry(id: string): PostmanHistoryEntry[] {
  const next = loadHistory().filter((entry) => entry.id !== id);
  writeJson(HISTORY_KEY, next);
  return next;
}

export function clearHistory(): void {
  writeJson(HISTORY_KEY, []);
}

export function loadLayout(): PostmanLayout {
  const value = readJson<unknown>(LAYOUT_KEY, null);
  if (value === null || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const layout: PostmanLayout = {};
  if (
    typeof raw.sidebarWidth === "number" &&
    Number.isFinite(raw.sidebarWidth)
  ) {
    layout.sidebarWidth = raw.sidebarWidth;
  }
  if (typeof raw.requestPct === "number" && Number.isFinite(raw.requestPct)) {
    layout.requestPct = raw.requestPct;
  }
  return layout;
}

export function saveLayout(layout: PostmanLayout): void {
  writeJson(LAYOUT_KEY, layout);
}

export interface PostmanTreeState {
  /** Folder ids that were expanded the last time the workspace was open. */
  expandedFolders?: string[];
  /** Collection ids that were collapsed the last time the workspace was open. */
  collapsedCollections?: string[];
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

export function loadTreeState(): PostmanTreeState {
  const value = readJson<unknown>(TREE_STATE_KEY, null);
  if (value === null || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  return {
    expandedFolders: stringArray(raw.expandedFolders),
    collapsedCollections: stringArray(raw.collapsedCollections),
  };
}

export function saveTreeState(state: PostmanTreeState): void {
  writeJson(TREE_STATE_KEY, state);
}
