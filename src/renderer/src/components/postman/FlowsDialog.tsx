import { useEffect, useMemo, useRef, useState } from "react";
import type {
  HttpKeyValue,
  PostmanCollection,
} from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import { FlowCanvas } from "./FlowCanvas";
import {
  addFlowEdge,
  createFlow,
  createFlowFromCollection,
  loadFlows,
  makeFlowNode,
  moveFlowNode,
  patchFlowNodeConfig,
  removeFlowEdge,
  removeFlowNode,
  renameFlow,
  replaceFlowNode,
  saveFlows,
  stringifyFlowValue,
  type Flow,
  type FlowNode,
} from "./flowModel";
import {
  createFlowHandle,
  runFlow,
  type FlowHistoryPayload,
  type FlowRunEntry,
  type FlowRunHandle,
  type FlowRunSummary,
} from "./flowRunner";
import type { PostmanCookie, PostmanEnvironment } from "./postmanStorage";

export interface FlowsDialogProps {
  open: boolean;
  onClose: () => void;
  collections: PostmanCollection[];
  environments: PostmanEnvironment[];
  activeEnvironmentId: string | null;
  globals: HttpKeyValue[];
  cookies: PostmanCookie[];
  onGlobalsChange: (next: HttpKeyValue[]) => void;
  onEnvironmentVariablesChange: (
    environmentId: string,
    items: HttpKeyValue[],
  ) => void;
  onCollectionVariablesChange: (
    collectionId: string,
    items: HttpKeyValue[],
  ) => void;
  onCookiesChange: (next: PostmanCookie[]) => void;
  onHistory: (payload: FlowHistoryPayload) => void;
}

