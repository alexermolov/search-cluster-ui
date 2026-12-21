import type { DragEvent as ReactDragEvent } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { CollectionNode } from "../../../../shared/postman";

export interface TreeHandlers {
  activeCollectionId: string | null;
  selectedRequestId: string | null;
  expanded: Set<string>;
  collapsedCollections: Set<string>;
  onSelectRequest: (collectionId: string, requestId: string) => void;
  onToggleCollection: (collectionId: string) => void;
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
  onRunCollection: (collectionId: string) => void;
}

export interface NodeProps {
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

export const KNOWN_METHODS = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
]);

export function methodClass(method: string): string {
  const normalized = method.toLowerCase();
  return KNOWN_METHODS.has(normalized) ? normalized : "other";
}

export function stop(handler: () => void) {
  return (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    handler();
  };
}

export function handleDrop(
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

export function containsMatchingNode(node: CollectionNode, query: string): boolean {
  return (
    node.name.toLowerCase().includes(query) ||
    (node.kind === "folder" &&
      node.items.some((child) => containsMatchingNode(child, query)))
  );
}
