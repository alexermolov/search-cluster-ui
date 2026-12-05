import type { RedisKeyDetail, RedisKeyEntry } from "../../../../shared/types";
import { RedisKeyTree } from "./RedisKeyTree";
import { REDIS_MAX_LOADED_KEYS } from "./constants";
import { formatTtl, formatTtlHuman } from "./utils";

export interface RedisKeysPanelProps {
  keys: RedisKeyEntry[];
  separator: string;
  selectedKey: RedisKeyDetail | null;
  loadingKeys: boolean;
  loadingDetail: boolean;
  keyPattern: string;
  onChangePattern: (value: string) => void;
  onSearch: () => void;
  cursor: string;
  expandedFolders: Set<string>;
  onToggleFolder: (fullKey: string) => void;
  treeTop: number;
  treeHeight: number;
  onTreeScroll: (top: number, height: number) => void;
  onSelectKey: (key: string) => void;
  onLoadMore: () => void;
  onCreateKey: () => void;
  onEditKey: (detail: RedisKeyDetail) => void;
  onDeleteKey: (key: string) => void;
  onOpenTtl: (detail: RedisKeyDetail) => void;
  onOpenRename: (detail: RedisKeyDetail) => void;
}

export function RedisKeysPanel({
  keys,
  separator,
  selectedKey,
  loadingKeys,
  loadingDetail,
  keyPattern,
  onChangePattern,
  onSearch,
  cursor,
  expandedFolders,
  onToggleFolder,
  treeTop,
  treeHeight,
  onTreeScroll,
  onSelectKey,
  onLoadMore,
  onCreateKey,
  onEditKey,
  onDeleteKey,
  onOpenTtl,
  onOpenRename,
}: RedisKeysPanelProps) {
  return (
    <div className="redis-browser">
      <section className="redis-key-browser">
        <div className="redis-section-heading">
          <h2>Keys</h2>
          <span className="muted">{keys.length}</span>
        </div>
        <form
          className="redis-key-search"
          onSubmit={(event) => {
            event.preventDefault();
            onSearch();
          }}
        >
          <input
            className="input mono"
            placeholder="Filter keys or pattern…"
            value={keyPattern}
            onChange={(event) => onChangePattern(event.target.value)}
          />
          <button className="btn" type="submit" disabled={loadingKeys}>
            Search
          </button>
        </form>
        <RedisKeyTree
          entries={keys}
          separator={separator}
          selectedKey={selectedKey?.key ?? null}
          onSelectKey={onSelectKey}
          onToggleFolder={onToggleFolder}
          expandedFolders={expandedFolders}
          height={treeHeight}
          top={treeTop}
          onScroll={onTreeScroll}
        />
        {keys.length >= REDIS_MAX_LOADED_KEYS && cursor && (
          <div className="muted redis-key-limit">
            Showing the first {REDIS_MAX_LOADED_KEYS.toLocaleString()} keys.
            Narrow the pattern to see more.
          </div>
        )}
        {keys.length > 0 && keys.length < REDIS_MAX_LOADED_KEYS && cursor && (
          <div className="muted redis-key-limit">
            Scan incomplete — load more to find remaining matches.
          </div>
        )}
        <button
          className="btn btn-block"
          onClick={onLoadMore}
          disabled={
            !cursor || loadingKeys || keys.length >= REDIS_MAX_LOADED_KEYS
          }
        >
          {loadingKeys
            ? "Scanning…"
            : cursor
              ? "Load more"
              : "End of key scan"}
        </button>
        <button className="btn btn-primary btn-block" onClick={onCreateKey}>
          + Create key
        </button>
      </section>

      <section className="redis-key-detail">
        {!selectedKey ? (
          <div className="empty-state">
            <div className="empty-title">
              {loadingDetail ? "Loading key…" : "Select a key"}
            </div>
            <div>Browse, inspect, and edit Redis values.</div>
          </div>
        ) : (
          <>
            <div className="redis-section-heading">
              <div>
                <h2 className="mono">{selectedKey.key}</h2>
                <div className="muted">
                  <span title={formatTtlHuman(selectedKey.ttlMs)}>
                    {selectedKey.type} · {formatTtl(selectedKey.ttlMs)}
                  </span>
                </div>
              </div>
              <div className="redis-detail-actions">
                {selectedKey.type !== "stream" &&
                  selectedKey.type !== "other" &&
                  !selectedKey.truncated && (
                    <button className="btn" onClick={() => onEditKey(selectedKey)}>
                      Edit
                    </button>
                  )}
                <button className="btn" onClick={() => onOpenTtl(selectedKey)}>
                  Set TTL
                </button>
                <button className="btn" onClick={() => onOpenRename(selectedKey)}>
                  Rename
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => onDeleteKey(selectedKey.key)}
                >
                  Delete
                </button>
              </div>
            </div>
            {selectedKey.truncated && (
              <div className="muted redis-key-limit">
                {selectedKey.type === "stream"
                  ? "Only the first 100 stream entries are shown."
                  : "Only the first 1,000 collection values are shown; editing is disabled to preserve the remaining data."}
              </div>
            )}
            <pre className="redis-key-value">
              {JSON.stringify(selectedKey.value, null, 2)}
            </pre>
          </>
        )}
      </section>
    </div>
  );
}
