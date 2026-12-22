import { useEffect, useMemo, useRef, useState } from "react";
import type {
  HttpHeaderPair,
  HttpKeyValue,
  MockResponseExample,
  PostmanCollection,
  PostmanEnvironment,
} from "../../../../shared/postman";
import { makeMockExample, mapRequestItem } from "../../../../shared/postman";
import {
  DEFAULT_MOCK_SERVER_HOST,
  DEFAULT_MOCK_SERVER_PORT,
  MOCK_RESPONSE_CODE_HEADER,
  MOCK_RESPONSE_ID_HEADER,
  MOCK_RESPONSE_NAME_HEADER,
  compileMockRoutes,
  type MockRoute,
  type MockServerRequestLog,
  type MockServerStatus,
} from "../../../../shared/mockServer";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { useLocalStorageState } from "../../useLocalStorageState";
import { ConfirmDialog } from "../ConfirmDialog";
import { SAVE_DEBOUNCE_MS, nextMockExampleName } from "../postman/workspaceHelpers";
import {
  defaultExampleBody,
  methodClass,
  parseMockServerPort,
  plural,
  resolveSelectedCollectionId,
} from "./mockServerHelpers";

export function MockServerWorkspace({ onClose }: { onClose: () => void }) {
  const [collections, setCollections] = useState<PostmanCollection[]>([]);
  const collectionsRef = useRef<PostmanCollection[]>([]);
  const [globals, setGlobals] = useState<HttpKeyValue[]>([]);
  const [environments, setEnvironments] = useState<PostmanEnvironment[]>([]);
  const [activeEnvironmentId, setActiveEnvironmentId] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [selectedCollectionId, setSelectedCollectionId] =
    useLocalStorageState<string | null>("mockServer.collectionId", null);
  const [host, setHost] = useLocalStorageState<string>(
    "mockServer.host",
    DEFAULT_MOCK_SERVER_HOST,
  );
  const [portInput, setPortInput] = useLocalStorageState<string>(
    "mockServer.port",
    String(DEFAULT_MOCK_SERVER_PORT),
  );
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    null,
  );
  const [selectedExampleId, setSelectedExampleId] = useState<string | null>(
    null,
  );
  const [status, setStatus] = useState<MockServerStatus | null>(null);
  const [logs, setLogs] = useState<MockServerRequestLog[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"examples" | "logs">("examples");
  const [confirmExampleId, setConfirmExampleId] = useState<string | null>(null);

  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const dirtyCollections = useRef(new Set<string>());
  const logEpoch = useRef(0);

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
    } catch (saveError) {
      addToast(
        `Failed to save "${collection.name}": ${errorMessage(saveError)}`,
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

  // Persist any debounced example edits when the mode is closed. The mock
  // server itself keeps running in the main process.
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
    };
  }, []);

  /**************************************************************************
   * Loading
   **************************************************************************/

  function applySelection(list: PostmanCollection[], preferredId: string | null) {
    const nextId = resolveSelectedCollectionId(list, preferredId);
    if (nextId !== preferredId) setSelectedCollectionId(nextId);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [
          list,
          globalList,
          environmentList,
          environmentId,
          serverStatus,
          serverLogs,
        ] = await Promise.all([
          api.listPostmanCollections(),
          api.getPostmanGlobals(),
          api.getPostmanEnvironments(),
          api.getPostmanActiveEnvironmentId(),
          api.getPostmanMockServerStatus(),
          api.getPostmanMockServerLogs(),
        ]);
        if (cancelled) return;
        collectionsRef.current = list;
        setCollections(list);
        setGlobals(globalList);
        setEnvironments(environmentList);
        setActiveEnvironmentId(environmentId);
        setStatus(serverStatus);
        setLogs(serverLogs);

        if (
          serverStatus.running &&
          serverStatus.collectionId &&
          list.some((collection) => collection.id === serverStatus.collectionId)
        ) {
          setSelectedCollectionId(serverStatus.collectionId);
        } else {
          applySelection(list, selectedCollectionId);
        }
      } catch (loadError) {
        if (!cancelled) {
          addToast(
            `Failed to load mock server data: ${errorMessage(loadError)}`,
            "error",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Intentional: initial load only uses the stored selection as a hint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll the request log while the server is running.
  useEffect(() => {
    if (!status?.running) return;
    let cancelled = false;
    const timer = setInterval(() => {
      const epoch = logEpoch.current;
      void api
        .getPostmanMockServerLogs()
        .then((next) => {
          if (cancelled || epoch !== logEpoch.current) return;
          setLogs(next);
        })
        .catch(() => undefined);
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [status?.running]);

  /**************************************************************************
   * Derived data
   **************************************************************************/

  const selectedCollection =
    collections.find((collection) => collection.id === selectedCollectionId) ??
    null;
  const activeEnvironment =
    environments.find(
      (environment) => environment.id === activeEnvironmentId,
    ) ?? null;

  const routes = useMemo<MockRoute[]>(
    () =>
      selectedCollection
        ? compileMockRoutes(selectedCollection, {
            globals,
            environment: activeEnvironment?.variables ?? [],
          })
        : [],
    [selectedCollection, globals, activeEnvironment],
  );

  const selectedRoute =
    routes.find((route) => route.id === selectedRequestId) ?? routes[0] ?? null;
  const selectedRouteId = selectedRoute?.id ?? null;
  const selectedExample = selectedRoute
    ? (selectedRoute.examples.find(
        (example) => example.id === selectedExampleId,
      ) ??
      selectedRoute.examples[0] ??
      null)
    : null;
  const totalExamples = routes.reduce(
    (sum, route) => sum + route.examples.length,
    0,
  );
  const isRunning = status?.running ?? false;
  const runningMatchesSelection =
    selectedCollection !== null &&
    status?.collectionId === selectedCollection.id;
  const shownRouteCount = runningMatchesSelection
    ? routes.length
    : (status?.routeCount ?? 0);
  const shownExampleCount = runningMatchesSelection
    ? totalExamples
    : (status?.exampleCount ?? 0);
  const pendingDeleteExample =
    selectedRoute?.examples.find(
      (example) => example.id === confirmExampleId,
    ) ?? null;

  /**************************************************************************
   * Example editing
   **************************************************************************/

  function updateRequestExamples(
    collectionId: string,
    requestId: string,
    updater: (examples: MockResponseExample[]) => MockResponseExample[],
  ): void {
    const collection = collectionsRef.current.find(
      (candidate) => candidate.id === collectionId,
    );
    if (!collection) return;
    replaceCollection({
      ...collection,
      items: mapRequestItem(collection.items, requestId, (item) => ({
        ...item,
        examples: updater(item.examples ?? []),
      })),
      updatedAt: Date.now(),
    });
  }

  function updateExample(
    route: MockRoute,
    exampleId: string,
    patch: Partial<Omit<MockResponseExample, "id" | "createdAt">>,
  ): void {
    updateRequestExamples(route.collectionId, route.requestId, (examples) =>
      examples.map((example) =>
        example.id === exampleId
          ? { ...example, ...patch, updatedAt: Date.now() }
          : example,
      ),
    );
  }

  function updateHeaderAt(
    route: MockRoute,
    example: MockResponseExample,
    index: number,
    patch: Partial<HttpHeaderPair>,
  ): void {
    updateExample(route, example.id, {
      headers: example.headers.map((header, position) =>
        position === index ? { ...header, ...patch } : header,
      ),
    });
  }

  function removeHeaderAt(
    route: MockRoute,
    example: MockResponseExample,
    index: number,
  ): void {
    updateExample(route, example.id, {
      headers: example.headers.filter((_, position) => position !== index),
    });
  }

  function addHeader(
    route: MockRoute,
    example: MockResponseExample,
  ): void {
    updateExample(route, example.id, {
      headers: [...example.headers, { key: "", value: "" }],
    });
  }

  function addExample(): void {
    if (!selectedRoute) return;
    const example = makeMockExample(nextMockExampleName(selectedRoute.examples), {
      status: 200,
      statusText: "OK",
      headers: [{ key: "Content-Type", value: "application/json" }],
      body: defaultExampleBody(selectedRoute.graphql !== undefined),
    });
    updateRequestExamples(selectedRoute.collectionId, selectedRoute.requestId, (examples) => [
      ...examples,
      example,
    ]);
    setSelectedExampleId(example.id);
    setTab("examples");
    addToast(`Added "${example.name}"`);
  }

  function deleteExample(route: MockRoute, exampleId: string): void {
    updateRequestExamples(route.collectionId, route.requestId, (examples) =>
      examples.filter((example) => example.id !== exampleId),
    );
    if (selectedExampleId === exampleId) setSelectedExampleId(null);
    setConfirmExampleId(null);
    addToast("Example deleted");
  }

  /**************************************************************************
   * Server controls
   **************************************************************************/

  async function startServer(): Promise<void> {
    if (!selectedCollection) {
      setError("Select a collection first.");
      return;
    }
    const parsedPort = parseMockServerPort(portInput);
    if (parsedPort === null) {
      setError("Port must be an integer between 0 and 65535.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await api.startPostmanMockServer({
        collectionId: selectedCollection.id,
        host: host.trim() || DEFAULT_MOCK_SERVER_HOST,
        port: parsedPort,
      });
      logEpoch.current += 1;
      setStatus(next);
      setLogs([]);
      if (next.port !== null && next.port !== parsedPort) {
        setPortInput(String(next.port));
      }
      addToast(`Mock server running at ${next.baseUrl ?? ""}`);
    } catch (startError) {
      const message = errorMessage(startError);
      setError(message);
      addToast(message, "error");
      try {
        setStatus(await api.getPostmanMockServerStatus());
      } catch {
        // Keep the previous status when it cannot be refreshed.
      }
    } finally {
      setBusy(false);
    }
  }

  async function stopServer(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const next = await api.stopPostmanMockServer();
      setStatus(next);
      addToast("Mock server stopped");
    } catch (stopError) {
      const message = errorMessage(stopError);
      setError(message);
      addToast(message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function clearLogs(): Promise<void> {
    try {
      await api.clearPostmanMockServerLogs();
      logEpoch.current += 1;
      setLogs([]);
      addToast("Request log cleared");
    } catch (clearError) {
      addToast(errorMessage(clearError), "error");
    }
  }

  async function copyBaseUrl(): Promise<void> {
    const baseUrl = status?.baseUrl;
    if (!baseUrl) return;
    try {
      await api.copyText(baseUrl);
      addToast("Base URL copied");
    } catch (copyError) {
      addToast(errorMessage(copyError), "error");
    }
  }

  async function refresh(): Promise<void> {
    setBusy(true);
    try {
      for (const timer of saveTimers.current.values()) clearTimeout(timer);
      saveTimers.current.clear();
      const dirtyIds = [...dirtyCollections.current];
      dirtyCollections.current.clear();
      for (const id of dirtyIds) {
        const collection = collectionsRef.current.find(
          (candidate) => candidate.id === id,
        );
        if (collection) await api.savePostmanCollection(collection);
      }
      const [
        list,
        globalList,
        environmentList,
        environmentId,
        serverStatus,
        serverLogs,
      ] = await Promise.all([
        api.listPostmanCollections(),
        api.getPostmanGlobals(),
        api.getPostmanEnvironments(),
        api.getPostmanActiveEnvironmentId(),
        api.getPostmanMockServerStatus(),
        api.getPostmanMockServerLogs(),
      ]);
      collectionsRef.current = list;
      setCollections(list);
      setGlobals(globalList);
      setEnvironments(environmentList);
      setActiveEnvironmentId(environmentId);
      setStatus(serverStatus);
      setLogs(serverLogs);
      applySelection(list, selectedCollectionId);
      addToast("Reloaded");
    } catch (refreshError) {
      addToast(errorMessage(refreshError), "error");
    } finally {
      setBusy(false);
    }
  }

  const inputsDisabled = busy || isRunning;

  /**************************************************************************
   * Render
   **************************************************************************/

  return (
    <>
      <div className="app">
        <main className="workspace mock-server-workspace">
          <header className="ws-header">
            <div>
              <div className="mock-server-title-row">
                <span className="ws-title">Mock Server</span>
                {isRunning ? (
                  <span className="badge badge-green">Running</span>
                ) : (
                  <span className="badge badge-unknown">Stopped</span>
                )}
              </div>
              <div className="ws-sub">
                Serve saved response examples from a Postman collection over
                local HTTP.
              </div>
            </div>
            <div className="ws-actions">
              <button
                type="button"
                className="btn"
                onClick={() => void refresh()}
                disabled={busy}
              >
                Refresh
              </button>
              <button type="button" className="btn" onClick={onClose}>
                ← Product selection
              </button>
            </div>
          </header>

          <section className="mock-server-controls">
            <div className="mock-server-controls-grid">
              <label className="mock-server-field mock-server-field-collection">
                <span>Collection</span>
                <select
                  className="input"
                  value={selectedCollectionId ?? ""}
                  disabled={inputsDisabled}
                  onChange={(event) => {
                    setSelectedCollectionId(event.target.value || null);
                    setSelectedRequestId(null);
                    setSelectedExampleId(null);
                  }}
                >
                  {collections.length === 0 ? (
                    <option value="">No collections</option>
                  ) : (
                    collections.map((collection) => (
                      <option key={collection.id} value={collection.id}>
                        {collection.name}
                      </option>
                    ))
                  )}
                </select>
              </label>
              <label className="mock-server-field mock-server-field-host">
                <span>Host</span>
                <input
                  className="input mono"
                  value={host}
                  disabled={inputsDisabled}
                  placeholder={DEFAULT_MOCK_SERVER_HOST}
                  onChange={(event) => setHost(event.target.value)}
                />
              </label>
              <label className="mock-server-field mock-server-field-port">
                <span>Port</span>
                <input
                  className="input mono"
                  value={portInput}
                  disabled={inputsDisabled}
                  placeholder={String(DEFAULT_MOCK_SERVER_PORT)}
                  onChange={(event) => setPortInput(event.target.value)}
                />
              </label>
              <div className="mock-server-actions">
                {isRunning ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void stopServer()}
                    disabled={busy}
                  >
                    Stop server
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void startServer()}
                    disabled={busy || !selectedCollection}
                  >
                    Start server
                  </button>
                )}
              </div>
            </div>
            {isRunning && status?.baseUrl && (
              <div className="mock-server-running">
                <span className="muted">Base URL</span>
                <span className="mono mock-server-base-url">
                  {status.baseUrl}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void copyBaseUrl()}
                >
                  Copy URL
                </button>
                <span className="muted">
                  {shownRouteCount}{" "}
                  {plural(shownRouteCount, "route", "routes")} ·{" "}
                  {shownExampleCount}{" "}
                  {plural(shownExampleCount, "example", "examples")}
                </span>
              </div>
            )}
            {activeEnvironment && (
              <div className="muted mock-server-env">
                Active environment: {activeEnvironment.name}
              </div>
            )}
          </section>

          {error && (
            <div className="banner banner-error mock-server-error">{error}</div>
          )}

          {loading ? (
            <div className="empty-state postman-empty">
              <div className="empty-title">Loading collections…</div>
            </div>
          ) : collections.length === 0 ? (
            <div className="empty-state postman-empty">
              <div className="empty-title">No collections yet</div>
              <div>
                Open Postman mode to import or create a collection, then save
                response examples to serve here.
              </div>
              <div className="postman-empty-actions">
                <button type="button" className="btn" onClick={onClose}>
                  Back to product selection
                </button>
              </div>
            </div>
          ) : (
            <div className="mock-server-body">
              <aside className="mock-server-endpoints">
                <div className="mock-server-endpoints-head">
                  <span>Endpoints</span>
                  <span className="muted">{routes.length}</span>
                </div>
                {routes.length === 0 ? (
                  <div className="mock-server-empty-panel">
                    This collection has no requests with a URL yet.
                  </div>
                ) : (
                  <div className="mock-server-endpoint-list">
                    {routes.map((route) => {
                      const active = route.id === selectedRouteId;
                      const exampleCount = route.examples.length;
                      return (
                        <button
                          key={route.id}
                          type="button"
                          className={`mock-server-endpoint${active ? " active" : ""}`}
                          onClick={() => {
                            setSelectedRequestId(route.id);
                            setSelectedExampleId(null);
                            setTab("examples");
                          }}
                        >
                          <span className={methodClass(route.method)}>
                            {route.method}
                          </span>
                          <span className="mock-server-endpoint-main">
                            <span className="mono mock-server-endpoint-path">
                              {route.path}
                            </span>
                            <span className="muted mock-server-endpoint-name">
                              {route.requestName}
                              {route.graphql?.operationName
                                ? ` · ${route.graphql.operationName}`
                                : ""}
                            </span>
                          </span>
                          {route.graphql && (
                            <span
                              className="badge badge-unknown"
                              title={
                                route.graphql.operationName
                                  ? `GraphQL operation ${route.graphql.operationName}`
                                  : "GraphQL operation"
                              }
                            >
                              GraphQL
                            </span>
                          )}
                          {route.unresolved.length > 0 && (
                            <span
                              className="mock-server-unresolved"
                              title={`Unresolved variables: ${route.unresolved.join(", ")}`}
                            >
                              !
                            </span>
                          )}
                          <span
                            className={`badge ${exampleCount > 0 ? "badge-green" : "badge-yellow"}`}
                          >
                            {exampleCount}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="mock-server-hint">
                  Select an example with request headers{" "}
                  <code>{MOCK_RESPONSE_NAME_HEADER}</code>,{" "}
                  <code>{MOCK_RESPONSE_CODE_HEADER}</code> or{" "}
                  <code>{MOCK_RESPONSE_ID_HEADER}</code>. The first example is
                  served by default. GraphQL routes are matched by operation
                  name or query from the request body.
                </div>
              </aside>

              <section className="mock-server-detail">
                <nav
                  className="postman-editor-tabs mock-server-tabs"
                  aria-label="Mock server sections"
                >
                  <button
                    type="button"
                    className={`postman-editor-tab${tab === "examples" ? " active" : ""}`}
                    onClick={() => setTab("examples")}
                  >
                    Examples
                  </button>
                  <button
                    type="button"
                    className={`postman-editor-tab${tab === "logs" ? " active" : ""}`}
                    onClick={() => setTab("logs")}
                  >
                    Request log ({logs.length})
                  </button>
                </nav>

                {tab === "logs" ? (
                  <div className="mock-server-logs">
                    <div className="mock-server-logs-head">
                      <div>
                        <div className="mock-server-logs-title">
                          Request log
                        </div>
                        <div className="muted">
                          Requests handled since the server started.
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void clearLogs()}
                        disabled={logs.length === 0}
                      >
                        Clear log
                      </button>
                    </div>
                    {logs.length === 0 ? (
                      <div className="empty-state postman-empty">
                        <div className="empty-title">No requests yet</div>
                        <div>
                          Requests made to{" "}
                          {status?.baseUrl ?? "the mock server"} will appear
                          here.
                        </div>
                      </div>
                    ) : (
                      <div className="mock-server-logs-scroll">
                        <table className="table mock-server-log-table">
                          <thead>
                            <tr>
                              <th>Time</th>
                              <th>Method</th>
                              <th>Path</th>
                              <th>Status</th>
                              <th>Response</th>
                              <th>Duration</th>
                            </tr>
                          </thead>
                          <tbody>
                            {logs.map((entry) => (
                              <tr key={entry.id}>
                                <td className="mono muted">
                                  {new Date(entry.timestamp).toLocaleTimeString()}
                                </td>
                                <td>
                                  <span className={methodClass(entry.method)}>
                                    {entry.method}
                                  </span>
                                </td>
                                <td
                                  className="mono mock-server-log-path"
                                  title={entry.url}
                                >
                                  {entry.url}
                                </td>
                                <td>
                                  <span
                                    className={`badge ${entry.status < 400 ? "badge-green" : "badge-red"}`}
                                  >
                                    {entry.status}
                                  </span>
                                </td>
                                <td className="mock-server-log-result">
                                  {entry.matched
                                    ? [
                                        entry.routeName ?? entry.routeId ?? "",
                                        entry.exampleName ?? "",
                                      ]
                                        .filter((part) => part !== "")
                                        .join(" · ")
                                    : entry.error ?? "unmatched"}
                                </td>
                                <td className="mono muted">
                                  {entry.durationMs} ms
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : selectedRoute === null ? (
                  <div className="empty-state postman-empty">
                    <div className="empty-title">Select an endpoint</div>
                    <div>
                      Pick a request on the left to edit its mock response
                      examples.
                    </div>
                  </div>
                ) : (
                  <div className="mock-server-example-pane">
                    <div className="mock-server-route-head">
                      <span className={methodClass(selectedRoute.method)}>
                        {selectedRoute.method}
                      </span>
                      <span className="mono mock-server-route-path">
                        {selectedRoute.path}
                      </span>
                      <span className="muted">{selectedRoute.requestName}</span>
                      {selectedRoute.graphql && (
                        <span className="badge badge-unknown">
                          GraphQL
                          {selectedRoute.graphql.operationName
                            ? ` · ${selectedRoute.graphql.operationName}`
                            : ""}
                        </span>
                      )}
                      {selectedRoute.unresolved.length > 0 && (
                        <span className="badge badge-yellow">
                          unresolved: {selectedRoute.unresolved.join(", ")}
                        </span>
                      )}
                    </div>

                    <div className="mock-server-example-bar">
                      {selectedRoute.examples.length === 0 ? (
                        <span className="muted">No examples yet</span>
                      ) : (
                        <select
                          className="input mock-server-example-select"
                          value={selectedExample?.id ?? ""}
                          onChange={(event) =>
                            setSelectedExampleId(event.target.value)
                          }
                        >
                          {selectedRoute.examples.map((example) => (
                            <option key={example.id} value={example.id}>
                              {example.name} · {example.status}
                            </option>
                          ))}
                        </select>
                      )}
                      <span className="spacer" />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={addExample}
                      >
                        Add example
                      </button>
                      {selectedExample && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            setConfirmExampleId(selectedExample.id)
                          }
                        >
                          Delete example
                        </button>
                      )}
                    </div>

                    {selectedExample === null ? (
                      <div className="empty-state postman-empty">
                        <div className="empty-title">No examples yet</div>
                        <div>
                          Add a saved response example to serve for{" "}
                          {selectedRoute.method} {selectedRoute.path}.
                        </div>
                        <div className="postman-empty-actions">
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={addExample}
                          >
                            Add example
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mock-server-example-editor">
                        <div className="mock-server-form-row">
                          <label className="mock-server-field mock-server-field-grow">
                            <span>Example name</span>
                            <input
                              className="input"
                              value={selectedExample.name}
                              onChange={(event) =>
                                updateExample(
                                  selectedRoute,
                                  selectedExample.id,
                                  { name: event.target.value },
                                )
                              }
                            />
                          </label>
                          <label className="mock-server-field mock-server-field-status">
                            <span>Status code</span>
                            <input
                              className="input mono"
                              type="number"
                              min={200}
                              max={599}
                              value={selectedExample.status}
                              onChange={(event) => {
                                if (event.target.value === "") return;
                                const value = Number(event.target.value);
                                if (!Number.isFinite(value)) return;
                                updateExample(
                                  selectedRoute,
                                  selectedExample.id,
                                  { status: value },
                                );
                              }}
                            />
                          </label>
                          <label className="mock-server-field mock-server-field-status-text">
                            <span>Status text</span>
                            <input
                              className="input"
                              value={selectedExample.statusText}
                              placeholder="OK"
                              onChange={(event) =>
                                updateExample(
                                  selectedRoute,
                                  selectedExample.id,
                                  { statusText: event.target.value },
                                )
                              }
                            />
                          </label>
                        </div>

                        <div className="mock-server-headers">
                          <div className="mock-server-section-label">
                            Response headers
                          </div>
                          {selectedExample.headers.length === 0 ? (
                            <div className="muted mock-server-headers-empty">
                              No headers. Content-Type is inferred from the
                              body when omitted.
                            </div>
                          ) : (
                            <div className="mock-kv-editor">
                              {selectedExample.headers.map((header, index) => (
                                <div className="mock-kv-row" key={index}>
                                  <input
                                    className="input mono"
                                    placeholder="Header"
                                    value={header.key}
                                    onChange={(event) =>
                                      updateHeaderAt(
                                        selectedRoute,
                                        selectedExample,
                                        index,
                                        { key: event.target.value },
                                      )
                                    }
                                  />
                                  <input
                                    className="input mono"
                                    placeholder="Value"
                                    value={header.value}
                                    onChange={(event) =>
                                      updateHeaderAt(
                                        selectedRoute,
                                        selectedExample,
                                        index,
                                        { value: event.target.value },
                                      )
                                    }
                                  />
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    title="Remove header"
                                    onClick={() =>
                                      removeHeaderAt(
                                        selectedRoute,
                                        selectedExample,
                                        index,
                                      )
                                    }
                                  >
                                    ✕
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => addHeader(selectedRoute, selectedExample)}
                          >
                            + Add header
                          </button>
                        </div>

                        <label className="mock-server-binary">
                          <input
                            type="checkbox"
                            checked={selectedExample.binary}
                            onChange={(event) =>
                              updateExample(
                                selectedRoute,
                                selectedExample.id,
                                { binary: event.target.checked },
                              )
                            }
                          />
                          Binary body (stored as base64)
                        </label>

                        <label className="mock-server-field mock-server-field-body">
                          <span>Response body</span>
                          <textarea
                            className="input mono mock-server-body"
                            value={selectedExample.body}
                            spellCheck={false}
                            placeholder={
                              selectedExample.binary
                                ? "Base64 encoded body"
                                : '{\n  "message": "ok"\n}'
                            }
                            onChange={(event) =>
                              updateExample(
                                selectedRoute,
                                selectedExample.id,
                                { body: event.target.value },
                              )
                            }
                          />
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>

      {pendingDeleteExample && selectedRoute && (
        <ConfirmDialog
          title="Delete example"
          message={`Delete "${pendingDeleteExample.name}" from "${selectedRoute.requestName}"?`}
          confirmLabel="Delete"
          danger
          onConfirm={() =>
            deleteExample(selectedRoute, pendingDeleteExample.id)
          }
          onCancel={() => setConfirmExampleId(null)}
        />
      )}
    </>
  );
}
