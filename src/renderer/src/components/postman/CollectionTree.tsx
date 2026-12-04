import { useMemo, useState } from "react";
import type {
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import type {
  CollectionNode,
  PostmanCollection,
} from "../../../../shared/postman";
import { countRequests } from "../../../../shared/postman";

interface TreeHandlers {
  activeCollectionId: string | null;
  selectedRequestId: string | null;
  expanded: Set<string>;
  onSelectCollection: (collectionId: string) => void;
  onSelectRequest: (collectionId: string, requestId: string) => void;
  onToggleFolder: (folderId: string) => void;
  onAddRequest: (collectionId: string, parentId: string | null) => void;
  onAddFolder: (collectionId: string, parentId: string | null) => void;
  onRenameCollection: (collectionId: string) => void;
  onEditCollection: (collectionId: string) => void;
  onEditFolder: (collectionId: string, nodeId: string) => void;
  onRenameNode: (collectionId: string, nodeId: string) => void;
  onDuplicateNode: (collectionId: string, nodeId: string) => void;
  onMoveNode: (
    sourceCollectionId: string,
    nodeId: string,
    targetCollectionId: string,
    parentId: string | null,
    index: number,
  ) => void;
  onDeleteCollection: (collectionId: string) => void;
  onDeleteNode: (collectionId: string, nodeId: string) => void;
  onExportCollection: (collectionId: string) => void;
}

interface Props extends TreeHandlers {
  collections: PostmanCollection[];
}

const KNOWN_METHODS = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
]);

function methodClass(method: string): string {
  const normalized = method.toLowerCase();
  return KNOWN_METHODS.has(normalized) ? normalized : "other";
}

function stop(handler: () => void) {
  return (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    handler();
  };
}

