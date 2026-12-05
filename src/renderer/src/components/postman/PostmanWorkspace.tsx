import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CollectionNode,
  CollectionFolder,
  HttpKeyValue,
  HttpRequestDef,
  HttpResponseData,
  HttpRequestSettings,
  PendingRequestRef,
  PostmanCollection,
  HttpAuth,
} from "../../../../shared/postman";
import {
  buildUrl,
  createPostmanCollection,
  duplicateNode,
  findParentFolders,
  findNode,
  findRequestInCollections,
  findRequestItem,
  flattenRequests,
  formatUnresolvedVariables,
  insertNode,
  makeFolder,
  makeKeyValue,
  makeRequestItem,
  mapRequestItem,
  moveNode,
  moveNodeBetweenTrees,
  subtreeContainsId,
  removeNode,
  renameNode,
  resolveRequestVariables,
} from "../../../../shared/postman";
import { toCurl, type CurlFormat } from "../../../../shared/curl";
import {
  codeLanguageOption,
  generateCode,
  type CodeLanguage,
} from "../../../../shared/codegen";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { ConfirmDialog } from "../ConfirmDialog";
import { ResizeHandle } from "../ResizeHandle";
import { CollectionTree } from "./CollectionTree";
import {
  CollectionSettingsDialog,
  type ContainerEditorValue,
} from "./CollectionSettingsDialog";
import { CookiesDialog } from "./CookiesDialog";
import { CurlDialog } from "./CurlDialog";
import { EnvironmentsDialog } from "./EnvironmentsDialog";
import { HistoryDialog } from "./HistoryDialog";
import { PromptDialog } from "./PromptDialog";
import { RequestEditor } from "./RequestEditor";
import {
  runRequestScript,
  type ScriptTestResult,
} from "./requestScripts";
import { ResponsePanel } from "./ResponsePanel";
import { VariablesDialog } from "./VariablesDialog";
import {
  clearHistory,
  loadActiveEnvironmentId,
  loadCookies,
  loadEnvironments,
  loadHistory,
  loadLayout,
  pushHistory,
  removeHistoryEntry,
  saveActiveEnvironmentId,
  saveCookies,
  saveEnvironments,
  saveLayout,
  type PostmanCookie,
  type PostmanEnvironment,
  type PostmanHistoryEntry,
} from "./postmanStorage";
import { DEFAULT_HTTP_TIMEOUT_MS } from "../../../../shared/postman";

const LAST_SELECTION_KEY = "postman.lastSelection";
const SAVE_DEBOUNCE_MS = 500;
const DEFAULT_SIDEBAR_WIDTH = 264;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 640;
const DEFAULT_REQUEST_PCT = 55;
const MIN_REQUEST_PCT = 20;
const MAX_REQUEST_PCT = 80;

function clampSidebarWidth(width: number): number {
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
}

function clampRequestPct(pct: number): number {
  return Math.min(MAX_REQUEST_PCT, Math.max(MIN_REQUEST_PCT, pct));
}

interface PromptState {
  title: string;
  label: string;
  initialValue: string;
  confirmLabel?: string;
  onConfirm: (value: string) => void;
}

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

function readLastSelection(): PendingRequestRef | null {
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

function writeLastSelection(selection: PendingRequestRef | null): void {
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

function collectFolderIds(nodes: CollectionNode[], result: string[]): void {
  for (const node of nodes) {
    if (node.kind === "folder") {
      result.push(node.id);
      collectFolderIds(node.items, result);
    }
  }
}

function allFolderIds(collections: PostmanCollection[]): string[] {
  const ids: string[] = [];
  for (const collection of collections) collectFolderIds(collection.items, ids);
  return ids;
}

function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]+/g, "_")
    .trim()
    .slice(0, 80);
  return cleaned === "" ? "request" : cleaned;
}

/** Append a note about variables that stayed unexpanded in an exported cURL. */
function unresolvedNote(unresolved: string[]): string {
  if (unresolved.length === 0) return "";
  return ` (unresolved: ${formatUnresolvedVariables(unresolved)})`;
}

function variablesToRecord(items: HttpKeyValue[]): Record<string, string> {
  const result: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const item of items) {
    if (item.enabled && item.key) result[item.key] = item.value;
  }
  return result;
}

function recordToVariables(
  current: HttpKeyValue[],
  next: Record<string, string>,
): HttpKeyValue[] {
  const original = variablesToRecord(current);
  const result = current.flatMap((item) => {
    if (!item.enabled) return [item];
    if (!Object.prototype.hasOwnProperty.call(next, item.key)) return [];
    if (next[item.key] === item.value) return [item];
    return [{ ...item, value: next[item.key] }];
  });
  for (const [key, value] of Object.entries(next)) {
    if (!Object.prototype.hasOwnProperty.call(original, key)) {
      result.push(makeKeyValue(key, value));
    }
  }
  return result;
}

