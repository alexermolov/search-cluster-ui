import { useMemo, useState } from "react";
import type { KafkaProduceHistoryEntry } from "../../../../shared/types";
import { JsonView } from "../JsonView";
import { isJsonLikeFormat } from "./kafkaProduce";

type KafkaProduceHistoryDialogProps = {
  connectionName: string;
  entries: KafkaProduceHistoryEntry[];
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRefresh: () => void;
  onRestore: (entry: KafkaProduceHistoryEntry) => void;
  onDelete: (entry: KafkaProduceHistoryEntry) => void;
  onClear: () => void;
};

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

function formatBytes(value: string): string {
  const bytes = new TextEncoder().encode(value).length;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderValue(entry: KafkaProduceHistoryEntry) {
  if (isJsonLikeFormat(entry.format)) {
    try {
      return <JsonView value={JSON.parse(entry.value)} collapsible />;
    } catch {
      // Fall through to the raw representation when the payload is not JSON.
    }
  }
  return <pre className="kafka-history-value">{entry.value}</pre>;
}

/**
 * Read-only browser for the produce history registry: one row per topic with
 * the most recent request sent to it from this connection.
 */
export function KafkaProduceHistoryDialog({
  connectionName,
  entries,
  loading,
  error,
  onClose,
  onRefresh,
  onRestore,
  onDelete,
  onClear,
}: KafkaProduceHistoryDialogProps) {
  const [filter, setFilter] = useState("");
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);

  const visibleEntries = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) =>
      entry.topic.toLowerCase().includes(needle),
    );
  }, [entries, filter]);

  const selected =
    visibleEntries.find((entry) => entry.topic === selectedTopic) ??
    visibleEntries[0] ??
    null;

  const headerEntries = selected ? Object.entries(selected.headers) : [];

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal kafka-action-modal kafka-history-modal">
        <div className="kafka-history-header">
          <h2>Produce history · {connectionName}</h2>
          <button className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="muted kafka-history-intro">
          The most recent request sent to each topic, including body, headers,
          encoding and delivery settings. Requests are recorded per Kafka
          server.
        </div>

        <div className="kafka-history-toolbar">
          <input
            className="input"
            placeholder="Filter by topic"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          <span className="spacer" />
          <span className="muted">{entries.length} topics</span>
          <button
            className="btn btn-sm"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? "Loading…" : "Refresh"}
          </button>
          <button
            className="btn btn-sm btn-danger"
            onClick={onClear}
            disabled={entries.length === 0}
          >
            Clear all
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        {loading && entries.length === 0 ? (
          <div className="muted kafka-history-placeholder">Loading history…</div>
        ) : entries.length === 0 ? (
          <div className="muted kafka-history-placeholder">
            No produce history for this connection yet. Send an event to a
            topic to start recording it.
          </div>
        ) : (
          <div className="kafka-history-body">
            <div className="kafka-history-list">
              {visibleEntries.map((entry) => (
                <button
                  key={entry.topic}
                  type="button"
                  className={`kafka-history-row${
                    selected?.topic === entry.topic ? " active" : ""
                  }`}
                  onClick={() => setSelectedTopic(entry.topic)}
                >
                  <div className="kafka-history-row-main">
                    <span className="kafka-history-topic" title={entry.topic}>
                      {entry.topic}
                    </span>
                    <span className={`kafka-history-kind kind-${entry.kind}`}>
                      {entry.kind === "batch"
                        ? `batch × ${entry.count ?? 0}`
                        : "single"}
                    </span>
                  </div>
                  <div className="muted kafka-history-row-meta">
                    {entry.format} · {formatTime(entry.updatedAt)} ·{" "}
                    {entry.sentCount}× sent
                  </div>
                </button>
              ))}
              {visibleEntries.length === 0 && (
                <div className="muted kafka-history-placeholder">
                  No topics match “{filter}”.
                </div>
              )}
            </div>

            {selected && (
              <div className="kafka-history-detail">
                <div className="kafka-section-heading">
                  <h3 title={selected.topic}>{selected.topic}</h3>
                  <span className="muted">
                    {selected.kind === "batch" ? "Batch request" : "Single event"}
                  </span>
                </div>

                <div className="kafka-history-meta">
                  <div>
                    <span className="muted">Last sent</span>
                    <strong>{formatTime(selected.updatedAt)}</strong>
                  </div>
                  <div>
                    <span className="muted">Sent count</span>
                    <strong>{selected.sentCount}</strong>
                  </div>
                  <div>
                    <span className="muted">Format</span>
                    <strong>{selected.format}</strong>
                  </div>
                  {selected.kind === "batch" && (
                    <div>
                      <span className="muted">Batch</span>
                      <strong>
                        {selected.count ?? 0} × {selected.threads ?? 0} threads /{" "}
                        {selected.batchSize ?? 0} per batch
                      </strong>
                    </div>
                  )}
                  <div>
                    <span className="muted">Key</span>
                    <strong className="mono">{selected.key ?? "—"}</strong>
                  </div>
                  <div>
                    <span className="muted">Size</span>
                    <strong>{formatBytes(selected.value)}</strong>
                  </div>
                </div>

                <div className="kafka-history-section">
                  <div className="kafka-section-heading">
                    <h3>Headers</h3>
                    <span className="muted">{headerEntries.length}</span>
                  </div>
                  {headerEntries.length > 0 ? (
                    <div className="kafka-history-headers">
                      {headerEntries.map(([key, value]) => (
                        <div className="kafka-history-header-row" key={key}>
                          <span className="mono">{key}</span>
                          <span className="mono muted">{value}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="muted">No headers</div>
                  )}
                </div>

                <div className="kafka-history-section">
                  <div className="kafka-section-heading">
                    <h3>Body</h3>
                  </div>
                  <div className="kafka-history-value-wrap">
                    {renderValue(selected)}
                  </div>
                </div>

                <div className="modal-footer">
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => onDelete(selected)}
                  >
                    Delete
                  </button>
                  <span className="spacer" />
                  <button
                    className="btn btn-primary"
                    onClick={() => onRestore(selected)}
                  >
                    Load into producer
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
