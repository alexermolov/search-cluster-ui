import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CollectionNode,
  HttpKeyValue,
  HttpRequestDef,
  HttpResponseData,
  PendingRequestRef,
  PostmanCollection,
} from "../../../../shared/postman";
import {
  createPostmanCollection,
  duplicateNode,
  exampleFromResponse,
  findParentFolders,
  findNode,
  findRequestInCollections,
  findRequestItem,
  findVariableSource,
  flattenRequests,
  insertNode,
  makeFolder,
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
import type { PostmanDataset } from "../../../../shared/postmanDatasets";
import {
  codeLanguageOption,
  generateCode,
  type CodeLanguage,
} from "../../../../shared/codegen";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { ResizeHandle } from "../ResizeHandle";
import type { ContainerEditorValue } from "./CollectionSettingsDialog";
import { RequestEditor } from "./RequestEditor";
import type { ScriptTestResult } from "./requestScripts";
import { ResponsePanel } from "./ResponsePanel";
import { CollectionRunnerDialog } from "./CollectionRunnerDialog";
import { DatasetsView } from "./DatasetsView";
import { FlowsView } from "./FlowsView";
import { PostmanHeader } from "./PostmanHeader";
import { PostmanSidebar } from "./PostmanSidebar";
import { WebSocketDialog } from "./WebSocketDialog";
import { ImportJsonDialog } from "./ImportJsonDialog";
import {
  WorkspaceDialogs,
  type ContainerEditorState,
} from "./WorkspaceDialogs";
import {
  clearHistory,
  clearLegacyEnvironmentState,
  loadCookies,
  loadHistory,
  loadLayout,
  loadLegacyActiveEnvironmentId,
  loadLegacyEnvironments,
  loadTreeState,
  pushHistory,
  removeHistoryEntry,
  saveCookies,
  saveLayout,
  saveTreeState,
  type PostmanCookie,
  type PostmanEnvironment,
  type PostmanHistoryEntry,
} from "./postmanStorage";
import { performSend } from "./sendRequest";
import {
  DEFAULT_REQUEST_PCT,
  DEFAULT_SIDEBAR_WIDTH,
  SAVE_DEBOUNCE_MS,
  allFolderIds,
  clampRequestPct,
  clampSidebarWidth,
  collectFolderIds,
  inheritedAuthFor,
  inheritedSettingsFor,
  nextMockExampleName,
  readLastSelection,
  requestWithContainerSettings,
  safeFileName,
  unresolvedNote,
  writeLastSelection,
  type ConfirmState,
  type PromptState,
} from "./workspaceHelpers";

export function PostmanWorkspace({
  onClose,
  isActive = true,
}: {
  onClose: () => void;
  isActive?: boolean;
}) {
  const [collections, setCollections] = useState<PostmanCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(
    null,
  );
  const [selected, setSelected] = useState<PendingRequestRef | null>(null);
  const [initialTreeState] = useState(loadTreeState);
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(initialTreeState.expandedFolders ?? []),
  );
  const [collapsedCollections, setCollapsedCollections] = useState<Set<string>>(
    () => new Set(initialTreeState.collapsedCollections ?? []),
  );
  const [treeReady, setTreeReady] = useState(false);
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
  const [wsOpen, setWsOpen] = useState(false);
  const [variablesOpen, setVariablesOpen] = useState(false);
  const [variablesCollectionId, setVariablesCollectionId] = useState<
    string | null
  >(null);
  const [environmentsOpen, setEnvironmentsOpen] = useState(false);
  const [route, setRoute] = useState<"postman" | "flows" | "datasets">(
    "postman",
  );
  const [cookiesOpen, setCookiesOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [containerEditor, setContainerEditor] =
    useState<ContainerEditorState | null>(null);
  const [environments, setEnvironments] = useState<PostmanEnvironment[]>([]);
  const [datasets, setDatasets] = useState<PostmanDataset[]>([]);
  const [activeEnvironmentId, setActiveEnvironmentId] = useState<string | null>(
    null,
  );
  const [cookies, setCookies] = useState<PostmanCookie[]>(() => loadCookies());
  const [history, setHistory] = useState<PostmanHistoryEntry[]>(() =>
    loadHistory(),
  );
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [runnerCollectionId, setRunnerCollectionId] = useState<string | null>(
    null,
  );
  const [importJsonOpen, setImportJsonOpen] = useState(false);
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
  const environmentsRef = useRef<PostmanEnvironment[]>([]);
  const environmentsDirty = useRef(false);
  const environmentsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const datasetsRef = useRef<PostmanDataset[]>([]);
  const datasetsDirty = useRef(false);
  const datasetsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  globalsRef.current = globals;
  environmentsRef.current = environments;
  datasetsRef.current = datasets;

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
  // The Variables dialog can target any collection, not just the active one,
  // so collection variables added elsewhere (e.g. the collection details
  // dialog) can still be reviewed. Fall back to the request's collection when
  // the stored selection no longer exists.
  const variablesTargetCollectionId =
    variablesCollectionId !== null &&
    collections.some((collection) => collection.id === variablesCollectionId)
      ? variablesCollectionId
      : variableCollection?.id ?? null;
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
    const next = environmentsRef.current.map((environment) =>
      environment.id === environmentId
        ? { ...environment, variables: items }
        : environment,
    );
    commitEnvironments(next);
  }

  function flushEnvironments(): void {
    if (!environmentsDirty.current) return;
    environmentsDirty.current = false;
    void api.savePostmanEnvironments(environmentsRef.current).catch((error) => {
      addToast(
        `Failed to save environments: ${errorMessage(error)}`,
        "error",
      );
    });
  }

  function commitEnvironments(next: PostmanEnvironment[]): void {
    environmentsRef.current = next;
    environmentsDirty.current = true;
    setEnvironments(next);
    if (environmentsSaveTimer.current) clearTimeout(environmentsSaveTimer.current);
    environmentsSaveTimer.current = setTimeout(() => {
      environmentsSaveTimer.current = null;
      flushEnvironments();
    }, SAVE_DEBOUNCE_MS);
  }

  function changeActiveEnvironment(id: string | null): void {
    setActiveEnvironmentId(id);
    void api.savePostmanActiveEnvironmentId(id).catch((error) => {
      addToast(
        `Failed to save active environment: ${errorMessage(error)}`,
        "error",
      );
    });
  }

  function flushDatasets(): void {
    if (!datasetsDirty.current) return;
    datasetsDirty.current = false;
    void api.savePostmanDatasets(datasetsRef.current).catch((error) => {
      addToast(`Failed to save datasets: ${errorMessage(error)}`, "error");
    });
  }

  function commitDatasets(next: PostmanDataset[]): void {
    datasetsRef.current = next;
    datasetsDirty.current = true;
    setDatasets(next);
    if (datasetsSaveTimer.current) clearTimeout(datasetsSaveTimer.current);
    datasetsSaveTimer.current = setTimeout(() => {
      datasetsSaveTimer.current = null;
      flushDatasets();
    }, SAVE_DEBOUNCE_MS);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await api.listPostmanCollections();
        if (cancelled) return;
        collectionsRef.current = list;
        setCollections(list);

        const last = readLastSelection();
        const restored = last
          ? findRequestInCollections(list, last.requestId)
          : null;
        let targetCollectionId: string | null = null;
        let targetRequestId: string | null = null;
        if (restored) {
          targetCollectionId = restored.collection.id;
          targetRequestId = restored.item.id;
          setActiveCollectionId(restored.collection.id);
          setSelected({
            collectionId: restored.collection.id,
            requestId: restored.item.id,
          });
        } else if (list.length > 0) {
          targetCollectionId = list[0].id;
          setActiveCollectionId(list[0].id);
          const first = flattenRequests(list[0].items)[0];
          if (first) {
            targetRequestId = first.id;
            setSelected({ collectionId: list[0].id, requestId: first.id });
          }
        }

        // First launch without saved tree state: reveal only the selection and
        // collapse the other collections so the sidebar stays compact.
        const hasSavedTreeState =
          initialTreeState.expandedFolders !== undefined ||
          initialTreeState.collapsedCollections !== undefined;
        if (!hasSavedTreeState) {
          const target =
            list.find((collection) => collection.id === targetCollectionId) ??
            null;
          const folderPath =
            target && targetRequestId
              ? findParentFolders(target.items, targetRequestId) ?? []
              : [];
          setExpanded(new Set(folderPath.map((folder) => folder.id)));
          setCollapsedCollections(
            new Set(
              list
                .filter((collection) => collection.id !== targetCollectionId)
                .map((collection) => collection.id),
            ),
          );
        }
        setTreeReady(true);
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

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let list = await api.getPostmanEnvironments();
        let activeId = await api.getPostmanActiveEnvironmentId();
        if (cancelled) return;
        // One-time migration from the earlier localStorage storage.
        const legacy = loadLegacyEnvironments();
        if (list.length === 0 && legacy.length > 0) {
          list = legacy;
          activeId = loadLegacyActiveEnvironmentId();
          void api.savePostmanEnvironments(list).catch(() => undefined);
          void api.savePostmanActiveEnvironmentId(activeId).catch(() => undefined);
        }
        if (legacy.length > 0) clearLegacyEnvironmentState();
        environmentsRef.current = list;
        setEnvironments(list);
        setActiveEnvironmentId(activeId);
      } catch (error) {
        addToast(
          `Failed to load environments: ${errorMessage(error)}`,
          "error",
        );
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
        const list = await api.getPostmanDatasets();
        if (!cancelled) {
          datasetsRef.current = list;
          setDatasets(list);
        }
      } catch (error) {
        addToast(`Failed to load datasets: ${errorMessage(error)}`, "error");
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
      if (environmentsSaveTimer.current)
        clearTimeout(environmentsSaveTimer.current);
      environmentsSaveTimer.current = null;
      flushEnvironments();
      if (datasetsSaveTimer.current) clearTimeout(datasetsSaveTimer.current);
      datasetsSaveTimer.current = null;
      flushDatasets();
    };
  }, []);

  // Remember which folders/collections were open so the sidebar restores the
  // same position the next time the workspace is opened.
  useEffect(() => {
    if (!treeReady) return;
    saveTreeState({
      expandedFolders: [...expanded],
      collapsedCollections: [...collapsedCollections],
    });
  }, [treeReady, expanded, collapsedCollections]);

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
    // Keep the newly selected request visible in the tree.
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (collection) {
      const folderPath = findParentFolders(collection.items, requestId) ?? [];
      if (folderPath.length > 0) {
        setExpanded((previous) => {
          let changed = false;
          const next = new Set(previous);
          for (const folder of folderPath) {
            if (!next.has(folder.id)) {
              next.add(folder.id);
              changed = true;
            }
          }
          return changed ? next : previous;
        });
      }
    }
    expandCollection(collectionId);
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

  function toggleCollection(collectionId: string): void {
    setCollapsedCollections((previous) => {
      const next = new Set(previous);
      if (next.has(collectionId)) next.delete(collectionId);
      else next.add(collectionId);
      return next;
    });
  }

  function expandCollection(collectionId: string): void {
    setCollapsedCollections((previous) => {
      if (!previous.has(collectionId)) return previous;
      const next = new Set(previous);
      next.delete(collectionId);
      return next;
    });
  }

  function toggleFolder(folderId: string): void {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  function collapseAllCollections(): void {
    setCollapsedCollections(new Set(collections.map((c) => c.id)));
  }

  function expandAllCollections(): void {
    setCollapsedCollections(new Set());
    setExpanded((previous) => {
      const next = new Set(previous);
      for (const id of allFolderIds(collections)) next.add(id);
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

  function addRequest(collectionId: string, parentId: string | null): void {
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
    expandCollection(collectionId);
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

  /**
   * Open the editor that owns `name` so a `{{placeholder}}` can be changed
   * without hunting through the sidebar. Request-local variables have no
   * dedicated editor, so they are ignored.
   */
  function editVariable(name: string): void {
    const found = findVariableSource(variableScope, name);
    if (found === undefined) return;
    switch (found.source) {
      case "global":
      case "collection":
        setVariablesCollectionId(variableCollection?.id ?? null);
        setVariablesOpen(true);
        return;
      case "environment":
        setEnvironmentsOpen(true);
        return;
      case "folder": {
        const folder =
          found.folderIndex === undefined
            ? undefined
            : selectedFolderPath[found.folderIndex];
        if (folder !== undefined && selectedCollection !== null) {
          editContainer(selectedCollection.id, folder.id);
        }
        return;
      }
      default:
        return;
    }
  }

  function saveContainer(
    editor: ContainerEditorState,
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

  function duplicateNodeInCollection(
    collectionId: string,
    nodeId: string,
  ): void {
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
    expandCollection(collectionId);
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
    expandCollection(targetCollectionId);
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

  async function importCollectionsJson(text: string): Promise<void> {
    try {
      const imported = await api.importPostmanCollectionsJson(text);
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
        `Imported ${imported.length} collection${imported.length === 1 ? "" : "s"} from JSON`,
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
      const resolved = resolveRequestVariables(request, variableScope, {
        dynamic: true,
      });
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
      const resolved = resolveRequestVariables(request, variableScope, {
        dynamic: true,
      });
      const filePath = await api.savePostmanCurl(
        `${safeFileName(selectedItem.name)}.curl.txt`,
        toCurl(resolved.request, format),
      );
      if (filePath)
        addToast(
          `cURL command saved to ${filePath}${unresolvedNote(resolved.unresolved)}`,
        );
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
      const resolved = resolveRequestVariables(request, variableScope, {
        dynamic: true,
      });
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
      const resolved = resolveRequestVariables(request, variableScope, {
        dynamic: true,
      });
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
   * Collection runner
   **************************************************************************/

  function openRunner(collectionId?: string): void {
    setRunnerCollectionId(
      collectionId ?? activeCollectionId ?? selected?.collectionId ?? null,
    );
    setRunnerOpen(true);
  }

  /**************************************************************************
   * Sending
   **************************************************************************/

  async function send(): Promise<void> {
    await performSend({
      item: selectedItem,
      selection: selected,
      sending,
      sendCounter,
      activeSendId,
      collectionsRef,
      selectedRef,
      globalsRef,
      environmentsRef,
      activeEnvironment,
      cookies,
      setSending,
      setSendError,
      setResponse,
      setSentRequest,
      setTestSummary,
      setScriptTests,
      setConsoleOutput,
      setCookies,
      setHistory,
      updateGlobals,
      updateEnvironmentVariables,
      updateCollectionVariables,
    });
  }

  /**************************************************************************
   * Mock examples
   **************************************************************************/

  function saveResponseAsExample(): void {
    if (response === null || selected === null) return;
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === selected.collectionId,
    );
    if (!collection) return;
    const item = findRequestItem(collection.items, selected.requestId);
    if (!item) return;
    const existing = item.examples ?? [];
    const example = exampleFromResponse(
      nextMockExampleName(existing),
      response,
    );
    replaceCollection({
      ...collection,
      items: mapRequestItem(collection.items, item.id, (current) => ({
        ...current,
        examples: [...(current.examples ?? []), example],
      })),
      updatedAt: Date.now(),
    });
    addToast(`Saved "${example.name}" as a mock example`);
  }

  const sendRef = useRef(send);
  sendRef.current = send;
  const dialogOpenRef = useRef(false);
  dialogOpenRef.current =
    curlOpen ||
    wsOpen ||
    variablesOpen ||
    environmentsOpen ||
    cookiesOpen ||
    historyOpen ||
    runnerOpen ||
    route !== "postman" ||
    prompt !== null ||
    confirm !== null;

  useEffect(() => {
    if (!isActive) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (dialogOpenRef.current) return;
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        void sendRef.current();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isActive]);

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
    setRequestPct((pct) => clampRequestPct(pct + (delta / height) * 100));
  }, []);

  const headerTitle = selectedItem?.name ?? "Postman";
  const headerSubtitle =
    selectedItem !== null && selectedCollection !== null
      ? `${selectedCollection.name} · ${selectedItem.request.method} ${selectedItem.request.url || "no URL"}`
      : "Compose HTTP requests, keep them in collections, and exchange Postman or cURL formats.";

  function closeRoute(): void {
    flushDatasets();
    setRoute("postman");
  }

  if (route === "flows") {
    return (
      <FlowsView
        onBack={closeRoute}
        collections={collections}
        environments={environments}
        activeEnvironmentId={activeEnvironmentId}
        globals={globals}
        cookies={cookies}
        onGlobalsChange={updateGlobals}
        onEnvironmentVariablesChange={updateEnvironmentVariables}
        onCollectionVariablesChange={updateCollectionVariables}
        onCookiesChange={(next) => {
          setCookies(next);
          saveCookies(next);
        }}
        onHistory={(payload) => setHistory(pushHistory(payload))}
      />
    );
  }

  if (route === "datasets") {
    return (
      <DatasetsView
        datasets={datasets}
        onChange={commitDatasets}
        onBack={closeRoute}
      />
    );
  }

  return (
    <>
      <div className="app">
        <PostmanSidebar
          sidebarWidth={sidebarWidth}
          loading={loading}
          collections={collections}
          activeCollectionId={activeCollectionId}
          selectedRequestId={selected?.requestId ?? null}
          expanded={expanded}
          collapsedCollections={collapsedCollections}
          onClose={onClose}
          onOpenVariables={() => {
            setVariablesCollectionId(variableCollection?.id ?? null);
            setVariablesOpen(true);
          }}
          onOpenEnvironments={() => setEnvironmentsOpen(true)}
          onOpenDatasets={() => setRoute("datasets")}
          onOpenCookies={() => setCookiesOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
          onNewRequest={newRequest}
          onNewCollection={newCollection}
          onImportCollections={() => void importCollections()}
          onImportCollectionsJson={() => setImportJsonOpen(true)}
          onSelectRequest={selectRequest}
          onToggleCollection={toggleCollection}
          onToggleFolder={toggleFolder}
          onCollapseAllCollections={collapseAllCollections}
          onExpandAllCollections={expandAllCollections}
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
          onRunCollection={(id) => openRunner(id)}
        />

        <ResizeHandle
          orientation="vertical"
          label="Resize collections panel"
          onResize={resizeSidebar}
          onReset={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
        />

        <main className="workspace postman-workspace">
          <PostmanHeader
            title={headerTitle}
            subtitle={headerSubtitle}
            environments={environments}
            activeEnvironmentId={activeEnvironmentId}
            hasSelectedRequest={selectedItem !== null}
            curlFormat={curlFormat}
            onEnvironmentChange={(id) => changeActiveEnvironment(id)}
            onOpenCurl={() => setCurlOpen(true)}
            onOpenWebSocket={() => setWsOpen(true)}
            onOpenRunner={() => openRunner()}
            onOpenFlows={() => setRoute("flows")}
            onRenameSelected={promptRenameSelected}
            onCurlFormatChange={setCurlFormat}
            onCopyCurl={(format) => void copyCurl(format)}
          />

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
                onEditVariable={editVariable}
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
                onSaveExample={saveResponseAsExample}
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

      <WorkspaceDialogs
        environmentsOpen={environmentsOpen}
        environments={environments}
        activeEnvironmentId={activeEnvironmentId}
        onEnvironmentsChange={(next) => commitEnvironments(next)}
        onActiveEnvironmentChange={(id) => changeActiveEnvironment(id)}
        onCloseEnvironments={() => setEnvironmentsOpen(false)}
        containerEditor={containerEditor}
        collections={collections}
        onSaveContainer={saveContainer}
        onCloseContainer={() => setContainerEditor(null)}
        cookiesOpen={cookiesOpen}
        cookies={cookies}
        onCookiesChange={(next) => {
          setCookies(next);
          saveCookies(next);
        }}
        onCloseCookies={() => setCookiesOpen(false)}
        historyOpen={historyOpen}
        history={history}
        onRestoreHistory={(request) => {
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
        onRemoveHistory={(id) => setHistory(removeHistoryEntry(id))}
        onClearHistory={() => {
          clearHistory();
          setHistory([]);
        }}
        onCloseHistory={() => setHistoryOpen(false)}
        curlOpen={curlOpen}
        onCloseCurl={() => setCurlOpen(false)}
        onImportCurl={importCurl}
        variablesOpen={variablesOpen}
        globals={globals}
        variableCollectionId={variablesTargetCollectionId}
        onSelectVariableCollection={setVariablesCollectionId}
        onGlobalsChange={updateGlobals}
        onCollectionChange={(items) => {
          if (variablesTargetCollectionId !== null) {
            updateCollectionVariables(variablesTargetCollectionId, items);
          }
        }}
        onCloseVariables={() => setVariablesOpen(false)}
        prompt={prompt}
        onPromptClose={() => setPrompt(null)}
        confirm={confirm}
        onConfirmCancel={() => setConfirm(null)}
      />

      <WebSocketDialog open={wsOpen} onClose={() => setWsOpen(false)} />

      <CollectionRunnerDialog
        open={runnerOpen}
        onClose={() => setRunnerOpen(false)}
        collections={collections}
        initialCollectionId={runnerCollectionId}
        datasets={datasets}
        onManageDatasets={() => setRoute("datasets")}
        environments={environments}
        activeEnvironmentId={activeEnvironmentId}
        globals={globals}
        cookies={cookies}
        onGlobalsChange={updateGlobals}
        onEnvironmentVariablesChange={updateEnvironmentVariables}
        onCollectionVariablesChange={updateCollectionVariables}
        onCookiesChange={(next) => {
          setCookies(next);
          saveCookies(next);
        }}
        onHistory={(payload) => setHistory(pushHistory(payload))}
      />

      {importJsonOpen && (
        <ImportJsonDialog
          onImport={(text) => void importCollectionsJson(text)}
          onClose={() => setImportJsonOpen(false)}
        />
      )}
    </>
  );
}
