import { useMemo, useState } from "react";
import { useApp } from "../../store";
import {
  loadSnippets,
  removeSnippet,
  saveSnippet,
} from "../../queryHistory";
import type { QuerySnippet } from "../../queryHistory";
import { DEFAULT_QUERY } from "../../queryTabs";
import { JsonEditor } from "../JsonEditor";
import { ConfirmDialog } from "../ConfirmDialog";

interface FormState {
  /** Present when editing an existing snippet; absent when creating. */
  id?: string;
  name: string;
  index: string;
  body: string;
}

function formatCreated(at: number): string {
  const d = new Date(at);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}.${mm} ${hh}:${mi}`;
}

/** One-line preview of a snippet body, collapsing whitespace. */
function bodyPreview(body: string, limit = 90): string {
  const text = body.replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

/**
 * Dedicated snippet workspace: a full-page manager for every query snippet
 * saved for the active connection (the same store used by the compact
 * "Snippets" dropdown in the query console). Supports searching, creating,
 * editing, duplicating, deleting and opening a snippet in the query console.
 *
 * Keyed by connection id in Workspace so switching clusters reloads the
 * connection-scoped snippet list.
 */
export function SnippetsPanel() {
  const activeId = useApp((s) => s.activeId);
  const openQueryForIndex = useApp((s) => s.openQueryForIndex);

  const [snippets, setSnippets] = useState<QuerySnippet[]>(() =>
    loadSnippets(activeId ?? ""),
  );
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [deleting, setDeleting] = useState<QuerySnippet | null>(null);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (q === "") return snippets;
    return snippets.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.index.toLowerCase().includes(q) ||
        s.body.toLowerCase().includes(q),
    );
  }, [snippets, filter]);

  function openNew(): void {
    setForm({ name: "", index: "", body: DEFAULT_QUERY });
  }

  function openEdit(s: QuerySnippet): void {
    setForm({ id: s.id, name: s.name, index: s.index, body: s.body });
  }

  function duplicate(s: QuerySnippet): void {
    setForm({ name: `${s.name} copy`, index: s.index, body: s.body });
  }

  function submit(): void {
    if (form == null) return;
    const name = form.name.trim();
    if (name === "") return;
    setSnippets(
      saveSnippet(activeId ?? "", {
        id: form.id,
        name,
        index: form.index.trim(),
        body: form.body,
      }),
    );
    setForm(null);
  }

  function confirmDelete(): void {
    if (deleting == null) return;
    setSnippets(removeSnippet(activeId ?? "", deleting.id));
    setDeleting(null);
  }

  const formValid = form != null && form.name.trim() !== "";

  return (
    <div className="snippets-panel">
      <div className="toolbar">
        <input
          className="input"
          placeholder="Filter snippets…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="muted">
          {visible.length} of {snippets.length}
        </span>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={openNew}>
          + New snippet
        </button>
      </div>

      {snippets.length === 0 ? (
        <div className="empty-state">
          <div className="empty-title">No snippets yet</div>
          <div>Save query snippets to reuse them across sessions.</div>
          <button className="btn btn-primary" onClick={openNew}>
            + New snippet
          </button>
        </div>
      ) : (
        <table className="table table-hover">
          <thead>
            <tr>
              <th>Name</th>
              <th>Index</th>
              <th>Preview</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td className="mono muted">{s.index || "—"}</td>
                <td className="muted" title={s.body}>
                  <span className="mono">{bodyPreview(s.body)}</span>
                </td>
                <td className="muted">{formatCreated(s.createdAt)}</td>
                <td>
                  <span className="snippet-actions">
                    <button
                      className="icon-btn"
                      title="Open in query console"
                      onClick={() => openQueryForIndex(s.index, s.body)}
                    >
                      ▶
                    </button>
                    <button
                      className="icon-btn"
                      title="Edit snippet"
                      onClick={() => openEdit(s)}
                    >
                      ✎
                    </button>
                    <button
                      className="icon-btn"
                      title="Duplicate snippet"
                      onClick={() => duplicate(s)}
                    >
                      ⧉
                    </button>
                    <button
                      className="icon-btn"
                      title="Delete snippet"
                      onClick={() => setDeleting(s)}
                    >
                      ✕
                    </button>
                  </span>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  No matching snippets
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {form != null && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setForm(null)}
        >
          <div className="modal snippet-modal">
            <h2>{form.id == null ? "New snippet" : "Edit snippet"}</h2>

            <div className="field">
              <span>Name</span>
              <input
                className="input"
                autoFocus
                placeholder="e.g. Recent errors"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setForm(null);
                  if (e.key === "Enter" && formValid) submit();
                }}
              />
            </div>

            <div className="field">
              <span>Index pattern (optional)</span>
              <input
                className="input mono"
                placeholder="e.g. logs-*"
                value={form.index}
                onChange={(e) => setForm({ ...form, index: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setForm(null);
                }}
              />
            </div>

            <div className="field">
              <span>Query body</span>
              <JsonEditor
                value={form.body}
                onChange={(body) => setForm({ ...form, body })}
                onRun={() => formValid && submit()}
                minHeight="220px"
              />
            </div>

            <div className="modal-footer">
              <span className="spacer" />
              <button className="btn" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={submit}
                disabled={!formValid}
                title="Save (Ctrl+Enter)"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {deleting != null && (
        <ConfirmDialog
          title="Delete snippet"
          message={
            <>
              Delete snippet <span className="mono">{deleting.name}</span>? This
              cannot be undone.
            </>
          }
          confirmLabel="Delete"
          danger
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
