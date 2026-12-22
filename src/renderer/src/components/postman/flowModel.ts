/**
 * Flows: visual API workflows in the style of Postman Flows.
 *
 * A flow is a small directed graph of blocks ("nodes") joined by edges. The
 * runner walks the graph and passes each block's output value down its outgoing
 * edges. This module owns the data model, pure editing helpers and persistence
 * in localStorage; execution lives in `flowRunner.ts`.
 */

import type { PostmanCollection } from "../../../../shared/postman";
import { flattenRequests } from "../../../../shared/postman";

export const FLOW_NEXT_PORT = "next";
export const FLOW_TRUE_PORT = "true";
export const FLOW_FALSE_PORT = "false";
export const FLOW_MAX_DELAY_MS = 60_000;

export type FlowNodeKind =
  | "request"
  | "delay"
  | "setVariable"
  | "condition"
  | "output";

export const FLOW_NODE_KINDS: FlowNodeKind[] = [
  "request",
  "delay",
  "setVariable",
  "condition",
  "output",
];

export type FlowConditionOperator =
  | "equals"
  | "notEquals"
  | "contains"
  | "exists"
  | "truthy";

export const FLOW_CONDITION_OPERATORS: FlowConditionOperator[] = [
  "equals",
  "notEquals",
  "contains",
  "exists",
  "truthy",
];

export interface FlowRequestConfig {
  collectionId: string;
  requestId: string;
}

export interface FlowDelayConfig {
  /** Wait before passing the input value on, in milliseconds. */
  ms: number;
}

export interface FlowSetVariableConfig {
  name: string;
  /** May reference earlier flow variables as `{{name}}`. */
  value: string;
}

export interface FlowConditionConfig {
  /** Dot path into the incoming value (`status`, `body.items.0.id`). */
  path: string;
  operator: FlowConditionOperator;
  value: string;
}

export interface FlowOutputConfig {
  label: string;
}

interface FlowNodeBase {
  id: string;
  name: string;
  /** Position on the canvas, in pixels. */
  x: number;
  y: number;
}

export interface FlowRequestNode extends FlowNodeBase {
  kind: "request";
  config: FlowRequestConfig;
}

export interface FlowDelayNode extends FlowNodeBase {
  kind: "delay";
  config: FlowDelayConfig;
}

export interface FlowSetVariableNode extends FlowNodeBase {
  kind: "setVariable";
  config: FlowSetVariableConfig;
}

export interface FlowConditionNode extends FlowNodeBase {
  kind: "condition";
  config: FlowConditionConfig;
}

export interface FlowOutputNode extends FlowNodeBase {
  kind: "output";
  config: FlowOutputConfig;
}

export type FlowNode =
  | FlowRequestNode
  | FlowDelayNode
  | FlowSetVariableNode
  | FlowConditionNode
  | FlowOutputNode;

/** One directed connection from an output port of `from` to `to`. */
export interface FlowEdge {
  id: string;
  from: string;
  /** `next`, or `true` / `false` for condition blocks. */
  fromPort: string;
  to: string;
}

export interface Flow {
  id: string;
  name: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  createdAt: number;
  updatedAt: number;
}

const FLOWS_KEY = "postman.flows";

function newId(prefix: string): string {
  try {
    return `${prefix}_${crypto.randomUUID()}`;
  } catch {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }
}

export function clampFlowDelay(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(FLOW_MAX_DELAY_MS, Math.max(0, Math.floor(ms)));
}

/** Output ports a block can continue from. */
export function flowNodePorts(kind: FlowNodeKind): string[] {
  return kind === "condition"
    ? [FLOW_TRUE_PORT, FLOW_FALSE_PORT]
    : [FLOW_NEXT_PORT];
}

const DEFAULT_NODE_NAMES: Record<FlowNodeKind, string> = {
  request: "Request",
  delay: "Delay",
  setVariable: "Set variable",
  condition: "Condition",
  output: "Output",
};

export function flowDefaultNodeName(kind: FlowNodeKind): string {
  return DEFAULT_NODE_NAMES[kind];
}

export function makeFlowNode(
  kind: FlowNodeKind,
  x: number,
  y: number,
  name: string = DEFAULT_NODE_NAMES[kind],
): FlowNode {
  const base = { id: newId("node"), name, x, y };
  switch (kind) {
    case "request":
      return { ...base, kind, config: { collectionId: "", requestId: "" } };
    case "delay":
      return { ...base, kind, config: { ms: 1000 } };
    case "setVariable":
      return { ...base, kind, config: { name: "", value: "" } };
    case "condition":
      return {
        ...base,
        kind,
        config: { path: "", operator: "equals", value: "" },
      };
    case "output":
      return { ...base, kind, config: { label: "" } };
  }
}

