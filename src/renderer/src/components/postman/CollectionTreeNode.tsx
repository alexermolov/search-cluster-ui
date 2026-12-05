import { countRequests } from "../../../../shared/postman";
import { ActionButton } from "./ActionButton";
import {
  type NodeProps,
  containsMatchingNode,
  handleDrop,
  methodClass,
  stop,
} from "./collectionTreeHelpers";

export function CollectionTreeNode({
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
