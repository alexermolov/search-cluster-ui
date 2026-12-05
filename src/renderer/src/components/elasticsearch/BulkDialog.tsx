import { useRef, useState } from "react";
import type { BulkResult } from "../../../../shared/types";
import { api, errorMessage } from "../../api";
import { JsonEditor } from "../JsonEditor";
import { JsonView } from "../JsonView";

interface Props {
  connectionId: string;
  indexName: string;
  onClose: () => void;
  /** Called after a successful import. */
  onImported: () => void;
}

const SAMPLE = `{"index": {"_id": "1"}}
{"title": "First doc"}
{"index": {"_id": "2"}}
{"title": "Second doc"}`;

const BULK_ACTIONS = new Set(["index", "create", "update", "delete"]);

/**
 * Structural NDJSON validation. `delete` actions have no source line, so an odd
 * number of non-empty lines is perfectly valid — the previous even-line check
 * wrongly rejected them.
 */
function validateBulkNdjson(ndjson: string): string | null {
  const lines = ndjson.split("\n").filter((l) => l.trim() !== "");
  let i = 0;
  while (i < lines.length) {
    let action: unknown;
    try {
      action = JSON.parse(lines[i]);
    } catch {
      return `Line ${i + 1}: invalid JSON`;
    }
    if (action == null || typeof action !== "object" || Array.isArray(action)) {
      return `Line ${i + 1}: expected an action object`;
    }
    const kind = Object.keys(action as Record<string, unknown>)[0];
    if (!kind || !BULK_ACTIONS.has(kind)) {
      return `Line ${i + 1}: unknown action "${kind ?? ""}"`;
    }
    i += 1;
    if (kind !== "delete") {
      if (i >= lines.length) {
        return `Line ${i}: action "${kind}" needs a source line`;
      }
      try {
        JSON.parse(lines[i]);
      } catch {
        return `Line ${i + 1}: invalid JSON source`;
      }
      i += 1;
    }
  }
  return null;
}

/**
 * Bulk import: paste NDJSON (action/source line pairs) or pick a .ndjson/.json
 * file, then send it to _bulk and show the per-item report.
 */
export function BulkDialog({
  connectionId,
  indexName,
  onClose,
  onImported,
}: Props) {
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  function pickFile(): void {
    fileRef.current?.click();
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file) return;
    try {
      setText(await file.text());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function run(): Promise<void> {
    const ndjson = text.trim();
    if (ndjson === "") {
      setError("Paste NDJSON or pick a file first");
      return;
    }
    const invalid = validateBulkNdjson(ndjson);
    if (invalid) {
      setError(invalid);
      return;
    }

    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.bulk(connectionId, {
        index: indexName,
        ndjson: ndjson + "\n",
      });
      setResult(res);
      if (!res.errors) onImported();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  const failed = result?.items.filter((i) => i.error != null) ?? [];
  const okCount = result ? result.items.length - failed.length : 0;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal bulk-modal">
        <h2>
          Bulk import <span className="mono muted">{indexName}</span>
        </h2>

        <div className="muted">
          NDJSON: an action line (
          <span className="mono">index/create/update/delete</span>) followed by
          its source line. The index defaults to{" "}
          <span className="mono">{indexName}</span>; override with{" "}
          <span className="mono">_index</span> in the action line.
        </div>

        <JsonEditor
          value={text}
          onChange={setText}
          onRun={() => void run()}
          placeholder={SAMPLE}
          minHeight="200px"
        />

        <input
          ref={fileRef}
          type="file"
          accept=".ndjson,.json,.txt"
          style={{ display: "none" }}
          onChange={(e) => void onFile(e)}
        />

        {error && <div className="banner banner-error">{error}</div>}

        {result && (
          <div className="reindex-result">
            <div className="reindex-stats">
              <div className="card">
                <div className="card-label">Took</div>
                <div className="card-value">{result.took ?? "—"} ms</div>
              </div>
              <div className="card">
                <div className="card-label">Items</div>
                <div className="card-value">{result.items.length}</div>
              </div>
              <div className="card">
                <div className="card-label">Succeeded</div>
                <div className="card-value">{okCount}</div>
              </div>
              <div className="card">
                <div className="card-label">Failed</div>
                <div className="card-value">{failed.length}</div>
              </div>
            </div>
            {failed.length === 0 ? (
              <div className="banner banner-ok">No failures</div>
            ) : (
              <div className="banner banner-error">
                {failed.length} failure{failed.length === 1 ? "" : "s"}
                <pre className="json">
                  <JsonView value={failed.slice(0, 5)} />
                </pre>
              </div>
            )}
            <details className="doc">
              <summary>
                <span className="mono muted">
                  Per-item results ({result.items.length})
                </span>
              </summary>
              <table className="table result-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Action</th>
                    <th>Index</th>
                    <th>_id</th>
                    <th>Status</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="muted">{idx + 1}</td>
                      <td>{it.action}</td>
                      <td className="mono muted">{it.index ?? "—"}</td>
                      <td className="mono">{it.id ?? "—"}</td>
                      <td>
                        {it.error ? (
                          <span className="badge badge-red">
                            {it.status ?? "error"}
                          </span>
                        ) : (
                          <span className="muted">{it.status ?? "—"}</span>
                        )}
                      </td>
                      <td className="mono muted">
                        {it.error
                          ? String(
                              (it.error as { reason?: unknown }).reason ??
                                "error",
                            )
                          : (it.result ?? "—")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </div>
        )}

        <div className="modal-footer">
          <button className="btn" onClick={pickFile} disabled={running}>
            Pick file…
          </button>
          <span className="spacer" />
          <button className="btn" onClick={onClose} disabled={running}>
            {result ? "Close" : "Cancel"}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void run()}
            disabled={running}
          >
            {running ? "Importing…" : "Import  (Ctrl+Enter)"}
          </button>
        </div>
      </div>
    </div>
  );
}
