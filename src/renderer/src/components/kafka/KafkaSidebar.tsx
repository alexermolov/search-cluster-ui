import type { StoredKafkaConnection } from "../../../../shared/types";

type KafkaSidebarProps = {
  connections: StoredKafkaConnection[];
  activeId: string | null;
  theme: string;
  onToggleTheme: () => void;
  onOpenPalette: () => void;
  onClose: () => void;
  onOpenTools: () => void;
  onSelectConnection: (id: string) => void;
  onShareConnection: (connection: StoredKafkaConnection) => void;
  onEditConnection: (connection: StoredKafkaConnection) => void;
  onDeleteConnection: (connection: StoredKafkaConnection) => void;
  onAddConnection: () => void;
  onImport: () => void;
};

/** Connection list and global controls for the Kafka workspace. */
export function KafkaSidebar({
  connections,
  activeId,
  theme,
  onToggleTheme,
  onOpenPalette,
  onClose,
  onOpenTools,
  onSelectConnection,
  onShareConnection,
  onEditConnection,
  onDeleteConnection,
  onAddConnection,
  onImport,
}: KafkaSidebarProps) {
  return (
    <aside className="sidebar kafka-sidebar">
      <div className="sidebar-header">
        <span className="logo">◈</span> Kafka Browser
        <span className="spacer" />
        <button
          className="icon-btn"
          title="Command palette (Ctrl+K)"
          onClick={onOpenPalette}
        >
          ⌘K
        </button>
        <button
          className="icon-btn"
          title={
            theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
          }
          onClick={onToggleTheme}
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
          onClick={onOpenTools}
        >
          ⚙
        </button>
      </div>
      <div className="sidebar-label">Kafka connections</div>
      <div className="conn-list">
        {connections.map((connection) => (
          <div
            key={connection.id}
            className={`conn-item${connection.id === activeId ? " active" : ""}`}
            onClick={() => onSelectConnection(connection.id)}
          >
            <span
              className={`dot dot-${connection.id === activeId ? "green" : "unknown"}`}
            />
            <div className="conn-meta">
              <div className="conn-name">{connection.name}</div>
              <div className="conn-url">{connection.brokers}</div>
            </div>
            <div className="conn-actions">
              <button
                title="Share"
                onClick={(event) => {
                  event.stopPropagation();
                  onShareConnection(connection);
                }}
              >
                ⎘
              </button>
              <button
                title="Edit"
                onClick={(event) => {
                  event.stopPropagation();
                  onEditConnection(connection);
                }}
              >
                ✎
              </button>
              <button
                title="Delete"
                onClick={(event) => {
                  event.stopPropagation();
                  onDeleteConnection(connection);
                }}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
        {connections.length === 0 && (
          <div className="conn-empty">No Kafka connections</div>
        )}
      </div>
      <div style={{ display: "flex", gap: "6px" }}>
        <button className="btn btn-primary btn-block" onClick={onAddConnection}>
          + Add
        </button>
        <button className="btn btn-block" onClick={onImport}>
          Import
        </button>
      </div>
    </aside>
  );
}
