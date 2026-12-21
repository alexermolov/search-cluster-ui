import type {
  CollectionFolder,
  CollectionNode,
  HttpAuth,
  HttpKeyValue,
  HttpRequestDef,
  HttpRequestSettings,
  PendingRequestRef,
  PostmanCollection,
  MockResponseExample,
} from "../../../../shared/postman";
import {
  DEFAULT_HTTP_TIMEOUT_MS,
  formatUnresolvedVariables,
  makeKeyValue,
} from "../../../../shared/postman";
import type { ContainerEditorValue } from "./CollectionSettingsDialog";

export const LAST_SELECTION_KEY = "postman.lastSelection";
export const SAVE_DEBOUNCE_MS = 500;
export const DEFAULT_SIDEBAR_WIDTH = 264;
export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 640;
export const DEFAULT_REQUEST_PCT = 55;
export const MIN_REQUEST_PCT = 20;
export const MAX_REQUEST_PCT = 80;

export function clampSidebarWidth(width: number): number {
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
}

export function clampRequestPct(pct: number): number {
  return Math.min(MAX_REQUEST_PCT, Math.max(MIN_REQUEST_PCT, pct));
}

export interface PromptState {
  title: string;
  label: string;
  initialValue: string;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
}

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function readLastSelection(): PendingRequestRef | null {
  try {
    const raw = localStorage.getItem(LAST_SELECTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingRequestRef>;
    if (
      typeof parsed.collectionId === "string" &&
      typeof parsed.requestId === "string"
    ) {
      return {
        collectionId: parsed.collectionId,
        requestId: parsed.requestId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeLastSelection(selection: PendingRequestRef | null): void {
  try {
    if (selection) {
      localStorage.setItem(LAST_SELECTION_KEY, JSON.stringify(selection));
    } else {
      localStorage.removeItem(LAST_SELECTION_KEY);
    }
  } catch {
    // Private mode etc. — selection just won't persist.
  }
}

export function collectFolderIds(nodes: CollectionNode[], result: string[]): void {
  for (const node of nodes) {
    if (node.kind === "folder") {
      result.push(node.id);
      collectFolderIds(node.items, result);
    }
  }
}

export function allFolderIds(collections: PostmanCollection[]): string[] {
  const ids: string[] = [];
  for (const collection of collections) collectFolderIds(collection.items, ids);
  return ids;
}

export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]+/g, "_")
    .trim()
    .slice(0, 80);
  return cleaned === "" ? "request" : cleaned;
}

/** Append a note about variables that stayed unexpanded in an exported cURL. */
export function unresolvedNote(unresolved: string[]): string {
  if (unresolved.length === 0) return "";
  return ` (unresolved: ${formatUnresolvedVariables(unresolved)})`;
}

/** Suggest an unused `Example N` name for a new mock response example. */
export function nextMockExampleName(
  examples: MockResponseExample[],
): string {
  const names = new Set(examples.map((example) => example.name));
  let index = examples.length + 1;
  while (names.has(`Example ${index}`)) index += 1;
  return `Example ${index}`;
}

export function variablesToRecord(items: HttpKeyValue[]): Record<string, string> {
  const result: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const item of items) {
    const key = item.key.trim();
    if (item.enabled && key) result[key] = item.value;
  }
  return result;
}

/**
 * Apply the result of a request script back onto the live variable list.
 *
 * The script received a `before` snapshot and returned an `after` record. Only
 * keys the script actually changed/added/removed are written, so concurrent
 * user edits made while the request was in flight are preserved instead of
 * being overwritten by a stale snapshot.
 */
export function applyScriptVariables(
  current: HttpKeyValue[],
  before: Record<string, string>,
  after: Record<string, string>,
): HttpKeyValue[] {
  const result = [...current];

  for (const [rawKey, value] of Object.entries(after)) {
    const key = rawKey.trim();
    if (key === "") continue;
    if (before[rawKey] === value) continue;
    const index = result.findIndex(
      (item) => item.enabled && item.key.trim() === key,
    );
    if (index === -1) {
      result.push(makeKeyValue(key, value));
    } else {
      result[index] = { ...result[index], value };
    }
  }

  for (const rawKey of Object.keys(before)) {
    if (Object.prototype.hasOwnProperty.call(after, rawKey)) continue;
    const key = rawKey.trim();
    if (key === "") continue;
    for (let index = result.length - 1; index >= 0; index -= 1) {
      const item = result[index];
      if (item.enabled && item.key.trim() === key) result.splice(index, 1);
    }
  }

  return result;
}

/** Enabled keys that appear more than once (case-sensitive, trimmed). */
export function duplicateVariableKeys(items: HttpKeyValue[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const item of items) {
    if (!item.enabled) continue;
    const key = item.key.trim();
    if (key === "") continue;
    if (seen.has(key)) duplicates.add(key);
    else seen.add(key);
  }
  return duplicates;
}

export function variablesEqual(
  left: HttpKeyValue[],
  right: HttpKeyValue[],
): boolean {
  return (
    left.length === right.length &&
    left.every((item, index) => {
      const other = right[index];
      return (
        item.id === other.id &&
        item.key === other.key &&
        item.value === other.value &&
        item.enabled === other.enabled
      );
    })
  );
}

export function joinScripts(scripts: Array<string | undefined>): string {
  return scripts.filter((script) => script?.trim()).join("\n\n");
}

export function defaultSettings(): HttpRequestSettings {
  return { verifyTls: false, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS };
}

export function inheritedAuthFor(
  collection: PostmanCollection | null,
  folders: CollectionFolder[],
): HttpAuth {
  let auth: HttpAuth = collection?.auth ?? { mode: "none" };
  for (const folder of folders) {
    if (folder.auth && folder.auth.mode !== "inherit") auth = folder.auth;
  }
  return auth;
}

export function inheritedSettingsFor(
  collection: PostmanCollection | null,
  folders: CollectionFolder[],
): HttpRequestSettings {
  let settings = collection?.settings ?? defaultSettings();
  for (const folder of folders) {
    if (folder.settings) settings = folder.settings;
  }
  return settings;
}

export function requestWithContainerSettings(
  request: HttpRequestDef,
  collection: PostmanCollection | null,
  folders: CollectionFolder[],
): HttpRequestDef {
  const requestSettings = request.settings ?? defaultSettings();
  return {
    ...request,
    auth:
      request.auth.mode === "inherit"
        ? inheritedAuthFor(collection, folders)
        : request.auth,
    settings: request.inheritSettings
      ? inheritedSettingsFor(collection, folders)
      : requestSettings,
  };
}

export function containerEditorValue(
  container: PostmanCollection | CollectionFolder,
  isCollection: boolean,
): ContainerEditorValue {
  return {
    name: container.name,
    description: container.description,
    variables: container.variables ?? [],
    auth: container.auth ?? {
      mode: isCollection ? "none" : "inherit",
    },
    settings: container.settings ?? defaultSettings(),
    preRequestScript: container.preRequestScript ?? "",
    postResponseScript: container.postResponseScript ?? "",
  };
}
