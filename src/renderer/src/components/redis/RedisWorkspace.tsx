import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  RedisClusterNodeInfo,
  RedisConnectionInput,
  RedisKeyDetail,
  RedisKeyEntry,
  RedisKeySaveInput,
  RedisServerInfo,
  StoredRedisConnection,
} from "../../../../shared/types";
import { api, errorMessage } from "../../api";
import { CommandPalettePanel, useRedisPaletteCommands } from "../CommandPalette";
import { useApp } from "../../store";
import { addToast } from "../../toasts";
import { readLastActiveId, writeLastActiveId } from "../../lastActiveId";
import { shareConnection, decodeFromBase64 } from "../../share";
import { ImportDialog } from "../ImportDialog";
import { ToolsDialog } from "../ToolsDialog";
import { ConfirmDialog } from "../ConfirmDialog";
import { REDIS_COMMANDS } from "./constants";
import { connectionAddress, mergeKeyPages } from "./utils";
import type { RedisTab } from "./types";
import { RedisConnectionForm } from "./RedisConnectionForm";
import { RedisKeyEditor, type KeyEditorState } from "./RedisKeyEditor";
import { RedisTtlDialog } from "./RedisTtlDialog";
import { RedisRenameDialog } from "./RedisRenameDialog";
import { RedisKeysPanel } from "./RedisKeysPanel";
import { RedisConsolePanel, type RedisConsoleEntry } from "./RedisConsolePanel";
import { RedisServerPanel } from "./RedisServerPanel";
import { RedisClusterPanel } from "./RedisClusterPanel";

