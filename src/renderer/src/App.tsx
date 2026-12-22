import { useEffect, useState } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { ConnectionForm } from "./components/ConnectionForm";
import { KafkaWorkspace } from "./components/kafka/KafkaWorkspace";
import { MockServerWorkspace } from "./components/mockServer/MockServerWorkspace";
import { PostmanWorkspace } from "./components/postman/PostmanWorkspace";
import { RedisWorkspace } from "./components/redis/RedisWorkspace";
import { Sidebar } from "./components/Sidebar";
import { ToastContainer } from "./components/ToastContainer";
import { ToolsDialog } from "./components/ToolsDialog";
import { Workspace } from "./components/elasticsearch/Workspace";
import { useApp } from "./store";

export function App() {
  const init = useApp((s) => s.init);
  const editor = useApp((s) => s.editor);
  const [mode, setMode] = useState<
    "picker" | "search" | "kafka" | "redis" | "postman" | "mockserver"
  >("picker");
  const [toolsOpen, setToolsOpen] = useState(false);
  const appVersion = (import.meta.env.VITE_APP_VERSION as string) ?? "";

  useEffect(() => {
    void init();
  }, [init]);

  if (mode === "picker") {
    return (
      <>
        <main className="product-picker">
          <button
            className="btn tools-floating-btn"
            title="Tools (date & time formats)"
            onClick={() => setToolsOpen(true)}
          >
            ⚙
          </button>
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
              <button
                className="product-card"
                onClick={() => setMode("search")}
              >
                <span
                  className="product-card-icon elastic-icon"
                  aria-hidden="true"
                >
                  ◉
                </span>
                <span className="product-card-title">Elasticsearch</span>
                <span className="product-card-description">
                  Manage Elasticsearch and OpenSearch clusters, indices, and
                  queries.
                </span>
                <span className="product-card-action">
                  Open cluster browser <span aria-hidden="true">→</span>
                </span>
              </button>
              <button className="product-card" onClick={() => setMode("kafka")}>
                <span
                  className="product-card-icon kafka-icon"
                  aria-hidden="true"
                >
                  ▤
                </span>
                <span className="product-card-title">Apache Kafka</span>
                <span className="product-card-description">
                  Browse topics, inspect messages, and find consumer
                  subscriptions.
                </span>
                <span className="product-card-action">
                  Open Kafka browser <span aria-hidden="true">→</span>
                </span>
              </button>
              <button
                className="product-card"
                onClick={() => setMode("redis")}
              >
                <span
                  className="product-card-icon redis-icon"
                  aria-hidden="true"
                >
                  ◉
                </span>
                <span className="product-card-title">Redis</span>
                <span className="product-card-description">
                  Browse and edit keys, inspect server info, and run Redis
                  commands.
                </span>
                <span className="product-card-action">
                  Open Redis browser <span aria-hidden="true">→</span>
                </span>
              </button>
              <button
                className="product-card"
                onClick={() => setMode("postman")}
              >
                <span
                  className="product-card-icon postman-icon"
                  aria-hidden="true"
                >
                  ✈
                </span>
                <span className="product-card-title">Postman</span>
                <span className="product-card-description">
                  Build, send, and organise HTTP requests in reusable
                  collections.
                </span>
                <span className="product-card-action">
                  Open API client <span aria-hidden="true">→</span>
                </span>
              </button>
              <button
                className="product-card"
                onClick={() => setMode("mockserver")}
              >
                <span
                  className="product-card-icon mock-server-icon"
                  aria-hidden="true"
                >
                  ⚡
                </span>
                <span className="product-card-title">Mock Server</span>
                <span className="product-card-description">
                  Serve saved response examples from Postman collections over
                  local HTTP.
                </span>
                <span className="product-card-action">
                  Open mock server <span aria-hidden="true">→</span>
                </span>
              </button>
            </div>
            <div className="product-picker-hint">Ctrl+K — Command palette</div>
          </div>
        </main>
        <ToolsDialog open={toolsOpen} onClose={() => setToolsOpen(false)} />
        <ToastContainer />
      </>
    );
  }

  if (mode === "kafka")
    return (
      <>
        <KafkaWorkspace onClose={() => setMode("picker")} />
        <ToastContainer />
      </>
    );
  if (mode === "redis")
    return (
      <>
        <RedisWorkspace onClose={() => setMode("picker")} />
        <ToastContainer />
      </>
    );
  if (mode === "postman")
    return (
      <>
        <PostmanWorkspace onClose={() => setMode("picker")} />
        <ToastContainer />
      </>
    );
  if (mode === "mockserver")
    return (
      <>
        <MockServerWorkspace onClose={() => setMode("picker")} />
        <ToastContainer />
      </>
    );

  return (
    <div className="app">
      <Sidebar onBack={() => setMode("picker")} />
      <Workspace />
      {editor && (
        <ConnectionForm
          key={editor.connection?.id ?? "new"}
          connection={editor.connection}
        />
      )}
      <CommandPalette />
      <ToastContainer />
    </div>
  );
}
