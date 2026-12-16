import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../../store";
import { loadWorkspace, saveWorkspace, DEFAULT_QUERY } from "../../queryTabs";
import type { StoredQueryTab } from "../../queryTabs";
import { QueryTabView } from "./QueryTabView";
import { QueryHelpDialog } from "./QueryHelpDialog";

interface QueryTabState {
  id: string;
  title: string;
  /** Selected index pattern (persisted per connection). */
  index: string;
  /** Query editor text (persisted per connection). */
  text: string;
}

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `qtab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** Next free "Query N" title, accounting for the tabs already open. */
function nextTitle(tabs: QueryTabState[]): string {
  const used = new Set(tabs.map((t) => t.title));
  let n = tabs.length + 1;
  while (used.has(`Query ${n}`)) n += 1;
  return `Query ${n}`;
}

function newTab(tabs: QueryTabState[]): QueryTabState {
  return { id: newId(), title: nextTitle(tabs), index: "", text: DEFAULT_QUERY };
}

/** Rebuild the persisted workspace for a connection, or a fresh single tab. */
function restoreTabs(connectionId: string | null): {
  tabs: QueryTabState[];
  activeTabId: string;
} {
  const stored = connectionId ? loadWorkspace(connectionId) : null;
  if (stored && stored.tabs.length > 0) {
    const tabs: QueryTabState[] = stored.tabs.map((t: StoredQueryTab) => ({
      id: t.id,
      title: t.title,
      index: t.index,
      text: t.text,
    }));
    const activeTabId = tabs.some((t) => t.id === stored.activeTabId)
      ? stored.activeTabId
      : tabs[0].id;
    return { tabs, activeTabId };
  }
  const first = newTab([]);
  return { tabs: [first], activeTabId: first.id };
}

/**
 * Query console tab manager: owns the tab strip and keeps every tab
 * mounted (hidden via CSS when inactive) so background tabs keep their
 * state and in-flight requests are not interrupted.
 *
 * The whole tab workspace (open tabs, their index and query text) is
 * persisted per connection and restored when that connection is opened.
 *
 * Hotkeys: Ctrl+Alt+T — new tab, Ctrl+Alt+W — close the current tab.
 */
export function QueryPanel() {
  const activeId = useApp((s) => s.activeId);
  const queryIndexRequest = useApp((s) => s.queryIndexRequest);
  const clearQueryIndexRequest = useApp((s) => s.clearQueryIndexRequest);

  const initial = useRef<{
    tabs: QueryTabState[];
    activeTabId: string;
  } | null>(null);
  if (initial.current === null) {
    // QueryPanel is keyed by connection id in Workspace, so this runs once
    // per opened connection and restores its saved workspace.
    initial.current = restoreTabs(activeId);
  }

  const [tabs, setTabs] = useState<QueryTabState[]>(initial.current.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(
    initial.current.activeTabId,
  );
  const [helpOpen, setHelpOpen] = useState(false);

  // Always-available snapshot for synchronous saves on window close.
  const latest = useRef({ tabs, activeTabId });
  latest.current = { tabs, activeTabId };

  // Persist the workspace (debounced) whenever tabs change.
  useEffect(() => {
    if (!activeId) return;
    const timer = setTimeout(() => {
      saveWorkspace(activeId, { tabs, activeTabId });
    }, 250);
    return () => clearTimeout(timer);
  }, [activeId, tabs, activeTabId]);

  // Flush the latest workspace synchronously when the app/window closes so
  // the last edits are never lost to a pending debounce.
  useEffect(() => {
    if (!activeId) return;
    const flush = (): void => saveWorkspace(activeId, latest.current);
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [activeId]);

  const addTab = useCallback(() => {
    setTabs((prev) => {
      const tab = newTab(prev);
      setActiveTabId(tab.id);
      return [...prev, tab];
    });
  }, []);

  const closeTab = useCallback(
    (tabId: string) => {
      // The last tab stays open — its close button is hidden anyway.
      if (tabs.length <= 1) return;
      const idx = tabs.findIndex((t) => t.id === tabId);
      if (idx < 0) return;
      const next = tabs.filter((t) => t.id !== tabId);
      setTabs(next);
      // Closing the active tab switches to a neighbor.
      if (activeTabId === tabId) {
        setActiveTabId((next[idx] ?? next[idx - 1]).id);
      }
    },
    [tabs, activeTabId],
  );

  // Global hotkeys: Ctrl+Alt+T new tab, Ctrl+Alt+W close current.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (!(e.ctrlKey && e.altKey)) return;
      if (e.code === "KeyT") {
        e.preventDefault();
        addTab();
      } else if (e.code === "KeyW") {
        e.preventDefault();
        closeTab(activeTabId);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addTab, closeTab, activeTabId]);

  /** Title updates from a tab: index pattern after a successful run. */
  const onTitle = useCallback((tabId: string, title: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, title } : t)),
    );
  }, []);

  /** Editor content updates from a tab: keep them for persistence. */
  const onContentChange = useCallback(
    (tabId: string, index: string, text: string) => {
      setTabs((prev) => {
        const current = prev.find((t) => t.id === tabId);
        if (current && current.index === index && current.text === text) {
          return prev;
        }
        return prev.map((t) => (t.id === tabId ? { ...t, index, text } : t));
      });
    },
    [],
  );

  return (
    <div className="query-console">
      <div className="qtab-bar">
        {tabs.map((t) => (
          <div
            key={t.id}
            className={`qtab${t.id === activeTabId ? " active" : ""}`}
            onClick={() => setActiveTabId(t.id)}
            title={t.title}
          >
            <span className="qtab-title">{t.title}</span>
            {tabs.length > 1 && (
              <button
                className="qtab-close"
                title="Close tab"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t.id);
                }}
              >
                ✕
              </button>
            )}
          </div>
        ))}
        <button
          className="btn qtab-add"
          onClick={addTab}
          title="New query tab (Ctrl+Alt+T)"
        >
          +
        </button>
        <button
          className="btn qtab-help"
          onClick={() => setHelpOpen(true)}
          title="Query DSL syntax help"
        >
          Help
        </button>
      </div>

      {tabs.map((t) => (
        <div
          key={t.id}
          className={t.id === activeTabId ? "qtab-panel" : "qtab-panel hidden"}
        >
          <QueryTabView
            tabId={t.id}
            initialIndex={t.index}
            initialText={t.text}
            onTitle={onTitle}
            onContentChange={onContentChange}
            indexRequest={t.id === activeTabId ? queryIndexRequest : null}
            onIndexRequestHandled={clearQueryIndexRequest}
          />
        </div>
      ))}
      {helpOpen && <QueryHelpDialog onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