export function RedisWorkspace({ onClose }: { onClose: () => void }) {
  const [connections, setConnections] = useState<StoredRedisConnection[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<RedisTab>("keys");
  const [keys, setKeys] = useState<RedisKeyEntry[]>([]);
  const [keyPattern, setKeyPattern] = useState("");
  const [scanMatch, setScanMatch] = useState("*");
  const [cursor, setCursor] = useState("");
  const [selectedKey, setSelectedKey] = useState<RedisKeyDetail | null>(null);
  const [server, setServer] = useState<RedisServerInfo | null>(null);
  const [command, setCommand] = useState("");
  const [activeCommandSuggestion, setActiveCommandSuggestion] = useState(0);
  const [commandSuggestionsDismissed, setCommandSuggestionsDismissed] =
    useState(false);
  const [commandOutput, setCommandOutput] = useState<RedisConsoleEntry[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [keyTreeTop, setKeyTreeTop] = useState(0);
  const [keyTreeHeight, setKeyTreeHeight] = useState(600);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingServer, setLoadingServer] = useState(false);
  const [runningCommand, setRunningCommand] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<KeyEditorState | null>(null);
  const [connectionEditor, setConnectionEditor] = useState<
    StoredRedisConnection | null | undefined
  >(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [selectedDb, setSelectedDb] = useState(0);
  const [clusterNodes, setClusterNodes] = useState<RedisClusterNodeInfo[] | null>(null);
  const [loadingCluster, setLoadingCluster] = useState(false);
  const [ttlDialogOpen, setTtlDialogOpen] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);
  const theme = useApp((s) => s.theme);
  const toggleTheme = useApp((s) => s.toggleTheme);
  const keyRequest = useRef(0);
  const detailRequest = useRef(0);
  const serverRequest = useRef(0);
  const commandInput = useRef<HTMLInputElement>(null);

  const active =
    connections.find((connection) => connection.id === activeId) ?? null;
  const commandPrefix = command.match(/^\s*(\S+)$/)?.[1] ?? null;
  const commandSuggestions = useMemo(
    () =>
      commandPrefix && !commandSuggestionsDismissed
        ? REDIS_COMMANDS.filter(([name]) =>
            name.startsWith(commandPrefix.toUpperCase()),
          ).slice(0, 8)
        : [],
    [commandPrefix, commandSuggestionsDismissed],
  );

  useEffect(() => {
    if (tab !== "keys") return;
    setKeyTreeTop(0);
  }, [tab]);

  function completeCommand(name: string): void {
    const leadingWhitespace = command.match(/^\s*/)?.[0] ?? "";
    const completed = `${leadingWhitespace}${name} `;
    setCommand(completed);
    setActiveCommandSuggestion(0);
    setCommandSuggestionsDismissed(false);
    requestAnimationFrame(() => {
      commandInput.current?.focus();
      commandInput.current?.setSelectionRange(
        completed.length,
        completed.length,
      );
    });
  }

  const reloadKeys = useCallback(
    async (
      connectionId: string,
      append = false,
      filter = keyPattern,
    ): Promise<void> => {
      const request = ++keyRequest.current;
      const pattern = filter.trim();
      const match = append
        ? scanMatch
        : pattern
          ? pattern.includes("*") || pattern.includes("?")
            ? pattern
            : `*${pattern}*`
          : "*";
      const requestCursor = append ? cursor : "";
      setLoadingKeys(true);
      setError(null);
      if (!append) {
        setScanMatch(match);
        setKeys([]);
        setCursor("");
        setExpandedFolders(new Set());
        setKeyTreeTop(0);
        setSelectedKey(null);
        detailRequest.current += 1;
      }
      try {
        const result = await api.scanRedisKeys(connectionId, {
          pattern: match,
          cursor: requestCursor,
          count: 200,
        });
        if (request !== keyRequest.current) return;
        setKeys((previous) =>
          mergeKeyPages(append ? previous : [], result.keys),
        );
        setCursor(result.cursor);
      } catch (reason) {
        if (request === keyRequest.current) setError(errorMessage(reason));
      } finally {
        if (request === keyRequest.current) setLoadingKeys(false);
      }
    },
    [scanMatch, cursor, keyPattern],
  );

  const loadServer = useCallback(
    async (connectionId: string): Promise<void> => {
      const request = ++serverRequest.current;
      setLoadingServer(true);
      try {
        const result = await api.fetchRedisServerInfo(connectionId);
        if (request === serverRequest.current) setServer(result);
      } catch (reason) {
        if (request === serverRequest.current) setError(errorMessage(reason));
      } finally {
        if (request === serverRequest.current) setLoadingServer(false);
      }
    },
    [],
  );

  const reloadKeysRef = useRef(reloadKeys);
  const loadServerRef = useRef(loadServer);
  reloadKeysRef.current = reloadKeys;
  loadServerRef.current = loadServer;

  const loadCluster = useCallback(
    async (connectionId: string): Promise<void> => {
      if (!active || active.topology !== "cluster") return;
      setLoadingCluster(true);
      try {
        const result = await api.fetchRedisClusterNodes(connectionId);
        setClusterNodes(result);
      } catch (reason) {
        setError(errorMessage(reason));
      } finally {
        setLoadingCluster(false);
      }
    },
    [active],
  );

  const activate = useCallback(
    async (
      connectionId: string,
      config?: StoredRedisConnection,
    ): Promise<void> => {
      keyRequest.current += 1;
      detailRequest.current += 1;
      serverRequest.current += 1;
      const cfg = config ?? connections.find((c) => c.id === connectionId);
      const initialDb = cfg?.db ?? 0;
      setActiveId(connectionId);
      setSelectedDb(initialDb);
      setTab("keys");
      setServer(null);
      setClusterNodes(null);
      setSelectedKey(null);
      setCommandOutput([]);
      // SELECT mutates the cached connection, so re-apply the configured
      // database before reading keys; otherwise a database picked on a
      // previous visit would leak into this one. Cluster has a single
      // implicit database, so SELECT does not apply there.
      if (cfg?.topology !== "cluster") {
        await api.selectRedisDb(connectionId, initialDb).catch(() => {});
      }
      await Promise.all([reloadKeys(connectionId), loadServer(connectionId)]);
    },
    [reloadKeys, loadServer, connections],
  );

  useEffect(() => {
    if (activeId) writeLastActiveId("redis", activeId);
  }, [activeId]);

  useEffect(() => {
    void api
      .listRedisConnections()
      .then((items) => {
        setConnections(items);
        const lastId = readLastActiveId("redis");
        const initialId =
          items.find((c) => c.id === lastId)?.id ?? items[0]?.id ?? null;
        if (initialId) {
          const initial = items.find((c) => c.id === initialId);
          setActiveId(initialId);
          setSelectedDb(initial?.db ?? 0);
          const resync =
            initial && initial.topology !== "cluster"
              ? api.selectRedisDb(initialId, initial.db).catch(() => {})
              : Promise.resolve();
          void resync.then(() => {
            void reloadKeysRef.current(initialId);
            void loadServerRef.current(initialId);
          });
        }
      })
      .catch((reason: unknown) => setError(errorMessage(reason)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      } else if ((mod && e.key.toLowerCase() === "r") || e.key === "F5") {
        e.preventDefault();
        if (!active) return;
        if (tab === "keys") void reloadKeys(active.id);
        else if (tab === "server") void loadServer(active.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, tab, reloadKeys, loadServer]);

  async function saveConnection(input: RedisConnectionInput): Promise<void> {
    const saved = await api.saveRedisConnection(input);
    const next = await api.listRedisConnections();
    setConnections(next);
    setConnectionEditor(undefined);
    await activate(saved.id, saved);
  }

  function removeConnection(connection: StoredRedisConnection): void {
    setConfirmState({
      title: "Delete connection",
      message: `Delete Redis connection "${connection.name}"?`,
      confirmLabel: "Delete",
      onConfirm: () => {
        setConfirmState(null);
        void performRemoveConnection(connection);
      },
    });
  }

  async function performRemoveConnection(
    connection: StoredRedisConnection,
  ): Promise<void> {
    try {
      await api.deleteRedisConnection(connection.id);
      const next = await api.listRedisConnections();
      setConnections(next);
      if (activeId === connection.id) {
        if (next[0]) await activate(next[0].id, next[0]);
        else {
          keyRequest.current += 1;
          detailRequest.current += 1;
          serverRequest.current += 1;
          setActiveId(null);
          setKeys([]);
          setSelectedKey(null);
          setServer(null);
        }
      }
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function handleImportRedis(base64: string): Promise<void> {
    try {
      const decoded = decodeFromBase64(base64) as Record<string, unknown>;
      if (
        !decoded ||
        typeof decoded.name !== "string" ||
        typeof decoded.host !== "string"
      ) {
        addToast("Invalid Redis connection config", "error");
        return;
      }
      const { id, createdAt, updatedAt, ...rest } = decoded;
      await saveConnection(rest as unknown as RedisConnectionInput);
      addToast("Redis connection imported", "success");
    } catch (e) {
      addToast(`Import failed: ${errorMessage(e)}`, "error");
    }
  }

  async function selectKey(key: string): Promise<void> {
    if (!active) return;
    const request = ++detailRequest.current;
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await api.getRedisKey(active.id, key);
      if (request === detailRequest.current) setSelectedKey(detail);
    } catch (reason) {
      if (request === detailRequest.current) setError(errorMessage(reason));
    } finally {
      if (request === detailRequest.current) setLoadingDetail(false);
    }
  }

  async function saveKey(input: RedisKeySaveInput): Promise<void> {
    if (!active) return;
    await api.saveRedisKey(active.id, input);
    setEditor(null);
    await reloadKeys(active.id);
    await selectKey(input.key);
  }

  function deleteKey(key: string): void {
    if (!active) return;
    setConfirmState({
      title: "Delete key",
      message: `Delete Redis key "${key}"?`,
      confirmLabel: "Delete",
      onConfirm: () => {
        setConfirmState(null);
        void performDeleteKey(key);
      },
    });
  }

  async function performDeleteKey(key: string): Promise<void> {
    if (!active) return;
    try {
      await api.deleteRedisKey(active.id, key);
      setSelectedKey(null);
      await reloadKeys(active.id);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function handleSetTtl(ttlMs: number): Promise<void> {
    if (!active || !selectedKey) return;
    await api.setRedisKeyTtl(active.id, selectedKey.key, ttlMs);
    setTtlDialogOpen(false);
    await selectKey(selectedKey.key);
    addToast("TTL updated", "success");
  }

  async function handleRename(newKey: string): Promise<void> {
    if (!active || !selectedKey || !newKey.trim()) return;
    await api.renameRedisKey(active.id, selectedKey.key, newKey.trim());
    setRenameDialogOpen(false);
    setSelectedKey(null);
    await reloadKeys(active.id);
    addToast("Key renamed", "success");
  }

  async function executeCommand(): Promise<void> {
    if (!active || !command.trim()) return;
    const submitted = command;
    setRunningCommand(true);
    setError(null);
    try {
      const result = await api.runRedisCommand(active.id, submitted);
      setCommandOutput((previous) =>
        [...previous, { command: submitted, result }].slice(-100),
      );
    } catch (reason) {
      const message = errorMessage(reason);
      setCommandOutput((previous) =>
        [
          ...previous,
          { command: submitted, result: null, error: message },
        ].slice(-100),
      );
    } finally {
      setRunningCommand(false);
    }
  }

  function openCreateKey(): void {
    setEditor({ key: "", type: "string", value: '""', ttlMs: -1 });
  }

  function openEditKey(detail: RedisKeyDetail): void {
    if (detail.type === "stream" || detail.type === "other") return;
    setEditor({
      key: detail.key,
      type: detail.type,
      value: JSON.stringify(detail.value, null, 2),
      ttlMs: detail.ttlMs,
    });
  }

  const handleLoadMoreKeys = useMemo(() => {
    if (!active || tab !== "keys") return undefined;
    return () => void reloadKeys(active.id, true);
  }, [active, tab, reloadKeys]);

  const handleToggleFolder = useCallback((fullKey: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(fullKey)) next.delete(fullKey);
      else next.add(fullKey);
      return next;
    });
  }, []);

  const handleTreeScroll = useCallback((top: number, height: number) => {
    setKeyTreeTop(top);
    setKeyTreeHeight(height);
  }, []);

  const paletteCommands = useRedisPaletteCommands({
    connections,
    activeId,
    onSelectConnection: useCallback(
      (id: string) => void activate(id),
      [activate],
    ),
    tab,
    onSetTab: setTab,
    onRefresh: useCallback(() => {
      if (!active) return;
      if (tab === "keys") void reloadKeys(active.id);
      else if (tab === "server") void loadServer(active.id);
    }, [active, tab, reloadKeys, loadServer]),
    onNewConnection: useCallback(
      () => setConnectionEditor(null),
      [setConnectionEditor],
    ),
    onLoadMoreKeys: handleLoadMoreKeys,
    onClearConsole: useCallback(() => setCommandOutput([]), [setCommandOutput]),
    onFocusCommandInput: useCallback(() => commandInput.current?.focus(), []),
    onBackToPicker: onClose,
    onExportConnections: async () => {
      const path = await api.exportRedisConnections();
      if (path) addToast(`Connections exported to ${path}`, "success");
    },
    onImportConnections: async () => {
      const result = await api.importRedisConnections();
      if (result.length > 0)
        addToast(`${result.length} connections imported`, "success");
    },
  });

  return (
    <div className="app">
      <aside className="sidebar redis-sidebar">
        <div className="sidebar-header">
          <span className="logo">◈</span> Redis Browser
          <span className="spacer" />
          <button
            className="icon-btn"
            title="Command palette (Ctrl+K)"
            onClick={() => setPaletteOpen(true)}
          >
            ⌘K
          </button>
          <button
            className="icon-btn"
            title={
              theme === "dark"
                ? "Switch to light theme"
                : "Switch to dark theme"
            }
            onClick={toggleTheme}
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
        </div>
        <div className="product-row">
          <button className="btn btn-block" onClick={onClose}>
            ← Product selection
          </button>
          <button
            className="btn tools-btn"
            title="Tools (date & time formats)"
            onClick={() => setToolsOpen(true)}
          >
            ⚙
          </button>
        </div>
        <div className="sidebar-label">Redis connections</div>
        <div className="conn-list">
          {connections.map((connection) => (
            <div
              key={connection.id}
              className={`conn-item${connection.id === activeId ? " active" : ""}`}
              onClick={() => void activate(connection.id)}
            >
              <span
                className={`dot dot-${connection.id === activeId ? "green" : "unknown"}`}
              />
              <div className="conn-meta">
                <div className="conn-name">{connection.name}</div>
                <div className="conn-url">{connectionAddress(connection)}</div>
              </div>
              <div className="conn-actions">
                <button
                  title="Share"
                  onClick={(event) => {
                    event.stopPropagation();
                    void shareConnection(connection);
                  }}
                >
                  ⎘
                </button>
                <button
                  title="Edit"
                  onClick={(event) => {
                    event.stopPropagation();
                    setConnectionEditor(connection);
                  }}
                >
                  ✎
                </button>
                <button
                  title="Delete"
                  onClick={(event) => {
                    event.stopPropagation();
                    void removeConnection(connection);
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
          {connections.length === 0 && (
            <div className="conn-empty">No Redis connections</div>
          )}
        </div>
        <div style={{ display: "flex", gap: "6px" }}>
          <button
            className="btn btn-primary btn-block"
            onClick={() => setConnectionEditor(null)}
          >
            + Add
          </button>
          <button
            className="btn btn-block"
            onClick={() => setImportOpen(true)}
          >
            Import
          </button>
        </div>
      </aside>

      <main className="workspace redis-workspace">
        <header className="ws-header">
          <div className="ws-header-title">
            <h1 className="ws-title">{active?.name ?? "Redis"}</h1>
            <div className="ws-sub">
              {active
                ? connectionAddress(active)
                : "Connect to Redis to browse and edit keys."}
            </div>
          </div>
          {active && (
            <div className="ws-actions">
              <button
                className="btn"
                onClick={() => {
                  if (tab === "keys") void reloadKeys(active.id);
                  else void loadServer(active.id);
                }}
                disabled={loadingKeys || loadingServer}
              >
                {loadingKeys || loadingServer ? "Loading…" : "Refresh"}
              </button>
            </div>
          )}
        </header>

        {error && (
          <div className="banner banner-error redis-error">{error}</div>
        )}
        {!active ? (
          <div className="empty-state redis-empty">
            <div className="empty-title">No Redis connection selected</div>
            <div>
              Add a standalone, Cluster, or Sentinel connection to get started.
            </div>
            <button
              className="btn btn-primary"
              onClick={() => setConnectionEditor(null)}
            >
              + Add Redis connection
            </button>
          </div>
        ) : (
          <>
            <nav className="redis-tabs" aria-label="Redis views">
              {(
                [
                  "keys",
                  "console",
                  "server",
                  ...(active?.topology === "cluster" ? (["cluster"] as const) : []),
                ] as const
              ).map((view) => (
                <button
                  key={view}
                  className={`redis-tab${tab === view ? " active" : ""}`}
                  onClick={() => {
                    if (view === "keys") setKeyTreeTop(0);
                    if (view === "cluster" && active) void loadCluster(active.id);
                    setTab(view);
                  }}
                >
                  {view === "keys"
                    ? "Keys"
                    : view === "console"
                      ? "Console"
                      : view === "server"
                        ? "Server info"
                        : "Cluster"}
                </button>
              ))}
            </nav>
            {tab === "keys" && active?.topology === "standalone" && (
              <div className="redis-db-bar">
                <span className="muted">Database</span>
                <select
                  className="input"
                  value={selectedDb}
                  onChange={(e) => {
                    const db = Number(e.target.value);
                    setSelectedDb(db);
                    void api
                      .selectRedisDb(active.id, db)
                      .catch(() => {})
                      .then(() => reloadKeys(active.id, false, keyPattern));
                  }}
                >
                  {Array.from({ length: 16 }, (_, i) => (
                    <option key={i} value={i}>
                      DB {i}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {tab === "keys" && (
              <RedisKeysPanel
                keys={keys}
                separator={active?.separator ?? ":"}
                selectedKey={selectedKey}
                loadingKeys={loadingKeys}
                loadingDetail={loadingDetail}
                keyPattern={keyPattern}
                onChangePattern={setKeyPattern}
                onSearch={() => void reloadKeys(active.id, false, keyPattern)}
                cursor={cursor}
                expandedFolders={expandedFolders}
                onToggleFolder={handleToggleFolder}
                treeTop={keyTreeTop}
                treeHeight={keyTreeHeight}
                onTreeScroll={handleTreeScroll}
                onSelectKey={(key) => void selectKey(key)}
                onLoadMore={() => void reloadKeys(active.id, true)}
                onCreateKey={openCreateKey}
                onEditKey={openEditKey}
                onDeleteKey={(key) => void deleteKey(key)}
                onOpenTtl={() => setTtlDialogOpen(true)}
                onOpenRename={() => setRenameDialogOpen(true)}
              />
            )}

            {tab === "console" && (
              <RedisConsolePanel
                command={command}
                onChangeCommand={(value) => {
                  setCommand(value);
                  setActiveCommandSuggestion(0);
                  setCommandSuggestionsDismissed(false);
                }}
                suggestions={commandSuggestions}
                activeSuggestion={activeCommandSuggestion}
                onChangeActiveSuggestion={setActiveCommandSuggestion}
                onDismissSuggestions={() => setCommandSuggestionsDismissed(true)}
                onCompleteCommand={completeCommand}
                inputRef={commandInput}
                runningCommand={runningCommand}
                output={commandOutput}
                onRun={() => void executeCommand()}
                onClear={() => setCommandOutput([])}
              />
            )}

            {tab === "server" && (
              <RedisServerPanel server={server} loadingServer={loadingServer} />
            )}

            {tab === "cluster" && (
              <RedisClusterPanel
                clusterNodes={clusterNodes}
                loadingCluster={loadingCluster}
              />
            )}
          </>
        )}
      </main>
      {connectionEditor !== undefined && (
        <RedisConnectionForm
          key={connectionEditor?.id ?? "new"}
          connection={connectionEditor}
          onClose={() => setConnectionEditor(undefined)}
          onSave={saveConnection}
        />
      )}
      {editor && (
        <RedisKeyEditor
          key={`${editor.key}-${editor.type}`}
          initial={editor}
          onClose={() => setEditor(null)}
          onSave={saveKey}
        />
      )}
      {importOpen && (
        <ImportDialog
          title="Import Redis connection"
          onImport={(base64) => void handleImportRedis(base64)}
          onClose={() => setImportOpen(false)}
        />
      )}
      {ttlDialogOpen && selectedKey && (
        <RedisTtlDialog
          key={selectedKey.key}
          currentTtlMs={selectedKey.ttlMs}
          onClose={() => setTtlDialogOpen(false)}
          onSave={handleSetTtl}
        />
      )}
      {renameDialogOpen && selectedKey && (
        <RedisRenameDialog
          key={selectedKey.key}
          initialValue={selectedKey.key}
          onClose={() => setRenameDialogOpen(false)}
          onRename={handleRename}
        />
      )}
      <CommandPalettePanel
        commands={paletteCommands}
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
      />
      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}
      <ToolsDialog open={toolsOpen} onClose={() => setToolsOpen(false)} />
    </div>
  );
}
