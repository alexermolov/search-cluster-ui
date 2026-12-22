import { useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { PostmanCollection } from "../../../../shared/postman";
import { findRequestItem, flattenRequests } from "../../../../shared/postman";
import { useLocalStorageState } from "../../useLocalStorageState";
import {
  FLOW_CONDITION_OPERATORS,
  FLOW_NODE_KINDS,
  FLOW_NEXT_PORT,
  clampFlowDelay,
  flowDefaultNodeName,
  flowNodePorts,
  type Flow,
  type FlowConditionOperator,
  type FlowNode,
  type FlowNodeKind,
  type FlowRequestNode,
} from "./flowModel";

const NODE_WIDTH = 232;
const PORT_SIZE = 14;
const PORT_HALF = PORT_SIZE / 2;
const INPUT_PORT_OFFSET = 30;

const KIND_META: Record<FlowNodeKind, { label: string; icon: string }> = {
  request: { label: "Request", icon: "REQ" },
  delay: { label: "Delay", icon: "WAIT" },
  setVariable: { label: "Set variable", icon: "VAR" },
  condition: { label: "If / Else", icon: "IF" },
  output: { label: "Output", icon: "OUT" },
};

const CONDITION_LABELS: Record<FlowConditionOperator, string> = {
  equals: "equals",
  notEquals: "does not equal",
  contains: "contains",
  exists: "exists",
  truthy: "is truthy",
};

/** Vertical offset (from the block top) of an output port dot. */
function outputPortOffset(node: FlowNode, port: string): number {
  if (node.kind === "condition") return port === "true" ? 22 : 46;
  return 30;
}

function nodeSummary(node: FlowNode, collections: PostmanCollection[]): string {
  switch (node.kind) {
    case "request": {
      const collection =
        collections.find((item) => item.id === node.config.collectionId) ??
        null;
      if (collection === null) return "Pick a collection";
      const item = findRequestItem(collection.items, node.config.requestId);
      return item === null
        ? "Pick a request"
        : `${item.request.method} ${item.request.url || item.name}`;
    }
    case "delay":
      return `Wait ${node.config.ms} ms`;
    case "setVariable": {
      const name = node.config.name.trim();
      return name === ""
        ? "Set a variable"
        : `${name} = ${node.config.value === "" ? "…" : node.config.value}`;
    }
    case "condition": {
      const path = node.config.path.trim() || "value";
      return node.config.operator === "exists" ||
        node.config.operator === "truthy"
        ? `${path} ${node.config.operator}`
        : `${path} ${node.config.operator} "${node.config.value}"`;
    }
    case "output":
      return node.config.label.trim() || "Show value";
  }
}

export interface FlowCanvasProps {
  flow: Flow;
  collections: PostmanCollection[];
  selectedNodeId: string | null;
  linking: { from: string; port: string } | null;
  /** Outcome of the latest run per block id. */
  statuses: Map<string, "ok" | "error">;
  activeNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onAddNode: (kind: FlowNodeKind) => void;
  onMoveNode: (nodeId: string, x: number, y: number) => void;
  onReplaceNode: (node: FlowNode) => void;
  onPatchConfig: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: (nodeId: string) => void;
  onRemoveEdge: (edgeId: string) => void;
  onStartLinking: (from: string, port: string) => void;
  onCompleteLinking: (to: string) => void;
  onCancelLinking: () => void;
}

export function FlowCanvas({
  flow,
  collections,
  selectedNodeId,
  linking,
  statuses,
  activeNodeId,
  onSelectNode,
  onAddNode,
  onMoveNode,
  onReplaceNode,
  onPatchConfig,
  onDeleteNode,
  onRemoveEdge,
  onStartLinking,
  onCompleteLinking,
  onCancelLinking,
}: FlowCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [showGrid, setShowGrid] = useLocalStorageState<boolean>(
    "postman.flow.grid",
    true,
  );
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const selectedNode =
    flow.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const maxNodeX = flow.nodes.reduce((max, node) => Math.max(max, node.x), 0);
  const maxNodeY = flow.nodes.reduce((max, node) => Math.max(max, node.y), 0);
  const stageWidth = Math.max(760, maxNodeX + NODE_WIDTH + 120);
  const stageHeight = Math.max(440, maxNodeY + 160);

  function onNodePointerDown(
    event: ReactPointerEvent<HTMLDivElement>,
    node: FlowNode,
  ): void {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("[data-flow-interactive]")) return;
    onSelectNode(node.id);
    if (linking !== null) {
      onCompleteLinking(node.id);
      return;
    }
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      id: node.id,
      pointerId: event.pointerId,
      offsetX: event.clientX - (rect.left + node.x),
      offsetY: event.clientY - (rect.top + node.y),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onNodePointerMove(
    event: ReactPointerEvent<HTMLDivElement>,
    node: FlowNode,
  ): void {
    const drag = dragRef.current;
    if (drag === null || drag.id !== node.id || drag.pointerId !== event.pointerId) {
      return;
    }
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    onMoveNode(
      node.id,
      event.clientX - rect.left - drag.offsetX,
      event.clientY - rect.top - drag.offsetY,
    );
  }

  function endDrag(
    event: ReactPointerEvent<HTMLDivElement>,
    node: FlowNode,
  ): void {
    const drag = dragRef.current;
    if (drag === null || drag.id !== node.id || drag.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <div className="postman-flow-wrap">
      <div className="postman-flow-toolbar">
        <span className="postman-flow-toolbar-label">Add block</span>
        {FLOW_NODE_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="btn"
            data-flow-interactive
            title={`Add a ${KIND_META[kind].label} block`}
            onClick={() => onAddNode(kind)}
          >
            {KIND_META[kind].label}
          </button>
        ))}
        <span className="spacer" />
        <button
          type="button"
          className={`btn postman-flow-grid-toggle${showGrid ? " is-on" : ""}`}
          data-flow-interactive
          title={showGrid ? "Hide canvas grid" : "Show canvas grid"}
          onClick={() => setShowGrid((current) => !current)}
        >
          Grid
        </button>
        {linking !== null && (
          <span className="postman-flow-linking-hint">
            Click a block to connect
            <button type="button" className="btn" onClick={onCancelLinking}>
              Cancel
            </button>
          </span>
        )}
      </div>

      <div className="postman-flow-body">
        <div className="postman-flow-canvas">
          <div
            className={`postman-flow-stage${showGrid ? " has-grid" : ""}`}
            ref={stageRef}
            style={{ width: stageWidth, height: stageHeight }}
            onPointerDown={(event) => {
              if (event.target !== event.currentTarget) return;
              onSelectNode(null);
              if (linking !== null) onCancelLinking();
            }}
          >
            <svg
              className="postman-flow-edges"
              width={stageWidth}
              height={stageHeight}
              aria-hidden="true"
            >
              {flow.edges.map((edge) => {
                const source = flow.nodes.find(
                  (node) => node.id === edge.from,
                );
                const target = flow.nodes.find(
                  (node) => node.id === edge.to,
                );
                if (!source || !target) return null;
                const sx = source.x + NODE_WIDTH;
                const sy = source.y + outputPortOffset(source, edge.fromPort);
                const tx = target.x;
                const ty = target.y + INPUT_PORT_OFFSET;
                const bend = Math.max(40, Math.abs(tx - sx) / 2);
                const active =
                  activeNodeId === edge.from ||
                  (linking !== null &&
                    linking.from === edge.from &&
                    linking.port === edge.fromPort);
                return (
                  <path
                    key={edge.id}
                    d={`M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`}
                    className={`postman-flow-edge${active ? " is-active" : ""}`}
                  />
                );
              })}
            </svg>

            {flow.nodes.length === 0 && (
              <div className="postman-flow-empty">
                Add a block to begin — try Request, then Output.
              </div>
            )}

            {flow.nodes.map((node) => {
              const status = statuses.get(node.id);
              const classes = ["postman-flow-node", `postman-flow-node-${node.kind}`];
              if (node.id === selectedNodeId) classes.push("is-selected");
              if (node.id === activeNodeId) classes.push("is-active");
              if (status === "ok") classes.push("is-ok");
              if (status === "error") classes.push("is-error");
              if (linking !== null && linking.from !== node.id) {
                classes.push("is-link-target");
              }
              const summary = nodeSummary(node, collections);
              return (
                <div
                  key={node.id}
                  className={classes.join(" ")}
                  style={{ left: node.x, top: node.y, width: NODE_WIDTH }}
                  onPointerDown={(event) => onNodePointerDown(event, node)}
                  onPointerMove={(event) => onNodePointerMove(event, node)}
                  onPointerUp={(event) => endDrag(event, node)}
                  onPointerCancel={(event) => endDrag(event, node)}
                >
                  <button
                    type="button"
                    className="postman-flow-port postman-flow-port-in"
                    data-flow-interactive
                    style={{ top: INPUT_PORT_OFFSET - PORT_HALF }}
                    title={linking !== null ? "Connect here" : "Input"}
                    aria-label="Input port"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (linking !== null) onCompleteLinking(node.id);
                    }}
                  />

                  <div className="postman-flow-node-head">
                    <span className="postman-flow-node-icon">
                      {KIND_META[node.kind].icon}
                    </span>
                    <span className="postman-flow-node-title" title={node.name}>
                      {node.name}
                    </span>
                    {status !== undefined && (
                      <span
                        className={`postman-flow-node-status is-${status}`}
                        title={
                          status === "ok"
                            ? "Last run: succeeded"
                            : "Last run: failed"
                        }
                      >
                        {status === "ok" ? "✓" : "✗"}
                      </span>
                    )}
                    <button
                      type="button"
                      className="postman-flow-node-remove"
                      data-flow-interactive
                      title="Delete block"
                      aria-label="Delete block"
                      onClick={(event) => {
                        event.stopPropagation();
                        onDeleteNode(node.id);
                      }}
                    >
                      ×
                    </button>
                  </div>

                  <div className="postman-flow-node-body">
                    <span className="postman-flow-node-summary" title={summary}>
                      {summary}
                    </span>
                  </div>

                  {flowNodePorts(node.kind).map((port) => {
                    const offset = outputPortOffset(node, port);
                    const active =
                      linking !== null &&
                      linking.from === node.id &&
                      linking.port === port;
                    return (
                      <button
                        key={port}
                        type="button"
                        className={`postman-flow-port postman-flow-port-out${
                          active ? " is-active" : ""
                        }`}
                        data-flow-interactive
                        style={{ top: offset - PORT_HALF }}
                        title={
                          node.kind === "condition"
                            ? `Connect the ${port} branch`
                            : "Connect to another block"
                        }
                        aria-label={`Output port ${port}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (linking !== null) onCompleteLinking(node.id);
                          else onStartLinking(node.id, port);
                        }}
                      />
                    );
                  })}

                  {node.kind === "condition" &&
                    flowNodePorts(node.kind).map((port) => (
                      <span
                        key={port}
                        className="postman-flow-port-label"
                        style={{ top: outputPortOffset(node, port) - PORT_HALF }}
                      >
                        {port}
                      </span>
                    ))}
                </div>
              );
            })}
          </div>
        </div>

        <FlowInspector
          node={selectedNode}
          flow={flow}
          collections={collections}
          onReplaceNode={onReplaceNode}
          onPatchConfig={onPatchConfig}
          onDeleteNode={onDeleteNode}
          onRemoveEdge={onRemoveEdge}
        />
      </div>
    </div>
  );
}

interface FlowInspectorProps {
  node: FlowNode | null;
  flow: Flow;
  collections: PostmanCollection[];
  onReplaceNode: (node: FlowNode) => void;
  onPatchConfig: (nodeId: string, patch: Record<string, unknown>) => void;
  onDeleteNode: (nodeId: string) => void;
  onRemoveEdge: (edgeId: string) => void;
}

function FlowInspector({
  node,
  flow,
  collections,
  onReplaceNode,
  onPatchConfig,
  onDeleteNode,
  onRemoveEdge,
}: FlowInspectorProps) {
  if (node === null) {
    return (
      <aside className="postman-flow-inspector">
        <div className="postman-tab-empty">
          Select a block to edit its settings.
        </div>
      </aside>
    );
  }

  const outgoing = flow.edges.filter((edge) => edge.from === node.id);

  return (
    <aside className="postman-flow-inspector">
      <div className="postman-flow-inspector-head">
        <span className="postman-flow-node-icon">
          {KIND_META[node.kind].icon}
        </span>
        <span>{KIND_META[node.kind].label}</span>
      </div>

      <label className="postman-runner-field">
        <span>Name</span>
        <input
          className="input"
          value={node.name}
          onChange={(event) =>
            onReplaceNode({ ...node, name: event.target.value })
          }
        />
      </label>

      {node.kind === "request" && (
        <RequestFields
          node={node}
          collections={collections}
          onReplaceNode={onReplaceNode}
          onPatchConfig={onPatchConfig}
        />
      )}

      {node.kind === "delay" && (
        <label className="postman-runner-field">
          <span>Wait (ms)</span>
          <input
            className="input"
            type="number"
            min={0}
            max={60000}
            step={100}
            value={node.config.ms}
            onChange={(event) => {
              const next = Number.parseInt(event.target.value, 10);
              onPatchConfig(node.id, {
                ms: Number.isFinite(next) ? clampFlowDelay(next) : 0,
              });
            }}
          />
        </label>
      )}

      {node.kind === "setVariable" && (
        <>
          <label className="postman-runner-field">
            <span>Variable name</span>
            <input
              className="input"
              placeholder="token"
              value={node.config.name}
              onChange={(event) =>
                onPatchConfig(node.id, { name: event.target.value })
              }
            />
          </label>
          <label className="postman-runner-field">
            <span>Value</span>
            <input
              className="input"
              placeholder="{{body.token}}"
              value={node.config.value}
              onChange={(event) =>
                onPatchConfig(node.id, { value: event.target.value })
              }
            />
          </label>
          <div className="postman-flow-hint">
            Use {"{{name}}"} for an earlier flow variable, or{" "}
            {"{{body.token}}"} to extract a field from the incoming value.
            Later requests can reference {"{{name}}"} too.
          </div>
        </>
      )}

      {node.kind === "condition" && (
        <>
          <label className="postman-runner-field">
            <span>Value path</span>
            <input
              className="input"
              placeholder="status or body.user.id"
              value={node.config.path}
              onChange={(event) =>
                onPatchConfig(node.id, { path: event.target.value })
              }
            />
          </label>
          <label className="postman-runner-field">
            <span>Condition</span>
            <select
              className="input"
              value={node.config.operator}
              onChange={(event) =>
                onPatchConfig(node.id, { operator: event.target.value })
              }
            >
              {FLOW_CONDITION_OPERATORS.map((operator) => (
                <option key={operator} value={operator}>
                  {CONDITION_LABELS[operator]}
                </option>
              ))}
            </select>
          </label>
          {node.config.operator !== "exists" &&
            node.config.operator !== "truthy" && (
              <label className="postman-runner-field">
                <span>Expected value</span>
                <input
                  className="input"
                  value={node.config.value}
                  onChange={(event) =>
                    onPatchConfig(node.id, { value: event.target.value })
                  }
                />
              </label>
            )}
          <div className="postman-flow-hint">
            Leave the path empty to test the incoming value itself.
          </div>
        </>
      )}

      {node.kind === "output" && (
        <>
          <label className="postman-runner-field">
            <span>Label</span>
            <input
              className="input"
              placeholder="Result"
              value={node.config.label}
              onChange={(event) =>
                onPatchConfig(node.id, { label: event.target.value })
              }
            />
          </label>
          <div className="postman-flow-hint">
            Prints the incoming value in the run output.
          </div>
        </>
      )}

      {outgoing.length > 0 && (
        <div className="postman-flow-inspector-edges">
          <h4>Connections</h4>
          {outgoing.map((edge) => {
            const target = flow.nodes.find((item) => item.id === edge.to);
            return (
              <div className="postman-flow-edge-row" key={edge.id}>
                <span
                  className="postman-flow-edge-row-label"
                  title={`${edge.fromPort} → ${target?.name ?? "?"}`}
                >
                  {edge.fromPort === FLOW_NEXT_PORT ? "next" : edge.fromPort} →{" "}
                  {target?.name ?? "?"}
                </span>
                <button
                  type="button"
                  className="btn"
                  title="Remove connection"
                  onClick={() => onRemoveEdge(edge.id)}
                >
                  Remove
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="postman-flow-inspector-footer">
        <button
          type="button"
          className="btn danger"
          onClick={() => onDeleteNode(node.id)}
        >
          Delete block
        </button>
      </div>
    </aside>
  );
}

interface RequestFieldsProps {
  node: FlowRequestNode;
  collections: PostmanCollection[];
  onReplaceNode: (node: FlowNode) => void;
  onPatchConfig: (nodeId: string, patch: Record<string, unknown>) => void;
}

function RequestFields({
  node,
  collections,
  onReplaceNode,
  onPatchConfig,
}: RequestFieldsProps) {
  const collection =
    collections.find((item) => item.id === node.config.collectionId) ?? null;
  const requests = collection ? flattenRequests(collection.items) : [];
  const picked =
    requests.find((item) => item.id === node.config.requestId) ?? null;

  return (
    <>
      <label className="postman-runner-field">
        <span>Collection</span>
        <select
          className="input"
          value={node.config.collectionId}
          onChange={(event) =>
            onPatchConfig(node.id, {
              collectionId: event.target.value,
              requestId: "",
            })
          }
        >
          <option value="">Select collection…</option>
          {collections.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="postman-runner-field">
        <span>Request</span>
        <select
          className="input"
          disabled={collection === null}
          value={node.config.requestId}
          onChange={(event) => {
            const requestId = event.target.value;
            onPatchConfig(node.id, { requestId });
            const requestItem = requests.find((item) => item.id === requestId);
            if (
              requestItem &&
              (node.name.trim() === "" ||
                node.name === flowDefaultNodeName("request"))
            ) {
              onReplaceNode({ ...node, name: requestItem.name });
            }
          }}
        >
          <option value="">
            {collection === null ? "Pick a collection first" : "Select request…"}
          </option>
          {requests.map((item) => (
            <option key={item.id} value={item.id}>
              {item.request.method} {item.name}
            </option>
          ))}
        </select>
      </label>
      {picked !== null && (
        <div className="postman-flow-hint mono" title={picked.request.url}>
          {picked.request.method} {picked.request.url || "(no URL)"}
        </div>
      )}
    </>
  );
}