function variablesEqual(left: HttpKeyValue[], right: HttpKeyValue[]): boolean {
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

function joinScripts(scripts: Array<string | undefined>): string {
  return scripts.filter((script) => script?.trim()).join("\n\n");
}

function defaultSettings() {
  return { verifyTls: true, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS };
}

function inheritedAuthFor(
  collection: PostmanCollection | null,
  folders: CollectionFolder[],
): HttpAuth {
  let auth: HttpAuth = collection?.auth ?? { mode: "none" };
  for (const folder of folders) {
    if (folder.auth && folder.auth.mode !== "inherit") auth = folder.auth;
  }
  return auth;
}

function inheritedSettingsFor(
  collection: PostmanCollection | null,
  folders: CollectionFolder[],
): HttpRequestSettings {
  let settings = collection?.settings ?? defaultSettings();
  for (const folder of folders) {
    if (folder.settings) settings = folder.settings;
  }
  return settings;
}

function requestWithContainerSettings(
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

function containerEditorValue(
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

function cookieDomainMatches(domain: string, hostname: string): boolean {
  const normalizedDomain = domain.toLowerCase().replace(/^\./, "");
  const normalizedHost = hostname.toLowerCase().replace(/\.$/, "");
  return (
    normalizedHost === normalizedDomain ||
    normalizedHost.endsWith(`.${normalizedDomain}`)
  );
}

function cookiePathMatches(cookiePath: string, requestPath: string): boolean {
  if (!cookiePath.startsWith("/")) return false;
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  if (cookiePath.endsWith("/")) return true;
  return requestPath[cookiePath.length] === "/";
}

function getRequestCookies(url: string, cookies: PostmanCookie[]): string {
  try {
    const parsed = new URL(url);
    return cookies
      .filter((cookie) => {
        if (cookie.expiresAt !== null && cookie.expiresAt <= Date.now()) {
          return false;
        }
        if (cookie.secure && parsed.protocol !== "https:") return false;
        return (
          cookieDomainMatches(cookie.domain, parsed.hostname) &&
          cookiePathMatches(cookie.path || "/", parsed.pathname || "/")
        );
      })
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join("; ");
  } catch {
    return "";
  }
}

function parseSetCookieHeaders(
  headers: HttpResponseData["headers"],
  requestUrl: string,
  existing: PostmanCookie[],
): PostmanCookie[] {
  let hostname = "";
  try {
    hostname = new URL(requestUrl).hostname;
  } catch {
    return existing;
  }
  let next = existing.filter(
    (cookie) => cookie.expiresAt === null || cookie.expiresAt > Date.now(),
  );

  for (const header of headers) {
    if (header.key.toLowerCase() !== "set-cookie") continue;
    const parts = header.value.split(";").map((part) => part.trim());
    const separator = parts[0]?.indexOf("=") ?? -1;
    if (separator <= 0) continue;
    const name = parts[0].slice(0, separator).trim();
    const value = parts[0].slice(separator + 1).trim();
    let domain = hostname;
    let path = "/";
    let expiresAt: number | null = null;
    let secure = false;
    let httpOnly = false;
    let sameSite: PostmanCookie["sameSite"];

    for (const attribute of parts.slice(1)) {
      const equal = attribute.indexOf("=");
      const key = (equal >= 0 ? attribute.slice(0, equal) : attribute)
        .trim()
        .toLowerCase();
      const attributeValue =
        equal >= 0 ? attribute.slice(equal + 1).trim() : "";
      if (key === "domain") domain = attributeValue.replace(/^\./, "");
      if (key === "path" && attributeValue) path = attributeValue;
      if (key === "expires") {
        const timestamp = Date.parse(attributeValue);
        if (Number.isFinite(timestamp)) expiresAt = timestamp;
      }
      if (key === "max-age") {
        const seconds = Number(attributeValue);
        if (Number.isFinite(seconds)) {
          expiresAt =
            seconds <= 0 ? 0 : Date.now() + Math.max(0, seconds) * 1000;
        }
      }
      if (key === "secure") secure = true;
      if (key === "httponly") httpOnly = true;
      if (key === "samesite") {
        const normalized = attributeValue.toLowerCase();
        if (normalized === "strict" || normalized === "lax") {
          sameSite = normalized;
        } else if (normalized === "none") {
          sameSite = "none";
        }
      }
    }

    if (expiresAt !== null && expiresAt <= Date.now()) {
      next = next.filter(
        (cookie) =>
          !(
            cookie.domain === domain &&
            cookie.path === path &&
            cookie.name === name
          ),
      );
      continue;
    }

    const cookie: PostmanCookie = {
      id: `cookie_${domain}_${path}_${name}`,
      domain,
      path,
      name,
      value,
      secure,
      httpOnly,
      expiresAt,
      sameSite,
    };
    next = [
      ...next.filter(
        (entry) =>
          !(
            entry.domain === domain &&
            entry.path === path &&
            entry.name === name
          ),
      ),
      cookie,
    ];
  }
  return next;
}

export function PostmanWorkspace({ onClose }: { onClose: () => void }) {
  const [collections, setCollections] = useState<PostmanCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(
    null,
  );
  const [selected, setSelected] = useState<PendingRequestRef | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [response, setResponse] = useState<HttpResponseData | null>(null);
  const [sentRequest, setSentRequest] = useState<HttpRequestDef | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [testSummary, setTestSummary] = useState<{
    text: string;
    failed: boolean;
  } | null>(null);
  const [scriptTests, setScriptTests] = useState<ScriptTestResult[]>([]);
  const [consoleOutput, setConsoleOutput] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [curlOpen, setCurlOpen] = useState(false);
  const [curlFormat, setCurlFormat] = useState<CurlFormat>("windows");
  const [variablesOpen, setVariablesOpen] = useState(false);
  const [environmentsOpen, setEnvironmentsOpen] = useState(false);
  const [cookiesOpen, setCookiesOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [containerEditor, setContainerEditor] = useState<{
    collectionId: string;
    nodeId: string | null;
  } | null>(null);
  const [environments, setEnvironments] = useState<PostmanEnvironment[]>(() =>
    loadEnvironments(),
  );
  const [activeEnvironmentId, setActiveEnvironmentId] = useState<string | null>(
    () => loadActiveEnvironmentId(),
  );
  const [cookies, setCookies] = useState<PostmanCookie[]>(() => loadCookies());
  const [history, setHistory] = useState<PostmanHistoryEntry[]>(() =>
    loadHistory(),
  );
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    clampSidebarWidth(loadLayout().sidebarWidth ?? DEFAULT_SIDEBAR_WIDTH),
  );
  const [requestPct, setRequestPct] = useState(() =>
    clampRequestPct(loadLayout().requestPct ?? DEFAULT_REQUEST_PCT),
  );
  const layoutRef = useRef({ sidebarWidth, requestPct });

  layoutRef.current = { sidebarWidth, requestPct };

  const postmanMainRef = useRef<HTMLDivElement>(null);

  const [globals, setGlobals] = useState<HttpKeyValue[]>([]);
  const collectionsRef = useRef<PostmanCollection[]>([]);
  const selectedRef = useRef<PendingRequestRef | null>(null);
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const dirtyCollections = useRef(new Set<string>());
  const activeSendId = useRef<string | null>(null);
  const sendCounter = useRef(0);
  const globalsRef = useRef<HttpKeyValue[]>([]);
  const globalsDirty = useRef(false);
  const globalsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  globalsRef.current = globals;

  selectedRef.current = selected;

  const activeCollection =
    activeCollectionId !== null
      ? collections.find((collection) => collection.id === activeCollectionId) ??
        null
      : null;
  const selectedCollection =
    selected !== null
      ? collections.find(
          (collection) => collection.id === selected.collectionId,
        ) ?? null
      : null;
  const selectedItem =
    selected !== null && selectedCollection !== null
      ? findRequestItem(selectedCollection.items, selected.requestId)
      : null;

  const variableCollection = selectedCollection ?? activeCollection;
  const selectedFolderPath =
    selectedItem !== null && selectedCollection !== null
      ? findParentFolders(selectedCollection.items, selectedItem.id) ?? []
      : [];
  const inheritedRequestAuth = inheritedAuthFor(
    selectedCollection,
    selectedFolderPath,
  );
  const inheritedRequestSettings = inheritedSettingsFor(
    selectedCollection,
    selectedFolderPath,
  );
  const activeEnvironment =
    environments.find(
      (environment) => environment.id === activeEnvironmentId,
    ) ?? null;
  const variableScope = {
    globals,
    environment: activeEnvironment?.variables ?? [],
    collection: variableCollection?.variables ?? [],
    folders: selectedFolderPath.map((folder) => folder.variables ?? []),
  };

  /**************************************************************************
   * Persistence
   **************************************************************************/

  function commit(next: PostmanCollection[]): void {
    collectionsRef.current = next;
    setCollections(next);
  }

  async function flushCollection(id: string): Promise<void> {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === id,
    );
    dirtyCollections.current.delete(id);
    if (!collection) return;
    try {
      await api.savePostmanCollection(collection);
    } catch (error) {
      addToast(
        `Failed to save "${collection.name}": ${errorMessage(error)}`,
        "error",
      );
    }
  }

  function schedulePersist(id: string): void {
    dirtyCollections.current.add(id);
    const existing = saveTimers.current.get(id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      saveTimers.current.delete(id);
      void flushCollection(id);
    }, SAVE_DEBOUNCE_MS);
    saveTimers.current.set(id, timer);
  }

  function replaceCollection(updated: PostmanCollection): void {
    commit(
      collectionsRef.current.map((collection) =>
        collection.id === updated.id ? updated : collection,
      ),
    );
    schedulePersist(updated.id);
  }

  function flushGlobals(): void {
    if (!globalsDirty.current) return;
    globalsDirty.current = false;
    void api.savePostmanGlobals(globalsRef.current).catch((error) => {
      addToast(
        `Failed to save global variables: ${errorMessage(error)}`,
        "error",
      );
    });
  }

  function updateGlobals(next: HttpKeyValue[]): void {
    globalsRef.current = next;
    globalsDirty.current = true;
    setGlobals(next);
    if (globalsSaveTimer.current) clearTimeout(globalsSaveTimer.current);
    globalsSaveTimer.current = setTimeout(() => {
      globalsSaveTimer.current = null;
      flushGlobals();
    }, SAVE_DEBOUNCE_MS);
  }

  function updateCollectionVariables(
    collectionId: string,
    items: HttpKeyValue[],
  ): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    replaceCollection({
      ...collection,
      variables: items,
      updatedAt: Date.now(),
    });
  }

  function updateEnvironmentVariables(
    environmentId: string | null,
    items: HttpKeyValue[],
  ): void {
    if (environmentId === null) return;
    const next = environments.map((environment) =>
      environment.id === environmentId
        ? { ...environment, variables: items }
        : environment,
    );
    setEnvironments(next);
    saveEnvironments(next);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await api.listPostmanCollections();
        if (cancelled) return;
        collectionsRef.current = list;
        setCollections(list);
        setExpanded((previous) => {
          const next = new Set(previous);
          for (const id of allFolderIds(list)) next.add(id);
          return next;
        });

        const last = readLastSelection();
        const restored = last
          ? findRequestInCollections(list, last.requestId)
          : null;
        if (restored) {
          setActiveCollectionId(restored.collection.id);
          setSelected({
            collectionId: restored.collection.id,
            requestId: restored.item.id,
          });
        } else if (list.length > 0) {
          setActiveCollectionId(list[0].id);
          const first = flattenRequests(list[0].items)[0];
          if (first) {
            setSelected({ collectionId: list[0].id, requestId: first.id });
          }
        }
      } catch (error) {
        addToast(
          `Failed to load Postman collections: ${errorMessage(error)}`,
          "error",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await api.getPostmanGlobals();
        if (!cancelled) {
          globalsRef.current = list;
          setGlobals(list);
        }
      } catch (error) {
        addToast(
          `Failed to load global variables: ${errorMessage(error)}`,
          "error",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist any debounced edits when the mode is closed.
  useEffect(() => {
    const timers = saveTimers.current;
    const dirty = dirtyCollections.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      for (const id of dirty) {
        const collection = collectionsRef.current.find(
          (candidate) => candidate.id === id,
        );
        if (collection) {
          void api.savePostmanCollection(collection).catch(() => undefined);
        }
      }
      dirty.clear();
      if (globalsSaveTimer.current) clearTimeout(globalsSaveTimer.current);
      globalsSaveTimer.current = null;
      flushGlobals();
    };
  }, []);

  /**************************************************************************
   * Selection helpers
   **************************************************************************/

  function cancelSend(): void {
    const id = activeSendId.current;
    if (id !== null) {
      api.cancelRequest(id);
      activeSendId.current = null;
      setSending(false);
    }
  }

  function clearSelection(): void {
    cancelSend();
    setSelected(null);
    setResponse(null);
    setSentRequest(null);
    setSendError(null);
    setTestSummary(null);
    setScriptTests([]);
    setConsoleOutput([]);
    writeLastSelection(null);
  }

  function selectRequest(collectionId: string, requestId: string): void {
    cancelSend();
    setActiveCollectionId(collectionId);
    setSelected({ collectionId, requestId });
    setResponse(null);
    setSentRequest(null);
    setSendError(null);
    setTestSummary(null);
    setScriptTests([]);
    setConsoleOutput([]);
    writeLastSelection({ collectionId, requestId });
  }

  function selectCollection(collectionId: string): void {
    setActiveCollectionId(collectionId);
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    const stillValid =
      selected !== null &&
      selected.collectionId === collectionId &&
      collection !== undefined &&
      findRequestItem(collection.items, selected.requestId) !== null;
    if (stillValid) return;
    const first = collection ? flattenRequests(collection.items)[0] : null;
    if (first) selectRequest(collectionId, first.id);
    else clearSelection();
  }

  function toggleFolder(folderId: string): void {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  /**************************************************************************
   * Editing
   **************************************************************************/

  function updateSelectedRequest(
    updater: (request: HttpRequestDef) => HttpRequestDef,
  ): void {
    if (selected === null) return;
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === selected.collectionId,
    );
    if (!collection) return;
    const existing = findRequestItem(collection.items, selected.requestId);
    if (!existing) return;
    const updatedItem = {
      ...existing,
      request: updater(existing.request),
    };
    replaceCollection({
      ...collection,
      items: mapRequestItem(
        collection.items,
        selected.requestId,
        () => updatedItem,
      ),
      updatedAt: Date.now(),
    });
  }

  function patchRequest(patch: Partial<HttpRequestDef>): void {
    updateSelectedRequest((request) => ({ ...request, ...patch }));
  }

  function ensureActiveCollection(): PostmanCollection {
    const existing =
      collectionsRef.current.find(
        (collection) => collection.id === activeCollectionId,
      ) ?? collectionsRef.current[0];
    if (existing) return existing;
    const created = createPostmanCollection("My Collection");
    commit([...collectionsRef.current, created]);
    setActiveCollectionId(created.id);
    schedulePersist(created.id);
    return created;
  }

  function addRequest(
    collectionId: string,
    parentId: string | null,
  ): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    const item = makeRequestItem("New Request");
    replaceCollection({
      ...collection,
      items: insertNode(collection.items, parentId, item),
      updatedAt: Date.now(),
    });
    if (parentId !== null) {
      setExpanded((previous) => new Set(previous).add(parentId));
    }
    selectRequest(collectionId, item.id);
  }

  function addFolder(collectionId: string, parentId: string | null): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    const folder = makeFolder("New Folder");
    replaceCollection({
      ...collection,
      items: insertNode(collection.items, parentId, folder),
      updatedAt: Date.now(),
    });
    setExpanded((previous) => {
      const next = new Set(previous);
      next.add(folder.id);
      if (parentId !== null) next.add(parentId);
      return next;
    });
  }

  function newRequest(): void {
    const collection = ensureActiveCollection();
    addRequest(collection.id, null);
  }

  function newCollection(): void {
    setPrompt({
      title: "New collection",
      label: "Collection name",
      initialValue: "Untitled Collection",
      confirmLabel: "Create",
      onConfirm: (name) => {
        const collection = createPostmanCollection(name);
        commit([...collectionsRef.current, collection]);
        setActiveCollectionId(collection.id);
        schedulePersist(collection.id);
        addToast(`Collection "${name}" created`);
      },
    });
  }

  function promptRenameCollection(collectionId: string): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    setPrompt({
      title: "Rename collection",
      label: "Collection name",
      initialValue: collection.name,
      onConfirm: (name) => {
        replaceCollection({
          ...collection,
          name,
          updatedAt: Date.now(),
        });
      },
    });
  }

  function editContainer(collectionId: string, nodeId: string | null): void {
    setContainerEditor({ collectionId, nodeId });
  }

  function saveContainer(
    editor: NonNullable<typeof containerEditor>,
    value: ContainerEditorValue,
  ): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === editor.collectionId,
    );
    if (!collection) return;
    if (editor.nodeId === null) {
      replaceCollection({
        ...collection,
        ...value,
        updatedAt: Date.now(),
      });
    } else {
      function updateFolder(nodes: CollectionNode[]): CollectionNode[] {
        return nodes.map((node) => {
          if (node.kind !== "folder") return node;
          if (node.id === editor.nodeId) {
            return { ...node, ...value };
          }
          return { ...node, items: updateFolder(node.items) };
        });
      }
      replaceCollection({
        ...collection,
        items: updateFolder(collection.items),
        updatedAt: Date.now(),
      });
    }
    setContainerEditor(null);
  }

  function duplicateNodeInCollection(collectionId: string, nodeId: string): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    const duplicated = duplicateNode(collection.items, nodeId);
    if (!duplicated) return;
    replaceCollection({
      ...collection,
      items: duplicated.nodes,
      updatedAt: Date.now(),
    });
    if (duplicated.duplicate.kind === "folder") {
      const ids: string[] = [];
      collectFolderIds([duplicated.duplicate], ids);
      setExpanded((previous) => new Set([...previous, ...ids]));
    } else {
      selectRequest(collectionId, duplicated.duplicate.id);
    }
  }

  function moveNodeInCollection(
    sourceCollectionId: string,
    nodeId: string,
    targetCollectionId: string,
    parentId: string | null,
    index: number,
  ): void {
    const sourceCollection = collectionsRef.current.find(
      (candidate) => candidate.id === sourceCollectionId,
    );
    const targetCollection = collectionsRef.current.find(
      (candidate) => candidate.id === targetCollectionId,
    );
    if (!sourceCollection || !targetCollection) return;
    if (sourceCollectionId === targetCollectionId) {
      const items = moveNode(sourceCollection.items, nodeId, parentId, index);
      if (!items) return;
      replaceCollection({
        ...sourceCollection,
        items,
        updatedAt: Date.now(),
      });
    } else {
      const moved = moveNodeBetweenTrees(
        sourceCollection.items,
        targetCollection.items,
        nodeId,
        parentId,
        index,
      );
      if (!moved) return;
      replaceCollection({
        ...sourceCollection,
        items: moved.sourceNodes,
        updatedAt: Date.now(),
      });
      replaceCollection({
        ...targetCollection,
        items: moved.targetNodes,
        updatedAt: Date.now(),
      });
      const sourceNode = findNode(sourceCollection.items, nodeId);
      if (
        selected?.collectionId === sourceCollectionId &&
        sourceNode &&
        subtreeContainsId(sourceNode, selected.requestId)
      ) {
        selectRequest(targetCollectionId, selected.requestId);
      }
    }
    if (parentId !== null) {
      setExpanded((previous) => new Set(previous).add(parentId));
    }
  }

  function promptRenameNode(collectionId: string, nodeId: string): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    const node = findNode(collection.items, nodeId);
    if (!node) return;
    setPrompt({
      title: node.kind === "folder" ? "Rename folder" : "Rename request",
      label: node.kind === "folder" ? "Folder name" : "Request name",
      initialValue: node.name,
      onConfirm: (name) => {
        replaceCollection({
          ...collection,
          items: renameNode(collection.items, nodeId, name),
          updatedAt: Date.now(),
        });
      },
    });
  }

  function promptRenameSelected(): void {
    if (selected === null || selectedItem === null) return;
    promptRenameNode(selected.collectionId, selectedItem.id);
  }

  function deleteNode(collectionId: string, nodeId: string): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    const node = findNode(collection.items, nodeId);
    if (!node) return;
    const what =
      node.kind === "folder" ? `folder "${node.name}"` : `request "${node.name}"`;
    setConfirm({
      title: "Delete",
      message: `Delete ${what}? This cannot be undone.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: () => {
        const updated: PostmanCollection = {
          ...collection,
          items: removeNode(collection.items, nodeId),
          updatedAt: Date.now(),
        };
        replaceCollection(updated);
        if (
          selected !== null &&
          selected.collectionId === collectionId &&
          findRequestItem(updated.items, selected.requestId) === null
        ) {
          clearSelection();
        }
      },
    });
  }

  function deleteCollection(collectionId: string): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    setConfirm({
      title: "Delete collection",
      message: `Delete "${collection.name}" and every request inside it? This cannot be undone.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: () => {
        const timer = saveTimers.current.get(collectionId);
        if (timer) clearTimeout(timer);
        saveTimers.current.delete(collectionId);
        dirtyCollections.current.delete(collectionId);

        const next = collectionsRef.current.filter(
          (candidate) => candidate.id !== collectionId,
        );
        commit(next);
        void api
          .deletePostmanCollection(collectionId)
          .catch((error) =>
            addToast(
              `Failed to delete collection: ${errorMessage(error)}`,
              "error",
            ),
          );

        if (selected !== null && selected.collectionId === collectionId) {
          clearSelection();
        }
        if (activeCollectionId === collectionId) {
          setActiveCollectionId(next[0]?.id ?? null);
        }
        addToast(`Collection "${collection.name}" deleted`);
      },
    });
  }

  /**************************************************************************
   * Import / export
   **************************************************************************/

  async function importCollections(): Promise<void> {
    try {
      const imported = await api.importPostmanCollections();
      if (imported.length === 0) return;
      commit([...collectionsRef.current, ...imported]);
      setExpanded((previous) => {
        const next = new Set(previous);
        for (const id of allFolderIds(imported)) next.add(id);
        return next;
      });
      const firstCollection = imported[0];
      setActiveCollectionId(firstCollection.id);
      const firstRequest = flattenRequests(firstCollection.items)[0];
      if (firstRequest) {
        selectRequest(firstCollection.id, firstRequest.id);
      }
      addToast(
        `Imported ${imported.length} collection${imported.length === 1 ? "" : "s"}`,
      );
    } catch (error) {
      addToast(`Import failed: ${errorMessage(error)}`, "error");
    }
  }

  async function exportCollection(collectionId: string): Promise<void> {
    try {
      const filePath = await api.exportPostmanCollection(collectionId);
      if (filePath) addToast(`Collection exported to ${filePath}`);
    } catch (error) {
      addToast(`Export failed: ${errorMessage(error)}`, "error");
    }
  }

  function importCurl(request: HttpRequestDef): void {
    if (selectedItem !== null) {
      updateSelectedRequest(() => request);
      setResponse(null);
      setSendError(null);
      addToast("cURL imported into the current request");
      return;
    }
    const collection = ensureActiveCollection();
    const item = makeRequestItem("Imported cURL", request);
    replaceCollection({
      ...collection,
      items: insertNode(collection.items, null, item),
      updatedAt: Date.now(),
    });
    selectRequest(collection.id, item.id);
    addToast("cURL imported as a new request");
  }

  async function copyCurl(format: CurlFormat): Promise<void> {
    if (selectedItem === null) return;
    try {
      const request = requestWithContainerSettings(
        selectedItem.request,
        selectedCollection,
        selectedFolderPath,
      );
      const resolved = resolveRequestVariables(
        request,
        variableScope,
        { dynamic: false },
      );
      await api.copyText(toCurl(resolved.request, format));
      addToast(
        `${format === "bash" ? "Linux/macOS" : "Windows"} cURL command copied to clipboard${unresolvedNote(resolved.unresolved)}`,
      );
    } catch (error) {
      addToast(errorMessage(error), "error");
    }
  }

  async function saveCurl(format: CurlFormat): Promise<void> {
    if (selectedItem === null) return;
    try {
      const request = requestWithContainerSettings(
        selectedItem.request,
        selectedCollection,
        selectedFolderPath,
      );
      const resolved = resolveRequestVariables(
        request,
        variableScope,
        { dynamic: false },
      );
      const filePath = await api.savePostmanCurl(
        `${safeFileName(selectedItem.name)}.curl.txt`,
        toCurl(resolved.request, format),
      );
      if (filePath)
        addToast(`cURL command saved to ${filePath}${unresolvedNote(resolved.unresolved)}`);
    } catch (error) {
      addToast(errorMessage(error), "error");
    }
  }

  async function copyCode(language: CodeLanguage): Promise<void> {
    if (selectedItem === null) return;
    try {
      const request = requestWithContainerSettings(
        selectedItem.request,
        selectedCollection,
        selectedFolderPath,
      );
      const resolved = resolveRequestVariables(
        request,
        variableScope,
        { dynamic: false },
      );
      await api.copyText(generateCode(resolved.request, language));
      addToast(
        `${codeLanguageOption(language).label} snippet copied to clipboard${unresolvedNote(resolved.unresolved)}`,
      );
    } catch (error) {
      addToast(errorMessage(error), "error");
    }
  }

  async function saveCode(language: CodeLanguage): Promise<void> {
    if (selectedItem === null) return;
    try {
      const request = requestWithContainerSettings(
        selectedItem.request,
        selectedCollection,
        selectedFolderPath,
      );
      const resolved = resolveRequestVariables(
        request,
        variableScope,
        { dynamic: false },
      );
      const filePath = await api.savePostmanCode(
        `${safeFileName(selectedItem.name)}${codeLanguageOption(language).extension}`,
        generateCode(resolved.request, language),
      );
      if (filePath)
        addToast(
          `Code snippet saved to ${filePath}${unresolvedNote(resolved.unresolved)}`,
        );
    } catch (error) {
      addToast(errorMessage(error), "error");
    }
  }

  /**************************************************************************
   * Sending
   **************************************************************************/

  async function send(): Promise<void> {
    const item = selectedItem;
    const selection = selected;
    if (item === null || selection === null || sending) return;

    const sendId = `postman-${++sendCounter.current}`;
    activeSendId.current = sendId;
    setSending(true);
    setSendError(null);
    setResponse(null);
    setSentRequest(null);
    setTestSummary(null);
    setScriptTests([]);
    setConsoleOutput([]);

    try {
      const currentCollection = collectionsRef.current.find(
        (collection) => collection.id === selection.collectionId,
      );
      if (!currentCollection) {
        throw new Error("Selected collection no longer exists");
      }

      const folderPath =
        findParentFolders(currentCollection.items, item.id) ?? [];
      const requestForExecution = requestWithContainerSettings(
        item.request,
        currentCollection,
        folderPath,
      );
      const folderVariables = folderPath.map((folder) => folder.variables ?? []);
      const folderVariableRecords = folderVariables.map(variablesToRecord);
      const collectionPreScript = joinScripts([
        currentCollection.preRequestScript,
        ...folderPath.map((folder) => folder.preRequestScript),
        item.request.preRequestScript,
      ]);
      const preScript = await runRequestScript(
        collectionPreScript,
        {
          request: requestForExecution,
          globals: variablesToRecord(globalsRef.current),
          environment: variablesToRecord(activeEnvironment?.variables ?? []),
          collection: variablesToRecord(currentCollection.variables),
          folders: folderVariableRecords,
          requestName: item.name,
          scriptType: "prerequest",
        },
      );
      if (activeSendId.current !== sendId) return;
      const preOutput = preScript.output;
      if (preOutput.length > 0) setConsoleOutput([...preOutput]);
      if (preScript.error) {
        throw new Error(`Pre-request script failed: ${preScript.error}`);
      }

      const nextGlobals = recordToVariables(globalsRef.current, preScript.globals);
      if (!variablesEqual(nextGlobals, globalsRef.current)) {
        updateGlobals(nextGlobals);
      }
      const nextEnvironmentVariables = recordToVariables(
        activeEnvironment?.variables ?? [],
        preScript.environment,
      );
      if (
        !variablesEqual(
          nextEnvironmentVariables,
          activeEnvironment?.variables ?? [],
        )
      ) {
        updateEnvironmentVariables(
          activeEnvironment?.id ?? null,
          nextEnvironmentVariables,
        );
      }
      const nextCollectionVariables = recordToVariables(
        currentCollection.variables,
        preScript.collection,
      );
      if (!variablesEqual(nextCollectionVariables, currentCollection.variables)) {
        updateCollectionVariables(
          selection.collectionId,
          nextCollectionVariables,
        );
      }

      const resolved = resolveRequestVariables(requestForExecution, {
        globals: nextGlobals,
        environment: nextEnvironmentVariables,
        collection: nextCollectionVariables,
        folders: folderVariables,
        local: Object.entries(preScript.variables).map(([key, value]) =>
          makeKeyValue(key, value),
        ),
      });
      if (resolved.unresolved.length > 0) {
        throw new Error(
          `Unresolved variable${resolved.unresolved.length === 1 ? "" : "s"}: ${formatUnresolvedVariables(
            resolved.unresolved,
          )}`,
        );
      }

      const cookieHeader = getRequestCookies(
        buildUrl(resolved.request),
        cookies,
      );
      const requestWithCookies =
        cookieHeader === ""
          ? resolved.request
          : {
              ...resolved.request,
              headers: [
                ...resolved.request.headers.filter(
                  (header) =>
                    header.enabled &&
                    header.key.trim().toLowerCase() !== "cookie",
                ),
                makeKeyValue("Cookie", cookieHeader, true),
              ],
            };

      const result = await api.sendPostmanRequest(requestWithCookies, sendId);
      if (activeSendId.current !== sendId) return;
      if (selectedRef.current?.requestId !== selection.requestId) return;
      setSentRequest(requestWithCookies);
      setResponse(result);
      const nextCookies = parseSetCookieHeaders(
        result.headers,
        buildUrl(resolved.request),
        cookies,
      );
      if (nextCookies !== cookies) {
        setCookies(nextCookies);
        saveCookies(nextCookies);
      }
      setHistory(
        pushHistory({
          name: item.name,
          request: requestWithCookies,
          response: result,
          error: null,
        }),
      );

      const postScript = await runRequestScript(
        joinScripts([
          currentCollection.postResponseScript,
          ...folderPath.map((folder) => folder.postResponseScript),
          item.request.postResponseScript,
        ]),
        {
          request: requestWithCookies,
          globals: variablesToRecord(globalsRef.current),
          environment: variablesToRecord(nextEnvironmentVariables),
          collection: variablesToRecord(nextCollectionVariables),
          folders: folderVariableRecords,
          response: result,
          requestName: item.name,
          scriptType: "test",
        },
      );
      if (activeSendId.current !== sendId) return;
      setScriptTests(postScript.tests);
      if (postScript.output.length > 0) {
        setConsoleOutput([...preOutput, ...postScript.output]);
      }
      if (postScript.error) {
        throw new Error(`Post-response script failed: ${postScript.error}`);
      }
      const finalGlobals = recordToVariables(globalsRef.current, postScript.globals);
      if (!variablesEqual(finalGlobals, globalsRef.current)) {
        updateGlobals(finalGlobals);
      }
      const finalEnvironmentVariables = recordToVariables(
        nextEnvironmentVariables,
        postScript.environment,
      );
      if (!variablesEqual(finalEnvironmentVariables, nextEnvironmentVariables)) {
        updateEnvironmentVariables(
          activeEnvironment?.id ?? null,
          finalEnvironmentVariables,
        );
      }
      const finalCollectionVariables = recordToVariables(
        nextCollectionVariables,
        postScript.collection,
      );
      if (!variablesEqual(finalCollectionVariables, nextCollectionVariables)) {
        updateCollectionVariables(
          selection.collectionId,
          finalCollectionVariables,
        );
      }
      if (postScript.tests.length > 0) {
        const passed = postScript.tests.filter((test) => test.passed).length;
        const failed = postScript.tests.length - passed;
        const failureDetails = postScript.tests
          .filter((test) => !test.passed)
          .map((test) => `${test.name}: ${test.message ?? "failed"}`)
          .join("; ");
        setTestSummary({
          text: `Post-response tests: ${passed} passed, ${failed} failed${
            failureDetails ? ` — ${failureDetails}` : ""
          }`,
          failed: failed > 0,
        });
      }
    } catch (error) {
      if (activeSendId.current !== sendId) return;
      if (error instanceof Error && error.name === "AbortError") return;
      const message = errorMessage(error);
      setSendError(message);
      setHistory(
        pushHistory({
          name: item.name,
          request: item.request,
          response: null,
          error: message,
        }),
      );
    } finally {
      if (activeSendId.current === sendId) {
        activeSendId.current = null;
        setSending(false);
      }
    }
  }

  const sendRef = useRef(send);
  sendRef.current = send;
  const dialogOpenRef = useRef(false);
  dialogOpenRef.current =
    curlOpen ||
    variablesOpen ||
    environmentsOpen ||
    cookiesOpen ||
    historyOpen ||
    prompt !== null ||
    confirm !== null;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (dialogOpenRef.current) return;
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        void sendRef.current();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Persist panel sizes so the workspace reopens with the same layout.
  const layoutSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (layoutSaveTimer.current) clearTimeout(layoutSaveTimer.current);
    layoutSaveTimer.current = setTimeout(() => {
      layoutSaveTimer.current = null;
      saveLayout(layoutRef.current);
    }, SAVE_DEBOUNCE_MS);
  }, [sidebarWidth, requestPct]);

  useEffect(
    () => () => {
      if (!layoutSaveTimer.current) return;
      clearTimeout(layoutSaveTimer.current);
      layoutSaveTimer.current = null;
      saveLayout(layoutRef.current);
    },
    [],
  );

  /**************************************************************************
   * Render
   **************************************************************************/

  const resizeSidebar = useCallback((delta: number) => {
    setSidebarWidth((width) => clampSidebarWidth(width + delta));
  }, []);

  const resizeRequest = useCallback((delta: number) => {
    const height = postmanMainRef.current?.clientHeight ?? 0;
    if (height <= 0) return;
    setRequestPct((pct) =>
      clampRequestPct(pct + (delta / height) * 100),
    );
  }, []);

  return (
    <>
      <div className="app">
        <aside
          className="sidebar postman-sidebar"
          style={{ width: sidebarWidth }}
        >
          <div className="sidebar-header">
            <span className="logo">✦</span> Postman
            <span className="spacer" />
            <div className="postman-sidebar-actions">
              <button
                type="button"
                className="icon-btn"
                title="Global & collection variables"
                onClick={() => setVariablesOpen(true)}
              >
                {"{ }"}
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Environments"
                onClick={() => setEnvironmentsOpen(true)}
              >
                ENV
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Cookies"
                onClick={() => setCookiesOpen(true)}
              >
                Cookie
              </button>
              <button
                type="button"
                className="icon-btn"
                title="History"
                onClick={() => setHistoryOpen(true)}
              >
                History
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Back to product picker"
                onClick={onClose}
              >
                ←
              </button>
            </div>
          </div>

          <div className="product-row">
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={newRequest}
            >
              + New request
            </button>
          </div>
          <div className="product-row">
            <button type="button" className="btn btn-block" onClick={newCollection}>
              New collection
            </button>
            <button
              type="button"
              className="btn"
              title="Import Postman collections or .http files"
              onClick={() => void importCollections()}
            >
              Import
            </button>
          </div>

          <div className="sidebar-label">Collections</div>
          <div className="conn-list postman-collections">
            {loading ? (
              <div className="conn-empty">Loading…</div>
            ) : (
              <CollectionTree
                collections={collections}
                activeCollectionId={activeCollectionId}
                selectedRequestId={selected?.requestId ?? null}
                expanded={expanded}
                onSelectCollection={selectCollection}
                onSelectRequest={selectRequest}
                onToggleFolder={toggleFolder}
                onAddRequest={addRequest}
                onAddFolder={addFolder}
                onRenameCollection={promptRenameCollection}
                onEditCollection={(id) => editContainer(id, null)}
                onEditFolder={(collectionId, nodeId) =>
                  editContainer(collectionId, nodeId)
                }
                onRenameNode={promptRenameNode}
                onDuplicateNode={duplicateNodeInCollection}
                onMoveNode={moveNodeInCollection}
                onDeleteCollection={deleteCollection}
                onDeleteNode={deleteNode}
                onExportCollection={(id) => void exportCollection(id)}
              />
            )}
          </div>
        </aside>

        <ResizeHandle
          orientation="vertical"
          label="Resize collections panel"
          onResize={resizeSidebar}
          onReset={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
        />

        <main className="workspace postman-workspace">
          <header className="ws-header">
            <div className="ws-header-title">
              <h1 className="ws-title">{selectedItem?.name ?? "Postman"}</h1>
              <div className="ws-sub">
                {selectedItem !== null && selectedCollection !== null
                  ? `${selectedCollection.name} · ${selectedItem.request.method} ${selectedItem.request.url || "no URL"}`
                  : "Compose HTTP requests, keep them in collections, and exchange Postman or cURL formats."}
              </div>
            </div>
            <div className="ws-actions">
              <select
                className="input postman-environment-select"
                value={activeEnvironmentId ?? ""}
                title="Active environment"
                onChange={(event) => {
                  const id = event.target.value || null;
                  setActiveEnvironmentId(id);
                  saveActiveEnvironmentId(id);
                }}
              >
                <option value="">No environment</option>
                {environments.map((environment) => (
                  <option key={environment.id} value={environment.id}>
                    {environment.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn"
                onClick={() => setCurlOpen(true)}
              >
                Import cURL
              </button>
              {selectedItem !== null && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={promptRenameSelected}
                  >
                    Rename
                  </button>
                  <div
                    className="postman-curl-format"
                    role="group"
                    aria-label="cURL format for export"
                  >
                    <button
                      type="button"
                      className={`postman-curl-format-btn${
                        curlFormat === "windows" ? " active" : ""
                      }`}
                      title="Windows (cmd.exe)"
                      onClick={() => setCurlFormat("windows")}
                    >
                      Windows
                    </button>
                    <button
                      type="button"
                      className={`postman-curl-format-btn${
                        curlFormat === "bash" ? " active" : ""
                      }`}
                      title="Linux / macOS (bash)"
                      onClick={() => setCurlFormat("bash")}
                    >
                      Linux
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    title={`Copy cURL for ${
                      curlFormat === "windows" ? "Windows" : "Linux/macOS"
                    }`}
                    onClick={() => void copyCurl(curlFormat)}
                  >
                    Copy cURL
                  </button>
                </>
              )}
            </div>
          </header>

          {loading ? (
            <div className="empty-state postman-empty">
              <div className="empty-title">Loading collections…</div>
            </div>
          ) : selectedItem !== null && selectedCollection !== null ? (
            <div
              className="postman-main"
              ref={postmanMainRef}
              style={{
                gridTemplateRows: `minmax(0, ${requestPct}%) 7px minmax(0, 1fr)`,
              }}
            >
              <RequestEditor
                request={selectedItem.request}
                variables={variableScope}
                inheritedAuth={inheritedRequestAuth}
                inheritedSettings={inheritedRequestSettings}
                onChange={patchRequest}
                onSend={() => void send()}
                onCancel={cancelSend}
                sending={sending}
                onImportCurl={() => setCurlOpen(true)}
                onCopyCurl={(format) => void copyCurl(format)}
                onSaveCurl={(format) => void saveCurl(format)}
                onCopyCode={(language) => void copyCode(language)}
                onSaveCode={(language) => void saveCode(language)}
                curlFormat={curlFormat}
                onCurlFormatChange={setCurlFormat}
              />
              <ResizeHandle
                orientation="horizontal"
                label="Resize request and response panels"
                onResize={resizeRequest}
                onReset={() => setRequestPct(DEFAULT_REQUEST_PCT)}
              />
              <ResponsePanel
                response={response}
                request={sentRequest}
                error={sendError}
                sending={sending}
                testSummary={testSummary}
                tests={scriptTests}
                consoleOutput={consoleOutput}
              />
            </div>
          ) : (
            <div className="empty-state postman-empty">
              <div className="empty-title">
                {activeCollection !== null
                  ? "No request selected"
                  : "No collections yet"}
              </div>
              <div>
                Create a request or import a Postman collection or .http file to
                get started.
              </div>
              <div className="postman-empty-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={newRequest}
                >
                  New request
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void importCollections()}
                >
                  Import
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      <EnvironmentsDialog
        open={environmentsOpen}
        environments={environments}
        activeId={activeEnvironmentId}
        onChange={(next) => {
          setEnvironments(next);
          saveEnvironments(next);
        }}
        onActiveChange={(id) => {
          setActiveEnvironmentId(id);
          saveActiveEnvironmentId(id);
        }}
        onClose={() => setEnvironmentsOpen(false)}
      />
      {containerEditor &&
        (() => {
          const collection = collections.find(
            (candidate) => candidate.id === containerEditor.collectionId,
          );
          const node =
            collection && containerEditor.nodeId
              ? findNode(collection.items, containerEditor.nodeId)
              : null;
          if (!collection) {
            return null;
          }
          const isCollection = containerEditor.nodeId === null;
          let value: ContainerEditorValue;
          if (isCollection) {
            value = containerEditorValue(collection, true);
          } else if (node?.kind === "folder") {
            value = containerEditorValue(node, false);
          } else {
            return null;
          }
          return (
            <CollectionSettingsDialog
              key={`${containerEditor.collectionId}:${containerEditor.nodeId ?? "collection"}`}
              title={isCollection ? "Collection details" : "Folder details"}
              allowInherit={!isCollection}
              value={value}
              onSave={(next) => saveContainer(containerEditor, next)}
              onClose={() => setContainerEditor(null)}
            />
          );
        })()}
      <CookiesDialog
        open={cookiesOpen}
        cookies={cookies}
        onChange={(next) => {
          setCookies(next);
          saveCookies(next);
        }}
        onClose={() => setCookiesOpen(false)}
      />
      <HistoryDialog
        open={historyOpen}
        entries={history}
        onRestore={(request) => {
          if (selected !== null) {
            updateSelectedRequest(() => request);
          } else {
            const collection = ensureActiveCollection();
            const item = makeRequestItem("Restored request", request);
            replaceCollection({
              ...collection,
              items: insertNode(collection.items, null, item),
              updatedAt: Date.now(),
            });
            selectRequest(collection.id, item.id);
          }
          setHistoryOpen(false);
          addToast("Request restored from history");
        }}
        onRemove={(id) => setHistory(removeHistoryEntry(id))}
        onClear={() => {
          clearHistory();
          setHistory([]);
        }}
        onClose={() => setHistoryOpen(false)}
      />
      <CurlDialog
        open={curlOpen}
        onClose={() => setCurlOpen(false)}
        onImport={importCurl}
      />
      <VariablesDialog
        open={variablesOpen}
        globals={globals}
        collection={variableCollection}
        onGlobalsChange={updateGlobals}
        onCollectionChange={(items) => {
          const collection = selectedCollection ?? activeCollection;
          if (collection) updateCollectionVariables(collection.id, items);
        }}
        onClose={() => setVariablesOpen(false)}
      />
      {prompt !== null && (
        <PromptDialog
          title={prompt.title}
          label={prompt.label}
          initialValue={prompt.initialValue}
          confirmLabel={prompt.confirmLabel}
          onConfirm={(value) => {
            prompt.onConfirm(value);
            setPrompt(null);
          }}
          onClose={() => setPrompt(null)}
        />
      )}
      {confirm !== null && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          danger={confirm.danger}
          onConfirm={() => {
            confirm.onConfirm();
            setConfirm(null);
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}