function ActionButton({
  title,
  children,
  onClick,
  danger = false,
}: {
  title: string;
  children: string;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={`postman-row-action${danger ? " danger" : ""}`}
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface NodeProps {
  collectionId: string;
  node: CollectionNode;
  parentId: string | null;
  index: number;
  depth: number;
  expanded: Set<string>;
  selectedRequestId: string | null;
  onSelectRequest: (collectionId: string, requestId: string) => void;
  onToggleFolder: (folderId: string) => void;
  onEditFolder: (collectionId: string, nodeId: string) => void;
  onAddRequest: (collectionId: string, parentId: string | null) => void;
  onAddFolder: (collectionId: string, parentId: string | null) => void;
  onRenameNode: (collectionId: string, nodeId: string) => void;
  onDuplicateNode: (collectionId: string, nodeId: string) => void;
  onMoveNode: (
    sourceCollectionId: string,
    nodeId: string,
    targetCollectionId: string,
    parentId: string | null,
    index: number,
  ) => void;
  onDeleteNode: (collectionId: string, nodeId: string) => void;
  query: string;
  draggedNodeId: string | null;
  setDraggedNodeId: (nodeId: string | null) => void;
}

function handleDrop(
  event: ReactDragEvent<HTMLDivElement>,
  targetCollectionId: string,
  targetNodeId: string | null,
  targetParentId: string | null,
  targetIndex: number,
  onMoveNode: NodeProps["onMoveNode"],
): void {
  event.preventDefault();
  event.stopPropagation();
  let payload: { collectionId?: string; nodeId?: string } = {};
  try {
    payload = JSON.parse(event.dataTransfer.getData("text/plain")) as typeof payload;
  } catch {
    return;
  }
  if (!payload.collectionId || !payload.nodeId || payload.nodeId === targetNodeId) return;
  onMoveNode(payload.collectionId, payload.nodeId, targetCollectionId, targetParentId, targetIndex);
}

function CollectionTreeNode({
  collectionId,
  node,
  parentId,
  index,
  depth,
  expanded,
  selectedRequestId,
  onToggleFolder,
  onEditFolder,
  onSelectRequest,
  onAddRequest,
  onAddFolder,
  onRenameNode,
  onDuplicateNode,
  onMoveNode,
  onDeleteNode,
  query,
  draggedNodeId,
  setDraggedNodeId,
}: NodeProps) {
  const indent = { paddingLeft: 10 + depth * 14 };
  const normalizedQuery = query.trim().toLowerCase();

  if (node.kind === "folder") {
    const open = expanded.has(node.id);
    const visibleItems = node.items.filter((item) => {
      if (!normalizedQuery) return true;
      if (item.name.toLowerCase().includes(normalizedQuery)) return true;
      return item.kind === "folder" && containsMatchingNode(item, normalizedQuery);
    });
    const shownOpen = open || normalizedQuery.length > 0;
    return (
      <div className="postman-tree-branch">
        <div
          className={`postman-tree-row postman-folder-row${draggedNodeId === node.id ? " dragging" : ""}`}
          style={indent}
          onClick={() => onToggleFolder(node.id)}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            setDraggedNodeId(node.id);
            event.dataTransfer.setData(
              "text/plain",
              JSON.stringify({ collectionId, nodeId: node.id }),
            );
          }}
          onDragEnd={() => setDraggedNodeId(null)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const position = (event.clientY - rect.top) / rect.height;
            if (position < 0.25) {
              handleDrop(event, collectionId, node.id, parentId, index, onMoveNode);
            } else if (position > 0.75) {
              handleDrop(event, collectionId, node.id, parentId, index + 1, onMoveNode);
            } else {
              handleDrop(event, collectionId, node.id, node.id, node.items.length, onMoveNode);
            }
            setDraggedNodeId(null);
          }}
        >
          <span className="postman-tree-caret" aria-hidden="true">
            {shownOpen ? "▾" : "▸"}
          </span>
          <span className="postman-folder-icon" aria-hidden="true">
            ▤
          </span>
          <span className="postman-tree-name" title={`${node.name}${node.description ? `\n${node.description}` : ""}`}>
            {node.name}
          </span>
          <span className="postman-tree-count">
            {countRequests(node.items)}
          </span>
          <span className="postman-row-actions">
            <ActionButton
              title="New request in folder"
              onClick={stop(() => onAddRequest(collectionId, node.id))}
            >
              ＋
            </ActionButton>
            <ActionButton
              title="New folder"
              onClick={stop(() => onAddFolder(collectionId, node.id))}
            >
              ⊞
            </ActionButton>
            <ActionButton
              title="Edit folder details and settings"
              onClick={stop(() => onEditFolder(collectionId, node.id))}
            >
              ⚙
            </ActionButton>
            <ActionButton
              title="Rename folder"
              onClick={stop(() => onRenameNode(collectionId, node.id))}
            >
              ✎
            </ActionButton>
            <ActionButton
              title="Duplicate folder"
              onClick={stop(() => onDuplicateNode(collectionId, node.id))}
            >
              ⧉
            </ActionButton>
            <ActionButton
              title="Delete folder"
              danger
              onClick={stop(() => onDeleteNode(collectionId, node.id))}
            >
              ✕
            </ActionButton>
          </span>
        </div>
        {shownOpen && (
          <div>
            {visibleItems.length === 0 && (
              <div
                className="postman-tree-empty"
                style={{ paddingLeft: 10 + (depth + 1) * 14 }}
              >
                Empty folder
              </div>
            )}
            {visibleItems.map((child) => (
              <CollectionTreeNode
                key={child.id}
                collectionId={collectionId}
                node={child}
                parentId={node.id}
                index={node.items.indexOf(child)}
                depth={depth + 1}
                selectedRequestId={selectedRequestId}
                expanded={expanded}
                onSelectRequest={onSelectRequest}
                onToggleFolder={onToggleFolder}
                onEditFolder={onEditFolder}
                onAddRequest={onAddRequest}
                onAddFolder={onAddFolder}
                onRenameNode={onRenameNode}
                onDuplicateNode={onDuplicateNode}
                onMoveNode={onMoveNode}
                onDeleteNode={onDeleteNode}
                query={query}
                draggedNodeId={draggedNodeId}
                setDraggedNodeId={setDraggedNodeId}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const selected = selectedRequestId === node.id;
  return (
    <div
      className={`postman-tree-row postman-request-row${selected ? " selected" : ""}${draggedNodeId === node.id ? " dragging" : ""}`}
      style={indent}
      onClick={() => onSelectRequest(collectionId, node.id)}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        setDraggedNodeId(node.id);
        event.dataTransfer.setData(
          "text/plain",
          JSON.stringify({ collectionId, nodeId: node.id }),
        );
      }}
      onDragEnd={() => setDraggedNodeId(null)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const after = event.clientY >= rect.top + rect.height / 2;
        handleDrop(
          event,
          collectionId,
          node.id,
          parentId,
          index + (after ? 1 : 0),
          onMoveNode,
        );
        setDraggedNodeId(null);
      }}
    >
      <span className={`pm-method pm-method-${methodClass(node.request.method)}`}>
        {node.request.method}
      </span>
      <span className="postman-tree-name" title={node.name}>
        {node.name}
      </span>
      <span className="postman-row-actions">
        <ActionButton
          title="Rename request"
          onClick={stop(() => onRenameNode(collectionId, node.id))}
        >
          ✎
        </ActionButton>
        <ActionButton
          title="Duplicate request"
          onClick={stop(() => onDuplicateNode(collectionId, node.id))}
        >
          ⧉
        </ActionButton>
        <ActionButton
          title="Delete request"
          danger
          onClick={stop(() => onDeleteNode(collectionId, node.id))}
        >
          ✕
        </ActionButton>
      </span>
    </div>
  );
}

function containsMatchingNode(node: CollectionNode, query: string): boolean {
  return (
    node.name.toLowerCase().includes(query) ||
    (node.kind === "folder" &&
      node.items.some((child) => containsMatchingNode(child, query)))
  );
}

export function CollectionTree({ collections, ...handlers }: Props) {
  const [query, setQuery] = useState("");
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const filteredCollections = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return collections;
    return collections.filter(
      (collection) =>
        collection.name.toLowerCase().includes(normalized) ||
        collection.items.some((item) => containsMatchingNode(item, normalized)),
    );
  }, [collections, query]);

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
      {filteredCollections.map((collection) => (
        <div className="postman-collection" key={collection.id}>
          <div
            className={`postman-tree-row postman-collection-row${
              collection.id === handlers.activeCollectionId ? " active" : ""
            }`}
            onClick={() => handlers.onSelectCollection(collection.id)}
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
            }}
          >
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
                title="Export collection"
                onClick={stop(() =>
                  handlers.onExportCollection(collection.id),
                )}
              >
                ↓
              </ActionButton>
              <ActionButton
                title="Rename collection"
                onClick={stop(() =>
                  handlers.onRenameCollection(collection.id),
                )}
              >
                ✎
              </ActionButton>
              <ActionButton
                title="Delete collection"
                danger
                onClick={stop(() =>
                  handlers.onDeleteCollection(collection.id),
                )}
              >
                ✕
              </ActionButton>
            </span>
          </div>
          <div className="postman-collection-items">
            {collection.items.length === 0 && (
              <div className="postman-tree-empty" style={{ paddingLeft: 22 }}>
                Empty collection
              </div>
            )}
            {collection.items.map((node) => (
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
                query={
                  collection.name.toLowerCase().includes(query.trim().toLowerCase())
                    ? ""
                    : query
                }
                draggedNodeId={draggedNodeId}
                setDraggedNodeId={setDraggedNodeId}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