export function createFlow(name: string): Flow {
  const now = Date.now();
  return {
    id: newId("flow"),
    name,
    nodes: [],
    edges: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** Flow pre-populated with a request chain for every request in a collection. */
export function createFlowFromCollection(collection: PostmanCollection): Flow {
  const requests = flattenRequests(collection.items);
  const nodes: FlowNode[] = requests.map((item, index) => ({
    id: newId("node"),
    kind: "request",
    name: item.name,
    x: 80,
    y: 60 + index * 120,
    config: { collectionId: collection.id, requestId: item.id },
  }));
  const edges: FlowEdge[] = [];
  for (let index = 0; index + 1 < nodes.length; index += 1) {
    edges.push({
      id: newId("edge"),
      from: nodes[index].id,
      fromPort: FLOW_NEXT_PORT,
      to: nodes[index + 1].id,
    });
  }
  const now = Date.now();
  return {
    id: newId("flow"),
    name: `${collection.name} flow`,
    nodes,
    edges,
    createdAt: now,
    updatedAt: now,
  };
}

export function addFlowEdge(
  flow: Flow,
  from: string,
  fromPort: string,
  to: string,
): Flow {
  const source = flow.nodes.find((node) => node.id === from);
  const target = flow.nodes.find((node) => node.id === to);
  if (!source || !target || from === to) return flow;
  if (!flowNodePorts(source.kind).includes(fromPort)) return flow;
  const duplicate = flow.edges.some(
    (edge) =>
      edge.from === from && edge.fromPort === fromPort && edge.to === to,
  );
  if (duplicate) return flow;
  // Condition branches carry a single target each; `next` may fan out.
  const edges =
    fromPort === FLOW_NEXT_PORT
      ? flow.edges
      : flow.edges.filter(
          (edge) => !(edge.from === from && edge.fromPort === fromPort),
        );
  return {
    ...flow,
    edges: [...edges, { id: newId("edge"), from, fromPort, to }],
    updatedAt: Date.now(),
  };
}

export function removeFlowEdge(flow: Flow, edgeId: string): Flow {
  if (!flow.edges.some((edge) => edge.id === edgeId)) return flow;
  return {
    ...flow,
    edges: flow.edges.filter((edge) => edge.id !== edgeId),
    updatedAt: Date.now(),
  };
}

export function removeFlowNode(flow: Flow, nodeId: string): Flow {
  if (!flow.nodes.some((node) => node.id === nodeId)) return flow;
  return {
    ...flow,
    nodes: flow.nodes.filter((node) => node.id !== nodeId),
    edges: flow.edges.filter(
      (edge) => edge.from !== nodeId && edge.to !== nodeId,
    ),
    updatedAt: Date.now(),
  };
}

export function replaceFlowNode(flow: Flow, node: FlowNode): Flow {
  return {
    ...flow,
    nodes: flow.nodes.map((current) =>
      current.id === node.id ? node : current,
    ),
    updatedAt: Date.now(),
  };
}

export function moveFlowNode(
  flow: Flow,
  nodeId: string,
  x: number,
  y: number,
): Flow {
  const nextX = Math.max(0, Math.round(x));
  const nextY = Math.max(0, Math.round(y));
  return {
    ...flow,
    nodes: flow.nodes.map((node) =>
      node.id === nodeId ? { ...node, x: nextX, y: nextY } : node,
    ),
    updatedAt: Date.now(),
  };
}

/** Merge `patch` into the config of one block without touching other fields. */
export function patchFlowNodeConfig(
  flow: Flow,
  nodeId: string,
  patch: Record<string, unknown>,
): Flow {
  return {
    ...flow,
    nodes: flow.nodes.map((node) =>
      node.id === nodeId
        ? ({ ...node, config: { ...node.config, ...patch } } as FlowNode)
        : node,
    ),
    updatedAt: Date.now(),
  };
}

export function renameFlow(flow: Flow, name: string): Flow {
  return { ...flow, name, updatedAt: Date.now() };
}

/**
 * Blocks that start a run: nodes with no incoming edges, top-to-bottom then
 * left-to-right. A fully cyclic flow falls back to its first block.
 */
export function flowStartNodeIds(flow: Flow): string[] {
  const incoming = new Set(flow.edges.map((edge) => edge.to));
  const sorted = [...flow.nodes].sort((a, b) => a.y - b.y || a.x - b.x);
  const starts = sorted.filter((node) => !incoming.has(node.id));
  if (starts.length > 0) return starts.map((node) => node.id);
  return sorted.length > 0 ? [sorted[0].id] : [];
}

/** Read a dotted path (`body.items.0.id` or `body.items[0].id`) from a value. */
export function applyPath(value: unknown, path: string): unknown {
  const normalized = path
    .trim()
    .replace(/\[(\d+)\]/g, ".$1")
    .replace(/^\./, "");
  if (normalized === "") return value;
  let current: unknown = value;
  for (const segment of normalized.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** Compare a block output against the string typed in a condition block. */
export function flowValueMatches(actual: unknown, expected: string): boolean {
  if (typeof actual === "number") {
    const parsed = Number(expected);
    return Number.isFinite(parsed) && parsed === actual;
  }
  if (typeof actual === "boolean") {
    return expected === "true" || expected === "false"
      ? expected === String(actual)
      : false;
  }
  if (actual === null) return expected === "null";
  if (actual === undefined) return expected === "undefined";
  if (typeof actual === "object") {
    try {
      return JSON.stringify(actual) === expected;
    } catch {
      return false;
    }
  }
  return String(actual) === expected;
}

export function evaluateFlowCondition(
  operator: FlowConditionOperator,
  actual: unknown,
  expected: string,
): boolean {
  switch (operator) {
    case "equals":
      return flowValueMatches(actual, expected);
    case "notEquals":
      return !flowValueMatches(actual, expected);
    case "exists":
      return actual !== undefined && actual !== null;
    case "truthy":
      return Boolean(actual);
    case "contains": {
      if (typeof actual === "string") return actual.includes(expected);
      if (Array.isArray(actual)) {
        return actual.some(
          (item) =>
            flowValueMatches(item, expected) ||
            stringifyFlowValue(item).includes(expected),
        );
      }
      if (actual === null || actual === undefined) return false;
      return stringifyFlowValue(actual).includes(expected);
    }
  }
}

/** Replace `{{name}}` with earlier flow variables; unknown names stay intact. */
export function resolveFlowTemplate(
  text: string,
  variables: Record<string, string>,
): string {
  return text.replace(/\{\{([^{}]+)\}\}/g, (match, rawName: string) => {
    const key = rawName.trim();
    return Object.prototype.hasOwnProperty.call(variables, key)
      ? variables[key]
      : match;
  });
}

export function stringifyFlowValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

export function previewFlowValue(value: unknown, maxLength = 80): string {
  const text = stringifyFlowValue(value).replace(/\s+/g, " ").trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/* -------------------------------------------------------------------------- */
/* Persistence                                                                 */
/* -------------------------------------------------------------------------- */

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseNode(raw: unknown): FlowNode | null {
  if (raw === null || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = asString(record.id);
  const kind = asString(record.kind) as FlowNodeKind;
  if (id === "" || !FLOW_NODE_KINDS.includes(kind)) return null;
  const base = {
    id,
    name: asString(record.name, DEFAULT_NODE_NAMES[kind]),
    x: Math.max(0, asNumber(record.x)),
    y: Math.max(0, asNumber(record.y)),
  };
  const config =
    record.config !== null && typeof record.config === "object"
      ? (record.config as Record<string, unknown>)
      : {};
  switch (kind) {
    case "request":
      return {
        ...base,
        kind,
        config: {
          collectionId: asString(config.collectionId),
          requestId: asString(config.requestId),
        },
      };
    case "delay":
      return { ...base, kind, config: { ms: clampFlowDelay(asNumber(config.ms)) } };
    case "setVariable":
      return {
        ...base,
        kind,
        config: { name: asString(config.name), value: asString(config.value) },
      };
    case "condition": {
      const operator = asString(config.operator) as FlowConditionOperator;
      return {
        ...base,
        kind,
        config: {
          path: asString(config.path),
          operator: FLOW_CONDITION_OPERATORS.includes(operator)
            ? operator
            : "equals",
          value: asString(config.value),
        },
      };
    }
    case "output":
      return { ...base, kind, config: { label: asString(config.label) } };
  }
}

function parseEdge(raw: unknown): FlowEdge | null {
  if (raw === null || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = asString(record.id);
  const from = asString(record.from);
  const to = asString(record.to);
  const fromPort = asString(record.fromPort, FLOW_NEXT_PORT);
  if (id === "" || from === "" || to === "") return null;
  return { id, from, fromPort, to };
}

function parseFlow(raw: unknown): Flow | null {
  if (raw === null || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = asString(record.id);
  if (id === "") return null;
  const nodes = Array.isArray(record.nodes)
    ? record.nodes
        .map(parseNode)
        .filter((node): node is FlowNode => node !== null)
    : [];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = Array.isArray(record.edges)
    ? record.edges
        .map(parseEdge)
        .filter(
          (edge): edge is FlowEdge =>
            edge !== null &&
            nodeIds.has(edge.from) &&
            nodeIds.has(edge.to) &&
            edge.from !== edge.to,
        )
    : [];
  return {
    id,
    name: asString(record.name, "Flow"),
    nodes,
    edges,
    createdAt: asNumber(record.createdAt, Date.now()),
    updatedAt: asNumber(record.updatedAt, Date.now()),
  };
}

export function loadFlows(): Flow[] {
  try {
    const raw = localStorage.getItem(FLOWS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(parseFlow)
      .filter((flow): flow is Flow => flow !== null);
  } catch {
    return [];
  }
}

export function saveFlows(flows: Flow[]): void {
  try {
    localStorage.setItem(FLOWS_KEY, JSON.stringify(flows));
  } catch {
    // Storage is optional; flows then live for the session only.
  }
}
