import { useState, useEffect, useRef } from "react";
import type { PostmanCollection } from "../../../../shared/postman";
import { CollectionTree } from "./CollectionTree";

export interface PostmanSidebarProps {
  sidebarWidth: number;
  loading: boolean;
  collections: PostmanCollection[];
  activeCollectionId: string | null;
  selectedRequestId: string | null;
  expanded: Set<string>;
  collapsedCollections: Set<string>;
  onClose: () => void;
  onOpenVariables: () => void;
  onOpenEnvironments: () => void;
  onOpenDatasets: () => void;
  onOpenCookies: () => void;
  onOpenHistory: () => void;
  onNewRequest: () => void;
  onNewCollection: () => void;
  onImportCollections: () => void;
  onImportCollectionsJson: () => void;
  onSelectRequest: (collectionId: string, requestId: string) => void;
  onToggleCollection: (collectionId: string) => void;
  onToggleFolder: (folderId: string) => void;
  onCollapseAllCollections: () => void;
  onExpandAllCollections: () => void;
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

interface SidebarImportRowProps {
  onNewCollection: () => void;
  onImportCollections: () => void;
  onImportCollectionsJson: () => void;
}

function SidebarImportRow({
  onNewCollection,
  onImportCollections,
  onImportCollectionsJson,
}: SidebarImportRowProps) {
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const importMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!importMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (
        importMenuRef.current &&
        !importMenuRef.current.contains(e.target as Node)
      ) {
        setImportMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [importMenuOpen]);

  return (
    <div className="product-row">
      <button
        type="button"
        className="btn btn-block"
        onClick={onNewCollection}
      >
        New collection
      </button>
      <div className="import-dropdown-wrap" ref={importMenuRef}>
        <div className="btn-group">
          <button
            type="button"
            className="btn"
            title="Import Postman collections or .http files"
            onClick={onImportCollections}
          >
            Import
          </button>
          <button
            type="button"
            className="btn btn-arrow"
            title="Import options"
            onClick={() => setImportMenuOpen((v) => !v)}
          >
            ▼
          </button>
        </div>
        {importMenuOpen && (
          <div className="dropdown import-menu-dropdown">
            <button
              type="button"
              className="dropdown-item"
              onClick={() => {
                setImportMenuOpen(false);
                onImportCollections();
              }}
            >
              Import from file…
            </button>
            <button
              type="button"
              className="dropdown-item"
              onClick={() => {
                setImportMenuOpen(false);
                onImportCollectionsJson();
              }}
            >
              Paste JSON
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function PostmanSidebar({
  sidebarWidth,
  loading,
  collections,
  activeCollectionId,
  selectedRequestId,
  expanded,
  collapsedCollections,
  onClose,
  onOpenVariables,
  onOpenEnvironments,
  onOpenDatasets,
  onOpenCookies,
  onOpenHistory,
  onNewRequest,
  onNewCollection,
  onImportCollections,
  onImportCollectionsJson,
  onSelectRequest,
  onToggleCollection,
  onToggleFolder,
  onCollapseAllCollections,
  onExpandAllCollections,
  onAddRequest,
  onAddFolder,
  onRenameCollection,
  onEditCollection,
  onEditFolder,
  onRenameNode,
  onDuplicateNode,
  onMoveNode,
  onDeleteCollection,
  onDeleteNode,
  onExportCollection,
  onRunCollection,
}: PostmanSidebarProps) {
  return (
    <aside className="sidebar postman-sidebar" style={{ width: sidebarWidth }}>
      <div className="sidebar-header">
        <span className="logo">✦</span> Postman
        <span className="spacer" />
        <div className="postman-sidebar-actions">
          <button
            type="button"
            className="icon-btn"
            title="Global & collection variables"
            onClick={onOpenVariables}
          >
            {"{ }"}
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Environments"
            onClick={onOpenEnvironments}
          >
            ENV
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Datasets: CSV/JSON data for collection runs"
            onClick={onOpenDatasets}
          >
            Data
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Cookies"
            onClick={onOpenCookies}
          >
            Cookie
          </button>
          <button
            type="button"
            className="icon-btn"
            title="History"
            onClick={onOpenHistory}
          >
            History
          </button>
        </div>
      </div>

      <div className="product-row">
        <button
          type="button"
          className="btn btn-block"
          onClick={onClose}
        >
          ← Product selection
        </button>
      </div>
      <div className="product-row">
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={onNewRequest}
        >
          + New request
        </button>
      </div>
      <SidebarImportRow
        onNewCollection={onNewCollection}
        onImportCollections={onImportCollections}
        onImportCollectionsJson={onImportCollectionsJson}
      />

      <div className="sidebar-label sidebar-label-row">
        <span>Collections</span>
        <span className="spacer" />
        <button
          type="button"
          className="icon-btn"
          title="Collapse all collections"
          aria-label="Collapse all collections"
          onClick={onCollapseAllCollections}
        >
          ⇲
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Expand all collections"
          aria-label="Expand all collections"
          onClick={onExpandAllCollections}
        >
          ⇱
        </button>
      </div>
      <div className="conn-list postman-collections">
        {loading ? (
          <div className="conn-empty">Loading…</div>
        ) : (
          <CollectionTree
            collections={collections}
            activeCollectionId={activeCollectionId}
            selectedRequestId={selectedRequestId}
            expanded={expanded}
            collapsedCollections={collapsedCollections}
            onSelectRequest={onSelectRequest}
            onToggleCollection={onToggleCollection}
            onToggleFolder={onToggleFolder}
            onAddRequest={onAddRequest}
            onAddFolder={onAddFolder}
            onRenameCollection={onRenameCollection}
            onEditCollection={onEditCollection}
            onEditFolder={onEditFolder}
            onRenameNode={onRenameNode}
            onDuplicateNode={onDuplicateNode}
            onMoveNode={onMoveNode}
            onDeleteCollection={onDeleteCollection}
            onDeleteNode={onDeleteNode}
            onExportCollection={onExportCollection}
            onRunCollection={onRunCollection}
          />
        )}
      </div>
    </aside>
  );
}
