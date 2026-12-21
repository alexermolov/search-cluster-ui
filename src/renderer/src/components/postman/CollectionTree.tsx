import { useMemo, useState } from "react";
import type { PostmanCollection } from "../../../../shared/postman";
import { countRequests } from "../../../../shared/postman";
import {
  bookmarkStorageKey,
  bookmarkedFirst,
  useBookmarks,
} from "../../bookmarks";
import { BookmarkStar } from "../BookmarkStar";
import { ActionButton } from "./ActionButton";
import { CollectionTreeNode } from "./CollectionTreeNode";
import {
  type TreeHandlers,
  containsMatchingNode,
  handleDrop,
  stop,
} from "./collectionTreeHelpers";

interface Props extends TreeHandlers {
  collections: PostmanCollection[];
}

export function CollectionTree({ collections, ...handlers }: Props) {
  const [query, setQuery] = useState("");
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const collectionBookmarks = useBookmarks(
    bookmarkStorageKey("postman.collections"),
  );
  const filteredCollections = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const filtered = normalized
      ? collections.filter(
          (collection) =>
            collection.name.toLowerCase().includes(normalized) ||
            collection.items.some((item) =>
              containsMatchingNode(item, normalized),
            ),
        )
      : collections;
    return bookmarkedFirst(
      filtered,
      (collection) => collection.id,
      collectionBookmarks.names,
    );
  }, [collections, query, collectionBookmarks.names]);

  return (
    <div className="postman-tree">
      <input
        type="search"
        className="input postman-tree-search"
        placeholder="Search collections and requests"
        aria-label="Search collections and requests"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {collections.length === 0 && (
        <div className="conn-empty">
          No collections yet. Import one or create a new request.
        </div>
      )}
      {collections.length > 0 && filteredCollections.length === 0 && (
        <div className="conn-empty">No matching collection or request.</div>
      )}
      {filteredCollections.map((collection) => {
        const normalizedQuery = query.trim().toLowerCase();
        const nameMatches =
          normalizedQuery === "" ||
          collection.name.toLowerCase().includes(normalizedQuery);
        // When only a nested request matches, hide sibling nodes that don't.
        const visibleItems =
          normalizedQuery === "" || nameMatches
            ? collection.items
            : collection.items.filter((item) =>
                containsMatchingNode(item, normalizedQuery),
              );
        const collapsed = handlers.collapsedCollections.has(collection.id);
        // Keep matches visible while searching, even if the collection is collapsed.
        const shownOpen = !collapsed || normalizedQuery.length > 0;
        return (
        <div className="postman-collection" key={collection.id}>
          <div
            className={`postman-tree-row postman-collection-row${
              collection.id === handlers.activeCollectionId ? " active" : ""
            }`}
            onClick={() => handlers.onToggleCollection(collection.id)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              handleDrop(
                event,
                collection.id,
                null,
                null,
                collection.items.length,
                handlers.onMoveNode,
              );
              setDraggedNodeId(null);
              if (collapsed) handlers.onToggleCollection(collection.id);
            }}
          >
            <span className="postman-tree-caret" aria-hidden="true">
              {shownOpen ? "▾" : "▸"}
            </span>
            <BookmarkStar
              active={collectionBookmarks.isBookmarked(collection.id)}
              onToggle={() => collectionBookmarks.toggleBookmark(collection.id)}
              label={collection.name}
            />
            <span className="postman-collection-mark" aria-hidden="true">
              ▣
            </span>
            <span className="postman-tree-name" title={collection.name}>
              {collection.name}
            </span>
            <span className="postman-tree-count">
              {countRequests(collection.items)}
            </span>
            <span className="postman-row-actions">
              <ActionButton
                title="New request"
                onClick={stop(() => handlers.onAddRequest(collection.id, null))}
              >
                ＋
              </ActionButton>
              <ActionButton
                title="New folder"
                onClick={stop(() => handlers.onAddFolder(collection.id, null))}
              >
                ⊞
              </ActionButton>
              <ActionButton
                title="Edit collection details and settings"
                onClick={stop(() => handlers.onEditCollection(collection.id))}
              >
                ⚙
              </ActionButton>
              <ActionButton
                title="Run collection"
                onClick={stop(() => handlers.onRunCollection(collection.id))}
              >
                ▶
              </ActionButton>
              <ActionButton
                title="Export collection"
                onClick={stop(() => handlers.onExportCollection(collection.id))}
              >
                ↓
              </ActionButton>
              <ActionButton
                title="Rename collection"
                onClick={stop(() => handlers.onRenameCollection(collection.id))}
              >
                ✎
              </ActionButton>
              <ActionButton
                title="Delete collection"
                danger
                onClick={stop(() => handlers.onDeleteCollection(collection.id))}
              >
                ✕
              </ActionButton>
            </span>
          </div>
          {shownOpen && (
            <div className="postman-collection-items">
              {collection.items.length === 0 && (
                <div className="postman-tree-empty" style={{ paddingLeft: 22 }}>
                  Empty collection
                </div>
              )}
              {visibleItems.map((node) => (
                <CollectionTreeNode
                  key={node.id}
                  collectionId={collection.id}
                  node={node}
                  parentId={null}
                  index={collection.items.indexOf(node)}
                  depth={0}
                  selectedRequestId={handlers.selectedRequestId}
                  expanded={handlers.expanded}
                  onSelectRequest={handlers.onSelectRequest}
                  onToggleFolder={handlers.onToggleFolder}
                  onEditFolder={handlers.onEditFolder}
                  onAddRequest={handlers.onAddRequest}
                  onAddFolder={handlers.onAddFolder}
                  onRenameNode={handlers.onRenameNode}
                  onDuplicateNode={handlers.onDuplicateNode}
                  onMoveNode={handlers.onMoveNode}
                  onDeleteNode={handlers.onDeleteNode}
                  query={nameMatches ? "" : query}
                  draggedNodeId={draggedNodeId}
                  setDraggedNodeId={setDraggedNodeId}
                />
              ))}
            </div>
          )}
        </div>
        );
      })}
    </div>
  );
}