export function FlowsDialog({
  open,
  onClose,
  collections,
  environments,
  activeEnvironmentId,
  globals,
  cookies,
  onGlobalsChange,
  onEnvironmentVariablesChange,
  onCollectionVariablesChange,
  onCookiesChange,
  onHistory,
}: FlowsDialogProps) {
  const [flows, setFlows] = useState<Flow[]>([]);
  const flowsRef = useRef<Flow[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [linking, setLinking] = useState<{
    from: string;
    port: string;
  } | null>(null);
  const [fromCollectionId, setFromCollectionId] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [entries, setEntries] = useState<FlowRunEntry[]>([]);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [summary, setSummary] = useState<FlowRunSummary | null>(null);
  const [running, setRunning] = useState(false);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const handleRef = useRef<FlowRunHandle | null>(null);
  const consoleRef = useRef<HTMLDivElement | null>(null);

  const selectedFlow =
    flows.find((flow) => flow.id === selectedFlowId) ?? null;

  // Fresh state every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    const loaded = loadFlows();
    flowsRef.current = loaded;
    setFlows(loaded);
    setSelectedFlowId(loaded[0]?.id ?? null);
    setSelectedNodeId(null);
    setLinking(null);
    setFromCollectionId(collections[0]?.id ?? "");
    setConfirmingDeleteId(null);
    setEntries([]);
    setOutputs([]);
    setSummary(null);
    setRunning(false);
    setActiveNodeId(null);
    setExpandedEntryId(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the console scrolled to the newest output while running.
  useEffect(() => {
    if (running && consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [entries, outputs, running]);

  function commitFlows(next: Flow[]): void {
    flowsRef.current = next;
    setFlows(next);
    saveFlows(next);
  }

  function replaceFlow(nextFlow: Flow): void {
    commitFlows(
      flowsRef.current.map((flow) =>
        flow.id === nextFlow.id ? nextFlow : flow,
      ),
    );
  }

  function updateSelectedFlow(updater: (flow: Flow) => Flow): void {
    const current =
      flowsRef.current.find((flow) => flow.id === selectedFlowId) ?? null;
    if (current === null) return;
    replaceFlow(updater(current));
  }

  function selectFlow(flowId: string): void {
    if (running) return;
    setSelectedFlowId(flowId);
    setSelectedNodeId(null);
    setLinking(null);
    setConfirmingDeleteId(null);
    setEntries([]);
    setOutputs([]);
    setSummary(null);
    setExpandedEntryId(null);
  }

  function createNewFlow(): void {
    if (running) return;
    const existingNames = new Set(
      flowsRef.current.map((flow) => flow.name),
    );
    let index = flowsRef.current.length + 1;
    let name = `Flow ${index}`;
    while (existingNames.has(name)) {
      index += 1;
      name = `Flow ${index}`;
    }
    const flow = createFlow(name);
    commitFlows([...flowsRef.current, flow]);
    selectFlow(flow.id);
  }

  function createFlowFromSelectedCollection(): void {
    if (running) return;
    const collection =
      collections.find((item) => item.id === fromCollectionId) ?? null;
    if (collection === null) return;
    const flow = createFlowFromCollection(collection);
    if (flow.nodes.length === 0) {
      addToast("This collection has no requests yet", "error");
      return;
    }
    const existingNames = new Set(
      flowsRef.current.map((item) => item.name),
    );
    let name = flow.name;
    let suffix = 2;
    while (existingNames.has(name)) {
      name = `${flow.name} ${suffix}`;
      suffix += 1;
    }
    const nextFlow = { ...flow, name };
    commitFlows([...flowsRef.current, nextFlow]);
    selectFlow(nextFlow.id);
  }

  function deleteFlow(flowId: string): void {
    if (running) return;
    if (confirmingDeleteId !== flowId) {
      setConfirmingDeleteId(flowId);
      return;
    }
    const next = flowsRef.current.filter((flow) => flow.id !== flowId);
    commitFlows(next);
    setConfirmingDeleteId(null);
    if (selectedFlowId === flowId) {
      setSelectedFlowId(next[0]?.id ?? null);
      setSelectedNodeId(null);
      setLinking(null);
      setEntries([]);
      setOutputs([]);
      setSummary(null);
      setExpandedEntryId(null);
    }
  }

  function addNode(kind: FlowNode["kind"]): void {
    if (running || selectedFlow === null) return;
    const index = selectedFlow.nodes.length;
    const x = 60 + (index % 4) * 280;
    const y = 50 + Math.floor(index / 4) * 150;
    const node = makeFlowNode(kind, x, y);
    updateSelectedFlow((flow) => ({
      ...flow,
      nodes: [...flow.nodes, node],
      updatedAt: Date.now(),
    }));
    setSelectedNodeId(node.id);
  }

  function stopRun(): void {
    const handle = handleRef.current;
    if (!handle) return;
    handle.cancelled = true;
    if (handle.currentRequestId) api.cancelRequest(handle.currentRequestId);
  }

  function clearRun(): void {
    setEntries([]);
    setOutputs([]);
    setSummary(null);
    setActiveNodeId(null);
    setExpandedEntryId(null);
  }

  async function startRun(): Promise<void> {
    const flow = selectedFlow;
    if (flow === null || running || flow.nodes.length === 0) return;
    const handle = createFlowHandle();
    handleRef.current = handle;
    setEntries([]);
    setOutputs([]);
    setSummary(null);
    setExpandedEntryId(null);
    setActiveNodeId(null);
    setRunning(true);
    try {
      const result = await runFlow({
        flow,
        collections,
        environments,
        activeEnvironmentId,
        globals,
        cookies,
        handle,
        sendRequest: (request, requestId) =>
          api.sendPostmanRequest(request, requestId),
        onProgress: setActiveNodeId,
        onEntry: (entry) => setEntries((previous) => [...previous, entry]),
        onOutput: (line) => setOutputs((previous) => [...previous, line]),
        onHistory,
        onGlobalsChange,
        onEnvironmentVariablesChange,
        onCollectionVariablesChange,
        onCookiesChange,
      });
      setSummary(result);
      if (result.stopReason === "cancelled") {
        addToast("Flow stopped");
      } else if (result.failures === 0) {
        addToast(
          `Flow finished: ${result.executed} block${
            result.executed === 1 ? "" : "s"
          } executed`,
        );
      } else {
        addToast(
          `Flow finished with ${result.failures} failed block${
            result.failures === 1 ? "" : "s"
          }`,
          "error",
        );
      }
    } catch (error) {
      addToast(`Flow run failed: ${errorMessage(error)}`, "error");
    } finally {
      handleRef.current = null;
      setActiveNodeId(null);
      setRunning(false);
    }
  }

  function handleClose(): void {
    if (running) stopRun();
    onClose();
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }); // re-register every render so handleClose sees the current state

  const nodeStatuses = useMemo(() => {
    const map = new Map<string, "ok" | "error">();
    for (const entry of entries) {
      map.set(entry.nodeId, entry.ok ? "ok" : "error");
    }
    return map;
  }, [entries]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !running) onClose();
      }}
    >
      <div className="modal postman-flows-modal">
        <h2>Flows</h2>
        <p className="muted postman-dialog-hint">
          Chain requests into a visual workflow: pass values between blocks,
          branch on response data and print results. Each block runs once per
          run.
        </p>

        <div className="postman-flows-body">
          <aside className="postman-flows-list">
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={running}
              onClick={createNewFlow}
            >
              + New flow
            </button>

            <div className="postman-flows-from">
              <span className="postman-flows-label">Flow from collection</span>
              <div className="postman-flows-from-row">
                <select
                  className="input"
                  value={fromCollectionId}
                  disabled={collections.length === 0}
                  onChange={(event) => setFromCollectionId(event.target.value)}
                >
                  {collections.length === 0 && (
                    <option value="">No collections</option>
                  )}
                  {collections.map((collection) => (
                    <option key={collection.id} value={collection.id}>
                      {collection.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  disabled={fromCollectionId === "" || running}
                  onClick={createFlowFromSelectedCollection}
                >
                  Create
                </button>
              </div>
            </div>

            <div className="postman-flows-label">Saved flows</div>
            <div className="postman-flows-items">
              {flows.length === 0 ? (
                <div className="postman-tab-empty">No flows yet.</div>
              ) : (
                flows.map((flow) => {
                  const confirming = confirmingDeleteId === flow.id;
                  return (
                    <div
                      key={flow.id}
                      className={`postman-flows-item${
                        flow.id === selectedFlowId ? " active" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="postman-flows-item-btn"
                        title={flow.name}
                        onClick={() => selectFlow(flow.id)}
                      >
                        <span className="postman-flows-item-name">
                          {flow.name}
                        </span>
                        <span className="muted postman-flows-item-meta">
                          {flow.nodes.length} block
                          {flow.nodes.length === 1 ? "" : "s"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`postman-flows-item-delete${
                          confirming ? " is-confirming" : ""
                        }`}
                        title={
                          confirming
                            ? "Click again to delete this flow"
                            : "Delete flow"
                        }
                        onClick={() => deleteFlow(flow.id)}
                      >
                        {confirming ? "Confirm" : "×"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          <section className="postman-flows-main">
            {selectedFlow === null ? (
              <div className="empty-state postman-empty">
                <div className="empty-title">No flow selected</div>
                <div>
                  Create a new flow or one from a collection to get started.
                </div>
              </div>
            ) : (
              <>
                <div className="postman-flows-flowbar">
                  <input
                    className="input postman-flows-name"
                    value={selectedFlow.name}
                    title="Flow name"
                    onChange={(event) =>
                      updateSelectedFlow((flow) =>
                        renameFlow(flow, event.target.value),
                      )
                    }
                  />
                  <span className="spacer" />
                  {running ? (
                    <button
                      type="button"
                      className="btn danger"
                      onClick={stopRun}
                    >
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={selectedFlow.nodes.length === 0}
                      onClick={() => void startRun()}
                    >
                      Run flow
                    </button>
                  )}
                  {entries.length > 0 && !running && (
                    <button type="button" className="btn" onClick={clearRun}>
                      Clear results
                    </button>
                  )}
                </div>

                <FlowCanvas
                  flow={selectedFlow}
                  collections={collections}
                  selectedNodeId={selectedNodeId}
                  linking={linking}
                  statuses={nodeStatuses}
                  activeNodeId={activeNodeId}
                  onSelectNode={setSelectedNodeId}
                  onAddNode={addNode}
                  onMoveNode={(nodeId, x, y) => {
                    updateSelectedFlow((flow) =>
                      moveFlowNode(flow, nodeId, x, y),
                    );
                  }}
                  onReplaceNode={(node) => {
                    updateSelectedFlow((flow) =>
                      replaceFlowNode(flow, node),
                    );
                  }}
                  onPatchConfig={(nodeId, patch) => {
                    updateSelectedFlow((flow) =>
                      patchFlowNodeConfig(flow, nodeId, patch),
                    );
                  }}
                  onDeleteNode={(nodeId) => {
                    updateSelectedFlow((flow) =>
                      removeFlowNode(flow, nodeId),
                    );
                    setSelectedNodeId((current) =>
                      current === nodeId ? null : current,
                    );
                    setLinking((current) =>
                      current !== null && current.from === nodeId
                        ? null
                        : current,
                    );
                  }}
                  onRemoveEdge={(edgeId) => {
                    updateSelectedFlow((flow) =>
                      removeFlowEdge(flow, edgeId),
                    );
                  }}
                  onStartLinking={(from, port) =>
                    setLinking({ from, port })
                  }
                  onCompleteLinking={(to) => {
                    if (linking === null) return;
                    updateSelectedFlow((flow) =>
                      addFlowEdge(flow, linking.from, linking.port, to),
                    );
                    setLinking(null);
                  }}
                  onCancelLinking={() => setLinking(null)}
                />

                <div className="postman-flows-console">
                  <div className="postman-flows-console-head">
                    <span>Run output</span>
                    {summary !== null && (
                      <span className="muted">
                        {summary.executed} block
                        {summary.executed === 1 ? "" : "s"} ·{" "}
                        {summary.failures} failed ·{" "}
                        {(summary.totalMs / 1000).toFixed(1)} s
                      </span>
                    )}
                  </div>
                  <div
                    className="postman-flows-console-body"
                    ref={consoleRef}
                  >
                    {entries.length === 0 && outputs.length === 0 ? (
                      <div className="postman-tab-empty">
                        {running
                          ? "Running…"
                          : "Run the flow to see block results."}
                      </div>
                    ) : (
                      <>
                        {entries.map((entry) => {
                          const expanded = expandedEntryId === entry.id;
                          return (
                            <div
                              className={`postman-flows-entry${
                                entry.ok ? "" : " failed"
                              }`}
                              key={entry.id}
                            >
                              <button
                                type="button"
                                className="postman-flows-entry-row"
                                onClick={() =>
                                  setExpandedEntryId(
                                    expanded ? null : entry.id,
                                  )
                                }
                              >
                                <span className="postman-flows-entry-status">
                                  {entry.ok ? "✓" : "✗"}
                                </span>
                                <span
                                  className="postman-flows-entry-name"
                                  title={entry.name}
                                >
                                  {entry.name}
                                </span>
                                <span
                                  className="postman-flows-entry-detail"
                                  title={entry.error ?? entry.detail}
                                >
                                  {entry.error ?? entry.detail}
                                </span>
                                <span className="postman-flows-entry-time">
                                  {entry.durationMs} ms
                                </span>
                              </button>
                              {expanded && (
                                <div className="postman-flows-entry-details">
                                  {entry.error !== null && (
                                    <div className="postman-runner-error">
                                      {entry.error}
                                    </div>
                                  )}
                                  {entry.sentRequest !== null && (
                                    <div className="mono postman-runner-url">
                                      {entry.sentRequest.method}{" "}
                                      {entry.sentRequest.url}
                                    </div>
                                  )}
                                  {entry.tests.length > 0 && (
                                    <ul className="postman-tests">
                                      {entry.tests.map((test, index) => (
                                        <li
                                          className={`postman-test ${
                                            test.passed
                                              ? "postman-test-passed"
                                              : "postman-test-failed"
                                          }`}
                                          key={`${entry.id}-test-${index}`}
                                        >
                                          <span
                                            className={`postman-test-icon ${
                                              test.passed
                                                ? "postman-test-passed"
                                                : "postman-test-failed"
                                            }`}
                                          >
                                            {test.passed ? "✓" : "✗"}
                                          </span>
                                          <span className="postman-test-body">
                                            <span className="postman-test-name">
                                              {test.name}
                                            </span>
                                            {test.message !== undefined && (
                                              <span className="postman-test-message">
                                                {test.message}
                                              </span>
                                            )}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                  {entry.output !== undefined && (
                                    <pre className="postman-runner-pre">
                                      {stringifyFlowValue(entry.output)}
                                    </pre>
                                  )}
                                  {entry.consoleOutput.length > 0 && (
                                    <pre className="postman-runner-pre">
                                      {entry.consoleOutput.join("\n")}
                                    </pre>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {outputs.length > 0 && (
                          <div className="postman-flows-outputs">
                            <div className="postman-flows-label">
                              Output values
                            </div>
                            {outputs.map((line, index) => (
                              <pre
                                className="postman-flows-output"
                                key={index}
                              >
                                {line}
                              </pre>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        <div className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn" onClick={handleClose}>
            {running ? "Stop & close" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
