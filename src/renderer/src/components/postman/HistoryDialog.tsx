import { useEffect } from "react";
import type { HttpRequestDef } from "../../../../shared/postman";
import type { PostmanHistoryEntry } from "./postmanStorage";

interface Props {
  open: boolean;
  entries: PostmanHistoryEntry[];
  onRestore: (request: HttpRequestDef) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function HistoryDialog({
  open,
  entries,
  onRestore,
  onRemove,
  onClear,
  onClose,
}: Props) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-variables-modal">
        <h2>History</h2>
        <p className="muted postman-dialog-hint">
          Restore a previous request or remove entries from the list.
        </p>
        <div className="postman-variables-scroll postman-history-list">
          {entries.length === 0 ? (
            <div className="postman-tab-empty">No requests in history.</div>
          ) : (
            entries.map((entry) => (
              <div className="postman-history-row" key={entry.id}>
                <button
                  type="button"
                  className="postman-history-main"
                  onClick={() => onRestore(entry.request)}
                >
                  <span
                    className={`pm-method pm-method-${entry.request.method.toLowerCase()}`}
                  >
                    {entry.request.method}
                  </span>
                  <span className="postman-history-url mono">
                    {entry.request.url || "(no URL)"}
                  </span>
                  <span className={entry.error ? "danger" : "muted"}>
                    {entry.response
                      ? `${entry.response.status} · ${entry.response.durationMs} ms`
                      : entry.error
                        ? "Error"
                        : "Cancelled"}
                  </span>
                  <span className="muted">
                    {new Date(entry.at).toLocaleString()}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Remove history entry"
                  onClick={() => onRemove(entry.id)}
                >
                  ✕
                </button>
              </div>
            ))
          )}
        </div>
        <div className="modal-footer">
          {entries.length > 0 && (
            <button type="button" className="btn danger" onClick={onClear}>
              Clear all
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
