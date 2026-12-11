import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  SearchHit,
  SearchResults,
  MsearchResults,
} from "../../../../shared/types";
import { collectColumns } from "../../../../shared/csv";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import {
  clearHistory,
  loadHistory,
  loadSnippets,
  pushHistory,
  removeHistoryEntry,
  removeSnippet,
  saveSnippet,
} from "../../queryHistory";
import type { QueryHistoryEntry, QuerySnippet } from "../../queryHistory";
import { isAbortedError, useApp } from "../../store";
import { extractFields, queryCompletionSource } from "../../completions";
import type { FieldInfo } from "../../completions";
import { JsonEditor } from "../JsonEditor";
import { JsonView } from "../JsonView";
import { ConfirmDialog } from "../ConfirmDialog";
import { DocumentDialog } from "./DocumentDialog";
import { ExplainDialog } from "./ExplainDialog";
import { ExportDialog } from "./ExportDialog";
import { ProfilePanel } from "./ProfilePanel";

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const MAX_TABLE_COLUMNS = 10;
const TAB_TITLE_LIMIT = 24;
// Elasticsearch's default index.max_result_window: from + size must stay below it.
const MAX_RESULT_WINDOW = 10000;

interface LastQuery {
  index: string;
  body: Record<string, unknown> | null;
}

interface SnippetFormState {
  /** Present when renaming an existing snippet. */
  id?: string;
  name: string;
}

/** Escape everything except <em>/</em> markers emitted by the cluster highlighter. */
function escapeHighlight(s: string): string {
  return s
    .replace(/<(\/?em)>/gi, "\x00$1\x00")
    .replace(/&/g, "\u0026amp;")
    .replace(/</g, "\u0026lt;")
    .replace(/>/g, "\u0026gt;")
    .replace(/\x00(\/?)em\x00/gi, "<$1em>");
}

/** Plain (non-highlighted) cell text: objects/arrays stringified and truncated. */
function cellText(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 100 ? `${s.slice(0, 100)}…` : s;
}

