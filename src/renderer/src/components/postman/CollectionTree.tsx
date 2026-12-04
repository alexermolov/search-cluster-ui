import type { MouseEvent as ReactMouseEvent } from "react";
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
  onRenameNode: (collectionId: string, nodeId: string) => void;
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
  depth: number;
  expanded: Set<string>;
  selectedRequestId: string | null;
  onSelectRequest: (collectionId: string, requestId: string) => void;
  onToggleFolder: (folderId: string) => void;
  onAddRequest: (collectionId: string, parentId: string | null) => void;
  onAddFolder: (collectionId: string, parentId: string | null) => void;
  onRenameNode: (collectionId: string, nodeId: string) => void;
  onDeleteNode: (collectionId: string, nodeId: string) => void;
}

function CollectionTreeNode({
  collectionId,
  node,
  depth,
  expanded,
  selectedRequestId,
  onToggleFolder,
  onSelectRequest,
  onAddRequest,
  onAddFolder,
  onRenameNode,
  onDeleteNode,
}: NodeProps) {
  const indent = { paddingLeft: 10 + depth * 14 };

  if (node.kind === "folder") {
    const open = expanded.has(node.id);
    return (
      <div className="postman-tree-branch">
        <div
          className="postman-tree-row postman-folder-row"
          style={indent}
          onClick={() => onToggleFolder(node.id)}
        >
          <span className="postman-tree-caret" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
          <span className="postman-folder-icon" aria-hidden="true">
            ▤
          </span>
          <span className="postman-tree-name" title={node.name}>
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
              title="Rename folder"
              onClick={stop(() => onRenameNode(collectionId, node.id))}
            >
              ✎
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
        {open && (
          <div>
            {node.items.length === 0 && (
              <div
                className="postman-tree-empty"
                style={{ paddingLeft: 10 + (depth + 1) * 14 }}
              >
                Empty folder
              </div>
            )}
            {node.items.map((child) => (
              <CollectionTreeNode
                key={child.id}
                collectionId={collectionId}
                node={child}
                depth={depth + 1}
                selectedRequestId={selectedRequestId}
                expanded={expanded}
                onSelectRequest={onSelectRequest}
                onToggleFolder={onToggleFolder}
                onAddRequest={onAddRequest}
                onAddFolder={onAddFolder}
                onRenameNode={onRenameNode}
                onDeleteNode={onDeleteNode}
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
      className={`postman-tree-row postman-request-row${selected ? " selected" : ""}`}
      style={indent}
      onClick={() => onSelectRequest(collectionId, node.id)}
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

export function CollectionTree({ collections, ...handlers }: Props) {
  return (
    <div className="postman-tree">
      {collections.length === 0 && (
        <div className="conn-empty">
          No collections yet. Import one or create a new request.
        </div>
      )}
      {collections.map((collection) => (
        <div className="postman-collection" key={collection.id}>
          <div
            className={`postman-tree-row postman-collection-row${
              collection.id === handlers.activeCollectionId ? " active" : ""
            }`}
            onClick={() => handlers.onSelectCollection(collection.id)}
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
                depth={0}
                selectedRequestId={handlers.selectedRequestId}
                expanded={handlers.expanded}
                onSelectRequest={handlers.onSelectRequest}
                onToggleFolder={handlers.onToggleFolder}
                onAddRequest={handlers.onAddRequest}
                onAddFolder={handlers.onAddFolder}
                onRenameNode={handlers.onRenameNode}
                onDeleteNode={handlers.onDeleteNode}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
