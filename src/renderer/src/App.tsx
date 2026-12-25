import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { CommandPalette } from "./components/CommandPalette";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ConnectionForm } from "./components/ConnectionForm";
import { KafkaWorkspace } from "./components/kafka/KafkaWorkspace";
import { MockServerWorkspace } from "./components/mockServer/MockServerWorkspace";
import { PostmanWorkspace } from "./components/postman/PostmanWorkspace";
import { ProductNav } from "./components/ProductNav";
import { RedisWorkspace } from "./components/redis/RedisWorkspace";
import { SettingsDialog } from "./components/SettingsDialog";
import { Sidebar } from "./components/Sidebar";
import { ToastContainer } from "./components/ToastContainer";
import { ToolsButton } from "./components/ToolsButton";
import { ToolsDialog } from "./components/ToolsDialog";
import { Workspace } from "./components/elasticsearch/Workspace";
import { PRODUCTS, type ProductId } from "./products";
import { useApp } from "./store";
import { useAppSettings } from "./appSettings";
import type { AppCheckUpdateResult } from "../../shared/ipc";

type View = "picker" | ProductId;

/**
 * Every product opened during the session stays mounted (hidden via CSS) so
 * switching between products never discards the user's in-progress work.
 */
const HOSTED_PRODUCTS: ProductId[] = [
  "search",
  "kafka",
  "redis",
  "postman",
  "mockserver",
];

export function App() {
  const init = useApp((s) => s.init);
  const editor = useApp((s) => s.editor);
  const [view, setView] = useState<View>("picker");
  const [openProducts, setOpenProducts] = useState<ProductId[]>([]);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [updateDialog, setUpdateDialog] = useState<AppCheckUpdateResult | null>(
    null,
  );
  const appVersion = (import.meta.env.VITE_APP_VERSION as string) ?? "";

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const shouldCheck = useAppSettings.getState().checkForUpdatesOnStartup;
      if (!shouldCheck) return;
      void api.appCheckUpdate().then((result) => {
        if (result?.updateAvailable) {
          setUpdateDialog(result);
        }
      });
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

  const showPicker = useCallback(() => setView("picker"), []);

  const selectProduct = useCallback((id: ProductId) => {
    setOpenProducts((current) =>
      current.includes(id) ? current : [...current, id],
    );
    setView(id);
  }, []);

  const isOpen = (id: ProductId) => openProducts.includes(id);

  return (
    <div className="app-shell">
      <ProductNav
        active={view === "picker" ? null : view}
        openProducts={openProducts}
        onSelect={selectProduct}
        onHome={showPicker}
      />
      <div className="app-shell-body">
        {view === "picker" && (
          <main className="product-picker">
            <div className="picker-floating-actions">
              <ToolsButton onClick={() => setToolsOpen(true)} className="btn" />
              <button
                className="btn"
                title="Settings"
                aria-label="Application settings"
                onClick={() => setSettingsOpen(true)}
              >
                ⚙
              </button>
            </div>
            <div className="product-picker-content">
              <div className="product-picker-brand">
                <span className="logo">◈</span>
                <span>Search Cluster UI</span>
                <span className="product-picker-version">v{appVersion}</span>
              </div>
              <p className="product-picker-eyebrow">WELCOME</p>
              <h1>Choose a product</h1>
              <p className="product-picker-description">
                Select the environment you want to work with.
              </p>
              <div className="product-cards">
                {PRODUCTS.map((product) => {
                  const opened = isOpen(product.id);
                  return (
                    <button
                      key={product.id}
                      className="product-card"
                      onClick={() => selectProduct(product.id)}
                    >
                      <span
                        className={`product-card-icon ${product.iconClass}`}
                        aria-hidden="true"
                      >
                        {product.icon}
                      </span>
                      <span className="product-card-title">{product.title}</span>
                      <span className="product-card-description">
                        {product.cardDescription}
                      </span>
                      <span className="product-card-action">
                        {opened ? `Return to ${product.label}` : product.action}{" "}
                        <span aria-hidden="true">→</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="product-picker-hint">
                Ctrl+K — Command palette · Alt+1…5 — Switch products
              </div>
            </div>
            <ToolsDialog open={toolsOpen} onClose={() => setToolsOpen(false)} />
            <SettingsDialog
              open={settingsOpen}
              onClose={() => setSettingsOpen(false)}
              appVersion={appVersion}
            />
          </main>
        )}

        {HOSTED_PRODUCTS.map((id) =>
          isOpen(id) ? (
            <div
              key={id}
              className="workspace-host"
              data-product={id}
              hidden={view !== id}
            >
              {id === "search" && (
                <div className="app">
                  <Sidebar onBack={showPicker} />
                  <Workspace isActive={view === "search"} />
                  {editor && (
                    <ConnectionForm
                      key={editor.connection?.id ?? "new"}
                      connection={editor.connection}
                    />
                  )}
                  <CommandPalette />
                </div>
              )}
              {id === "kafka" && (
                <KafkaWorkspace
                  onClose={showPicker}
                  isActive={view === "kafka"}
                />
              )}
              {id === "redis" && (
                <RedisWorkspace
                  onClose={showPicker}
                  isActive={view === "redis"}
                />
              )}
              {id === "postman" && (
                <PostmanWorkspace
                  onClose={showPicker}
                  isActive={view === "postman"}
                />
              )}
              {id === "mockserver" && (
                <MockServerWorkspace onClose={showPicker} />
              )}
            </div>
          ) : null,
        )}
      </div>
      <ToastContainer />
      {updateDialog && (
        <ConfirmDialog
          title="Update available"
          message={
            <div>
              <p>
                A new version <strong>v{updateDialog.latestVersion}</strong> is
                available.
              </p>
              <p className="muted">
                Current version: v{updateDialog.currentVersion}
              </p>
            </div>
          }
          confirmLabel="Open download page"
          onConfirm={() => {
            void api.openExternal(updateDialog.releaseUrl!);
            setUpdateDialog(null);
          }}
          onCancel={() => setUpdateDialog(null)}
        />
      )}
    </div>
  );
}