/** `HH:MM` for today, `dd.MM HH:MM` for older entries. */
function formatTime(at: number): string {
  const d = new Date(at);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mo} ${hh}:${mm}`;
}

/** Compact JSON or NDJSON query text for a single-line dropdown preview. */
function bodyPreview(body: string): string {
  const text = body.trim();
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return text
      .split(/\r?\n/)
      .map((line) => {
        try {
          return JSON.stringify(JSON.parse(line));
        } catch {
          return line.trim();
        }
      })
      .filter(Boolean)
      .join(" ");
  }
}

function HighlightBlock({
  highlight,
}: {
  highlight: Record<string, string[]>;
}) {
  return (
    <div className="hl-block">
      {Object.entries(highlight).map(([field, frags]) => (
        <div key={field} className="hl-field">
          <span className="muted">{field}: </span>
          <span
            className="hl"
            dangerouslySetInnerHTML={{
              __html: escapeHighlight(frags.join(" … ")),
            }}
          />
        </div>
      ))}
    </div>
  );
}

interface Props {
  tabId: string;
  /** Restored editor index for this tab (persisted workspace). */
  initialIndex: string;
  /** Restored editor text for this tab (persisted workspace). */
  initialText: string;
  /** Report the tab title (index pattern after a run) to the tab manager. */
  onTitle: (tabId: string, title: string) => void;
  /** Report editor content so the tab manager can persist the workspace. */
  onContentChange: (tabId: string, index: string, text: string) => void;
  indexRequest: { id: number; index: string; query?: string } | null;
  onIndexRequestHandled: (id: number) => void;
}

/**
 * One query tab: editor, toolbar, results. Always mounted by the tab
 * manager (hidden via CSS when inactive) so background tabs keep their
 * state and in-flight requests are not interrupted.
 */
export function QueryTabView({
  tabId,
  initialIndex,
  initialText,
  onTitle,
  onContentChange,
  indexRequest,
  onIndexRequestHandled,
}: Props) {
  const activeId = useApp((s) => s.activeId);
  const indices = useApp((s) => s.indices);
  const openQueryForField = useApp((s) => s.openQueryForField);

  const [index, setIndex] = useState(initialIndex);
  const filteredIndices = useMemo(() => {
    const q = index.trim().toLowerCase();
    if (!q) return indices;
    return indices.filter((i) => i.name.toLowerCase().includes(q));
  }, [indices, index]);
  const [text, setText] = useState(initialText);
  const [result, setResult] = useState<SearchResults | null>(null);
  const [msearchResult, setMsearchResult] = useState<MsearchResults | null>(
    null,
  );
  const [tookMs, setTookMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [viewMode, setViewMode] = useState<
    "table" | "json" | "profile" | "raw"
  >("table");
  const [highlightOn, setHighlightOn] = useState(false);
  const [profileOn, setProfileOn] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [msearchExpanded, setMsearchExpanded] = useState<{
    responseIdx: number;
    docId: string;
  } | null>(null);
  const [lastQuery, setLastQuery] = useState<LastQuery | null>(null);

  const [history, setHistory] = useState<QueryHistoryEntry[]>(() =>
    loadHistory(),
  );
  const [snippets, setSnippets] = useState<QuerySnippet[]>(() =>
    loadSnippets(activeId ?? ""),
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [snippetForm, setSnippetForm] = useState<SnippetFormState | null>(null);
  const [fields, setFields] = useState<FieldInfo[]>([]);
  const [editDoc, setEditDoc] = useState<{
    index: string;
    docId: string;
    source: Record<string, unknown>;
    routing?: string;
  } | null>(null);
  const [explainDoc, setExplainDoc] = useState<{
    index: string;
    docId: string;
  } | null>(null);
  const [copiedDocId, setCopiedDocId] = useState<string | null>(null);
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<{
    index: string;
    docId: string;
    routing?: string;
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [indexDropdownOpen, setIndexDropdownOpen] = useState(false);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const indexDropdownRef = useRef<HTMLDivElement | null>(null);
  // Id of the in-flight search, so a superseded one cannot overwrite newer results.
  const searchRequestRef = useRef<string | null>(null);

  useEffect(() => {
    if (!indexRequest) return;
    setIndex(indexRequest.index);
    setIndexDropdownOpen(false);
    if (indexRequest.query !== undefined) {
      setText(indexRequest.query);
      setResult(null);
      setMsearchResult(null);
      setError(null);
      setPage(0);
    }
    onIndexRequestHandled(indexRequest.id);
  }, [indexRequest, onIndexRequestHandled]);

  // Report editor content changes up to the tab manager for persistence.
  useEffect(() => {
    onContentChange(tabId, index, text);
  }, [tabId, index, text, onContentChange]);

  // Close index dropdown on outside click.
  useEffect(() => {
    if (!indexDropdownOpen) return;
    function onDocClick(e: MouseEvent) {
      if (
        indexDropdownRef.current &&
        !indexDropdownRef.current.contains(e.target as Node)
      ) {
        setIndexDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [indexDropdownOpen]);

  // Fresh fields for the completion source without recreating it.
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  // Load mapping fields for a concrete index (best-effort, debounced).
  useEffect(() => {
    const name = index.trim();
    if (!activeId || !name || name.includes("*")) {
      setFields([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .fetchIndexDetail(activeId, name)
        .then((detail) => {
          if (!cancelled) setFields(extractFields(detail.mappings));
        })
        .catch(() => {
          // best-effort: ignore mapping load errors
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeId, index]);

  // Close snippets dropdown on outside click
  useEffect(() => {
    if (!snippetsOpen) return;
    function onPointerDown(e: MouseEvent): void {
      if (
        toolbarRef.current != null &&
        !toolbarRef.current.contains(e.target as Node)
      ) {
        setSnippetsOpen(false);
        setSnippetForm(null);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [snippetsOpen]);

  // Close snippets dropdown on Esc
  useEffect(() => {
    if (!snippetsOpen) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        setSnippetsOpen(false);
        setSnippetForm(null);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [snippetsOpen]);

  function toggleSnippets(): void {
    setSnippetsOpen((prev) => !prev);
    setSnippetForm(null);
  }

  async function execute(
    query: LastQuery,
    targetPage: number,
    size: number,
    highlight: boolean,
    profile: boolean,
  ): Promise<boolean> {
    if (!activeId) return false;
    // Cancel a superseded in-flight search so it cannot overwrite newer results.
    if (searchRequestRef.current) api.cancelRequest(searchRequestRef.current);
    const requestId = `${tabId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    searchRequestRef.current = requestId;
    setError(null);
    setRunning(true);
    const effective: Record<string, unknown> = {
      ...(query.body ?? {}),
      from: targetPage * size,
      size,
    };
    if (highlight && query.body?.highlight === undefined) {
      effective.highlight = { fields: { "*": {} } };
    }
    if (profile && query.body?.profile === undefined) {
      effective.profile = true;
    }
    const started = performance.now();
    try {
      const res = await api.search(
        activeId,
        { index: query.index, body: effective },
        requestId,
      );
      if (searchRequestRef.current !== requestId) return false;
      setTookMs(Math.round(performance.now() - started));
      setResult(res);
      return true;
    } catch (e) {
      if (searchRequestRef.current !== requestId || isAbortedError(e)) return false;
      setError(errorMessage(e));
      return false;
    } finally {
      if (searchRequestRef.current === requestId) setRunning(false);
    }
  }

  /** Detect NDJSON msearch format: even number of non-empty lines, every odd line is valid JSON object (header). */
  function isMsearchNdjson(s: string): boolean {
    const lines = s.split("\n").filter((l) => l.trim().length > 0);
    if (lines.length === 0 || lines.length % 2 !== 0) return false;
    for (let i = 0; i < lines.length; i += 2) {
      try {
        const parsed = JSON.parse(lines[i]);
        if (
          parsed == null ||
          typeof parsed !== "object" ||
          Array.isArray(parsed)
        )
          return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  async function runMsearch(): Promise<void> {
    if (!activeId) return;
    setError(null);
    setMsearchResult(null);
    setMsearchExpanded(null);
    setResult(null);
    const ndjson = text.trim();
    if (!ndjson) {
      setError("NDJSON body is required for _msearch");
      return;
    }
    if (!isMsearchNdjson(ndjson)) {
      setError(
        "Invalid msearch format: expected even number of lines (header + body pairs)",
      );
      return;
    }
    setMsearchExpanded(null);
    setRunning(true);
    const started = performance.now();
    try {
      const res = await api.msearch(activeId, {
        index: index.trim() || null,
        ndjson: ndjson + "\n",
      });
      setTookMs(Math.round(performance.now() - started));
      setMsearchResult(res);
      setHistory(pushHistory({ index: index.trim(), body: text }));
      const pattern = index.trim() || "_msearch";
      onTitle(
        tabId,
        pattern.length > TAB_TITLE_LIMIT
          ? `${pattern.slice(0, TAB_TITLE_LIMIT)}…`
          : pattern,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  async function run(): Promise<void> {
    if (!activeId) return;
    setError(null);
    setMsearchResult(null);

    let body: Record<string, unknown> | null = null;
    if (text.trim()) {
      try {
        body = JSON.parse(text) as Record<string, unknown>;
      } catch (e) {
        setError(`Invalid JSON: ${errorMessage(e)}`);
        return;
      }
    }
    if (!index.trim()) {
      setError("Index is required");
      return;
    }

    // On the first run, adopt the user's `size` as the page size.
    const userSize =
      body &&
      typeof body.size === "number" &&
      Number.isFinite(body.size) &&
      body.size > 0
        ? Math.floor(body.size)
        : null;
    const size = userSize ?? pageSize;

    setPageSize(size);
    setPage(0);
    setExpandedId(null);
    const query: LastQuery = { index: index.trim(), body };
    setLastQuery(query);
    const ok = await execute(query, 0, size, highlightOn, profileOn);
    if (ok) {
      // Name the tab after the index pattern it queried.
      const pattern = query.index;
      onTitle(
        tabId,
        pattern.length > TAB_TITLE_LIMIT
          ? `${pattern.slice(0, TAB_TITLE_LIMIT)}…`
          : pattern,
      );
      setHistory(pushHistory({ index: query.index, body: text }));
    }
  }

  function formatQuery(): void {
    if (!text.trim()) return;
    try {
      const parsed: unknown = JSON.parse(text);
      setText(JSON.stringify(parsed, null, 2));
      setError(null);
    } catch {
      setError("Invalid JSON");
    }
  }

  function applyEntry(indexValue: string, body: string): void {
    setIndex(indexValue);
    setText(body);
    setHistoryOpen(false);
    setSnippetsOpen(false);
    setSnippetForm(null);
  }

  function submitSnippetForm(): void {
    if (snippetForm == null) return;
    const name = snippetForm.name.trim();
    if (!name) return;
    if (snippetForm.id != null) {
      const existing = snippets.find((s) => s.id === snippetForm.id);
      if (existing != null) {
        setSnippets(
          saveSnippet(activeId ?? "", {
            id: existing.id,
            name,
            index: existing.index,
            body: existing.body,
          }),
        );
      }
    } else {
      setSnippets(
        saveSnippet(activeId ?? "", {
          name,
          index: index.trim(),
          body: text,
        }),
      );
    }
    setSnippetForm(null);
  }

  function goTo(targetPage: number): void {
    if (!lastQuery || running) return;
    const maxPage = Math.max(0, Math.floor(MAX_RESULT_WINDOW / pageSize) - 1);
    const next = Math.max(0, Math.min(targetPage, maxPage));
    setPage(next);
    setExpandedId(null);
    void execute(lastQuery, next, pageSize, highlightOn, profileOn);
  }

  function changePageSize(size: number): void {
    if (running) return;
    setPageSize(size);
    setPage(0);
    setExpandedId(null);
    if (lastQuery) void execute(lastQuery, 0, size, highlightOn, profileOn);
  }

  function toggleHighlight(): void {
    if (running) return;
    const next = !highlightOn;
    setHighlightOn(next);
    if (lastQuery) {
      setPage(0);
      setExpandedId(null);
      void execute(lastQuery, 0, pageSize, next, profileOn);
    }
  }

  function toggleProfile(): void {
    if (running) return;
    const next = !profileOn;
    setProfileOn(next);
    if (lastQuery) {
      setPage(0);
      setExpandedId(null);
      void execute(lastQuery, 0, pageSize, highlightOn, next);
    }
  }

  function copyDocument(
    docId: string,
    source: Record<string, unknown>,
  ): void {
    void navigator.clipboard
      .writeText(JSON.stringify(source, null, 2))
      .then(() => {
        setCopiedDocId(docId);
        window.setTimeout(() => {
          setCopiedDocId((id) => (id === docId ? null : id));
        }, 1500);
      })
      .catch(() => {
        // clipboard may be unavailable; silently ignore
      });
  }

  async function deleteDocument(
    indexName: string,
    docId: string,
    routing?: string,
  ): Promise<void> {
    if (!activeId) return;
    setPendingDeleteDoc(null);
    try {
      await api.deleteDocument(activeId, indexName, docId, routing);
      addToast(`Deleted document ${docId}`, "success");
      if (lastQuery)
        void execute(lastQuery, page, pageSize, highlightOn, profileOn);
    } catch (e) {
      addToast(errorMessage(e), "error");
    }
  }

  // from + size cannot exceed index.max_result_window (default 10000).
  const maxPageByWindow = Math.max(0, Math.floor(MAX_RESULT_WINDOW / pageSize) - 1);
  const totalPages =
    result?.total != null
      ? Math.max(1, Math.min(Math.ceil(result.total / pageSize), maxPageByWindow + 1))
      : null;
  const canPrev = page > 0 && !running;
  const canNext =
    !running &&
    result != null &&
    page < maxPageByWindow &&
    (totalPages != null
      ? page + 1 < totalPages
      : result.hits.length >= pageSize);

  function buildColumns(hits: SearchHit[]): string[] {
    const cols: string[] = ["_index", "_id"];
    for (const h of hits) {
      for (const key of Object.keys(h._source ?? {})) {
        if (cols.length >= MAX_TABLE_COLUMNS) return cols;
        if (!cols.includes(key)) cols.push(key);
      }
    }
    return cols;
  }

  function renderCell(hit: SearchHit, column: string): ReactNode {
    if (column === "_index") return hit._index;
    if (column === "_id") return hit._id;
    const frags = hit.highlight?.[column];
    if (frags != null && frags.length > 0) {
      return (
        <span
          className="hl"
          dangerouslySetInnerHTML={{
            __html: escapeHighlight(frags.join(" … ")),
          }}
        />
      );
    }
    return cellText(hit._source?.[column]);
  }

  /** Union of top-level _source fields across hits, first occurrence wins. */
  const columns = useMemo(() => {
    if (!result) return [];
    return buildColumns(result.hits);
  }, [result]);

  /** Top-level _source fields offered by the export dialog. */
  const availableColumns = useMemo(
    () => (result ? collectColumns(result.hits, false) : []),
    [result],
  );

  /** The .query part of the last executed body, for the explain API. */
  const explainQueryBody = useMemo(
    () =>
      lastQuery?.body?.query != null &&
      typeof lastQuery.body.query === "object" &&
      !Array.isArray(lastQuery.body.query)
        ? (lastQuery.body.query as Record<string, unknown>)
        : null,
    [lastQuery],
  );

  const sizeOptions = PAGE_SIZE_OPTIONS.includes(pageSize)
    ? PAGE_SIZE_OPTIONS
    : [...PAGE_SIZE_OPTIONS, pageSize].sort((a, b) => a - b);

  return (
    <div className="query">
      <div className="toolbar" ref={toolbarRef}>
        <div
          className="dropdown-wrap"
          style={{ width: "100%", maxWidth: 380 }}
          ref={indexDropdownRef}
        >
          <input
            className="input mono"
            placeholder="Index pattern, e.g. logs-*"
            value={index}
            onChange={(e) => setIndex(e.target.value)}
            onFocus={() => setIndexDropdownOpen(true)}
          />
          <button
            className="btn btn-sm"
            onClick={() => setIndexDropdownOpen((v) => !v)}
            title="Select index"
          >
            ▼
          </button>
          {indexDropdownOpen && (
            <div
              className="dropdown"
              style={{ overflow: "auto", minWidth: "100%" }}
            >
              {filteredIndices.length === 0 ? (
                <div className="dropdown-empty">
                  {index.trim() ? "No matches" : "No indices"}
                </div>
              ) : (
                filteredIndices.map((i) => (
                  <div
                    key={i.name}
                    className="dropdown-item"
                    onClick={() => {
                      setIndex(i.name);
                      setIndexDropdownOpen(false);
                    }}
                  >
                    <span className="preview">{i.name}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <button
          className="btn"
          onClick={() => setHistoryOpen(true)}
          title="Recently executed queries"
        >
          History ({history.length})
        </button>
        {historyOpen && (
          <div
            className="modal-backdrop"
            onMouseDown={(e) =>
              e.target === e.currentTarget && setHistoryOpen(false)
            }
          >
            <div className="modal history-modal">
              <h2>Query History</h2>
              {history.length === 0 ? (
                <div className="dropdown-empty">
                  No history yet — run a query first
                </div>
              ) : (
                <div className="history-list">
                  {history.map((h) => (
                    <div
                      key={h.id}
                      className="dropdown-item"
                      onClick={() => {
                        applyEntry(h.index, h.body);
                        setHistoryOpen(false);
                      }}
                      title={h.body}
                    >
                      <span className="meta history-time">
                        {formatTime(h.at)}
                      </span>
                      <span className="meta history-index">
                        {h.index || "—"}
                      </span>
                      <span className="preview">{bodyPreview(h.body)}</span>
                      <span className="item-actions">
                        <button
                          className="icon-btn"
                          title="Remove from history"
                          onClick={(e) => {
                            e.stopPropagation();
                            setHistory(removeHistoryEntry(h.id));
                          }}
                        >
                          ✕
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="modal-footer">
                {history.length > 0 && (
                  <button
                    className="btn btn-ghost"
                    onClick={() => {
                      clearHistory();
                      setHistory([]);
                    }}
                  >
                    Clear all
                  </button>
                )}
                <span className="spacer" />
                <button
                  className="btn btn-primary"
                  onClick={() => setHistoryOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="dropdown-wrap">
          <button
            className="btn"
            onClick={() => toggleSnippets()}
            title="Saved query snippets"
          >
            Snippets ({snippets.length})
          </button>
          {snippetsOpen && (
            <div className="dropdown">
              {snippetForm != null && (
                <div className="snippet-form">
                  <input
                    className="input"
                    autoFocus
                    placeholder="Snippet name"
                    value={snippetForm.name}
                    onChange={(e) =>
                      setSnippetForm({ ...snippetForm, name: e.target.value })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") submitSnippetForm();
                      if (e.key === "Escape") setSnippetForm(null);
                    }}
                  />
                  <button
                    className="btn btn-primary"
                    onClick={submitSnippetForm}
                  >
                    Save
                  </button>
                  <button className="btn" onClick={() => setSnippetForm(null)}>
                    Cancel
                  </button>
                </div>
              )}
              {snippets.length === 0 && snippetForm == null ? (
                <div className="dropdown-empty">
                  No snippets yet — save your current query
                </div>
              ) : (
                snippets.map((s) => (
                  <div
                    key={s.id}
                    className="dropdown-item"
                    onClick={() => applyEntry(s.index, s.body)}
                    title={s.body}
                  >
                    <span className="meta">{s.index || "—"}</span>
                    <span className="preview">
                      {s.name}{" "}
                      <span className="muted">{bodyPreview(s.body)}</span>
                    </span>
                    <span className="item-actions">
                      <button
                        className="icon-btn"
                        title="Rename"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSnippetForm({ id: s.id, name: s.name });
                        }}
                      >
                        ✎
                      </button>
                      <button
                        className="icon-btn"
                        title="Delete snippet"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSnippets(removeSnippet(activeId ?? "", s.id));
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  </div>
                ))
              )}
              <div className="dropdown-footer">
                <button
                  className="btn btn-ghost"
                  onClick={() => setSnippetForm({ name: "" })}
                  disabled={snippetForm != null}
                >
                  + Save current
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          className={highlightOn ? "btn btn-primary" : "btn"}
          onClick={toggleHighlight}
          title="Add highlight: { fields: { '*': {} } } to the request body"
        >
          Highlight
        </button>
        <button
          className={profileOn ? "btn btn-primary" : "btn"}
          onClick={toggleProfile}
          title='Add "profile": true to the request body'
        >
          Profile
        </button>
        <button
          className="btn btn-primary"
          onClick={() => void run()}
          disabled={running}
        >
          {running ? "Running…" : "Run  (Ctrl+Enter)"}
        </button>
        <button
          className="btn btn-primary"
          onClick={() => void runMsearch()}
          disabled={running}
          title="Run as _msearch (NDJSON pairs)"
        >
          {running ? "Running…" : "Msearch"}
        </button>
      </div>

      <div className="query-editor-container">
        <JsonEditor
          value={text}
          onChange={setText}
          onRun={() => void (isMsearchNdjson(text.trim()) ? runMsearch() : run())}
          minHeight="160px"
          completions={queryCompletionSource(() => fieldsRef.current)}
        />
        <button
          className="btn query-editor-format"
          onClick={formatQuery}
          title="Pretty-print the query body"
        >
          Format
        </button>
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      {result && (
        <div className="query-result">
          <div className="result-header">
            <div className="result-tabs">
              <button
                className={`tab${viewMode === "table" ? " active" : ""}`}
                onClick={() => setViewMode("table")}
              >
                Table
              </button>
              <button
                className={`tab${viewMode === "json" ? " active" : ""}`}
                onClick={() => setViewMode("json")}
              >
                JSON
              </button>
              <button
                className={`tab${viewMode === "profile" ? " active" : ""}`}
                onClick={() => setViewMode("profile")}
              >
                Profile
              </button>
              <button
                className={`tab${viewMode === "raw" ? " active" : ""}`}
                onClick={() => setViewMode("raw")}
                title="Full cluster response, including aggregations"
              >
                Raw
              </button>
            </div>
            <span className="muted">
              {result.total ?? result.hits.length} hits · {tookMs}ms
            </span>
            <span className="spacer" />
            <button
              className="btn"
              onClick={() => setExportOpen(true)}
              disabled={exporting || result.hits.length === 0}
              title="Export all matching documents to a CSV or JSON file"
            >
              {exporting ? "Exporting…" : "Export…"}
            </button>
          </div>

          {viewMode === "table" ? (
            result.hits.length > 0 ? (
              <table className="table table-hover result-table">
                <thead>
                  <tr>
                    {columns.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.hits.map((h) => (
                    <Fragment key={`${h._index}/${h._id}`}>
                      <tr
                        onClick={() =>
                          setExpandedId(expandedId === h._id ? null : h._id)
                        }
                      >
                        {columns.map((c) => (
                          <td key={c}>{renderCell(h, c)}</td>
                        ))}
                      </tr>
                      {expandedId === h._id && (
                        <tr className="doc-row-expanded">
                          <td colSpan={columns.length}>
                            {h.highlight && (
                              <HighlightBlock highlight={h.highlight} />
                            )}
                            <div className="doc-actions">
                              <button
                                className="btn"
                                onClick={() => copyDocument(h._id, h._source)}
                              >
                                {copiedDocId === h._id ? "Copied" : "Copy"}
                              </button>
                              <button
                                className="btn"
                                onClick={() =>
                                  setEditDoc({
                                    index: h._index,
                                    docId: h._id,
                                    source: h._source,
                                    routing: h._routing,
                                  })
                                }
                              >
                                Edit
                              </button>
                              <button
                                className="btn"
                                onClick={() =>
                                  setExplainDoc({
                                    index: h._index,
                                    docId: h._id,
                                  })
                                }
                                title="Explain the score of this document for the current query"
                              >
                                Explain
                              </button>
                              <button
                                className="btn btn-danger"
                                onClick={() =>
                                  setPendingDeleteDoc({
                                    index: h._index,
                                    docId: h._id,
                                    routing: h._routing,
                                  })
                                }
                              >
                                Delete
                              </button>
                            </div>
                            <pre className="json">
                              <JsonView
                                value={h._source}
                                onQuickQuery={(field, value) =>
                                  openQueryForField(h._index, field, value)
                                }
                              />
                            </pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="muted">No hits</div>
            )
          ) : viewMode === "profile" ? (
            <ProfilePanel profile={result.raw.profile} />
          ) : viewMode === "raw" ? (
            <pre className="json">
              <JsonView value={result.raw} />
            </pre>
          ) : result.hits.length > 0 ? (
            result.hits.map((h) => (
              <details key={`${h._index}/${h._id}`} className="doc">
                <summary>
                  <span className="mono muted">{h._index}</span>
                  <span className="mono">{h._id}</span>
                  <span className="doc-summary-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      title={`Copy document "${h._id}" to clipboard`}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        copyDocument(h._id, h._source);
                      }}
                    >
                      {copiedDocId === h._id ? "✓" : "⧉"}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title={`Edit document "${h._id}"`}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditDoc({
                          index: h._index,
                          docId: h._id,
                          source: h._source,
                          routing: h._routing,
                        });
                      }}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title={`Delete document "${h._id}"`}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setPendingDeleteDoc({
                          index: h._index,
                          docId: h._id,
                          routing: h._routing,
                        });
                      }}
                    >
                      ✕
                    </button>
                  </span>
                </summary>
                <pre className="json">
                  <JsonView
                    value={h._source}
                    highlights={h.highlight}
                    onQuickQuery={(field, value) =>
                      openQueryForField(h._index, field, value)
                    }
                  />
                </pre>
              </details>
            ))
          ) : (
            <div className="muted">No hits</div>
          )}

          <div className="pager">
            <button
              className="btn"
              disabled={!canPrev}
              onClick={() => goTo(page - 1)}
            >
              ‹ Prev
            </button>
            <span className="muted">
              Page {page + 1}
              {totalPages != null ? ` of ${totalPages}` : ""}
            </span>
            <button
              className="btn"
              disabled={!canNext}
              onClick={() => goTo(page + 1)}
            >
              Next ›
            </button>
            <label className="page-size">
              <select
                className="select-input"
                value={pageSize}
                onChange={(e) => changePageSize(Number(e.target.value))}
              >
                {sizeOptions.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <span>/ page</span>
            </label>
          </div>
        </div>
      )}

      {msearchResult && (
        <div className="query-result">
          <div className="result-header">
            <span className="muted">
              {msearchResult.responses.length} responses
              {tookMs != null ? ` · ${tookMs}ms` : ""}
            </span>
          </div>
          {msearchResult.responses.map((r, ri) => {
            const mcols = buildColumns(r.hits);
            return (
              <div key={ri} className="msearch-item">
                <div className="result-header">
                  <span className="muted">
                    Response #{ri + 1}: {r.hits.length} hits
                    {r.status !== 200 ? ` · status ${r.status}` : ""}
                  </span>
                </div>
                {r.hits.length > 0 ? (
                  <table className="table table-hover result-table">
                    <thead>
                      <tr>
                        {mcols.map((c) => (
                          <th key={c}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {r.hits.map((h) => (
                        <Fragment key={`${h._index}/${h._id}`}>
                          <tr
                            onClick={() =>
                              setMsearchExpanded(
                                msearchExpanded?.responseIdx === ri &&
                                  msearchExpanded?.docId === h._id
                                  ? null
                                  : { responseIdx: ri, docId: h._id },
                              )
                            }
                          >
                            {mcols.map((c) => (
                              <td key={c}>{renderCell(h, c)}</td>
                            ))}
                          </tr>
                          {msearchExpanded?.responseIdx === ri &&
                            msearchExpanded?.docId === h._id && (
                              <tr className="doc-row-expanded">
                                <td colSpan={mcols.length}>
                                  {h.highlight && (
                                    <HighlightBlock highlight={h.highlight} />
                                  )}
                                  <div className="doc-actions">
                                    <button
                                      className="btn"
                                      onClick={() =>
                                        setEditDoc({
                                          index: h._index,
                                          docId: h._id,
                                          source: h._source,
                                          routing: h._routing,
                                        })
                                      }
                                    >
                                      Edit
                                    </button>
                                    <button
                                      className="btn"
                                      onClick={() =>
                                        setExplainDoc({
                                          index: h._index,
                                          docId: h._id,
                                        })
                                      }
                                      title="Explain the score of this document for the current query"
                                    >
                                      Explain
                                    </button>
                                  </div>
                                  <pre className="json">
                                    <JsonView
                                      value={h._source}
                                      onQuickQuery={(field, value) =>
                                        openQueryForField(h._index, field, value)
                                      }
                                    />
                                  </pre>
                                </td>
                              </tr>
                            )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="muted">No hits</div>
                )}
                <details className="doc">
                  <summary>
                    <span className="mono muted">Raw response</span>
                  </summary>
                  <pre className="json">
                    <JsonView value={r.raw} />
                  </pre>
                </details>
              </div>
            );
          })}
        </div>
      )}

      {editDoc && activeId && (
        <DocumentDialog
          connectionId={activeId}
          indexName={editDoc.index}
          docId={editDoc.docId}
          initialSource={editDoc.source}
          routing={editDoc.routing}
          onClose={() => setEditDoc(null)}
          onSaved={() => {
            if (lastQuery)
              void execute(lastQuery, page, pageSize, highlightOn, profileOn);
          }}
        />
      )}

      {pendingDeleteDoc && (
        <ConfirmDialog
          title="Delete document"
          message={
            <>
              Delete document <span className="mono">{pendingDeleteDoc.docId}</span>{" "}
              from index <span className="mono">{pendingDeleteDoc.index}</span>?
              This cannot be undone.
            </>
          }
          confirmLabel="Delete"
          danger
          onConfirm={() =>
            void deleteDocument(
              pendingDeleteDoc.index,
              pendingDeleteDoc.docId,
              pendingDeleteDoc.routing,
            )
          }
          onCancel={() => setPendingDeleteDoc(null)}
        />
      )}

      {explainDoc && activeId && (
        <ExplainDialog
          connectionId={activeId}
          indexName={explainDoc.index}
          docId={explainDoc.docId}
          queryBody={explainQueryBody}
          onClose={() => setExplainDoc(null)}
        />
      )}

      {exportOpen && activeId && lastQuery && (
        <ExportDialog
          connectionId={activeId}
          index={lastQuery.index}
          body={lastQuery.body}
          availableColumns={availableColumns}
          onClose={() => setExportOpen(false)}
          onStart={() => {
            setExporting(true);
          }}
          onExported={(path) => {
            setExporting(false);
            if (path) addToast(`Exported to ${path}`, "success");
          }}
          onError={(msg) => {
            setExporting(false);
            setError(msg);
          }}
        />
      )}

    </div>
  );
}
