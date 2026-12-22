/**
 * Flow runner: walks a flow graph block by block and passes each block's
 * output value down its outgoing edges, like Postman Flows.
 *
 * Every block executes at most once per run (cycles are ignored after the first
 * visit), so a flow always terminates. Request blocks reuse the same variable,
 * script and cookie machinery as the collection runner. Flow-scoped variables
 * set by "Set variable" blocks are available to later requests as `{{name}}`
 * and to later "Set variable" values as `{{name}}`.
 */

import type {
  HttpKeyValue,
  HttpRequestDef,
  HttpResponseData,
  PostmanCollection,
} from "../../../../shared/postman";
import {
  buildUrl,
  findParentFolders,
  findRequestItem,
  formatUnresolvedVariables,
  makeKeyValue,
  resolveRequestVariables,
} from "../../../../shared/postman";
import { getRequestCookies, parseSetCookieHeaders } from "./cookieUtils";
import {
  FLOW_FALSE_PORT,
  FLOW_NEXT_PORT,
  FLOW_TRUE_PORT,
  applyPath,
  clampFlowDelay,
  evaluateFlowCondition,
  flowStartNodeIds,
  previewFlowValue,
  stringifyFlowValue,
  type Flow,
  type FlowConditionConfig,
  type FlowConditionOperator,
  type FlowNode,
  type FlowNodeKind,
  type FlowRequestNode,
} from "./flowModel";
import type { PostmanCookie, PostmanEnvironment } from "./postmanStorage";
import type { ScriptTestResult } from "./requestScripts";
import { runRequestScript } from "./requestScripts";
import {
  applyScriptVariables,
  joinScripts,
  requestWithContainerSettings,
  variablesEqual,
  variablesToRecord,
} from "./workspaceHelpers";

/** Normalised request response handed to downstream blocks. */
export interface FlowResponseValue {
  status: number;
  statusText: string;
  ok: boolean;
  method: string;
  url: string;
  /** Header names lower-cased; the first occurrence wins. */
  headers: Record<string, string>;
  /** Parsed JSON when the body is valid JSON, otherwise the raw text. */
  body: unknown;
  text: string;
  json: boolean;
  durationMs: number;
  sizeBytes: number;
}

export interface FlowRunEntry {
  id: string;
  nodeId: string;
  name: string;
  kind: FlowNodeKind;
  ok: boolean;
  durationMs: number;
  /** Short human readable summary, e.g. `HTTP 200` or `true`. */
  detail: string;
  /** Value handed to downstream blocks. */
  output: unknown;
  error: string | null;
  response: HttpResponseData | null;
  sentRequest: HttpRequestDef | null;
  consoleOutput: string[];
  tests: ScriptTestResult[];
}

export type FlowRunStopReason = "completed" | "cancelled" | "error";

export interface FlowRunSummary {
  stopReason: FlowRunStopReason;
  executed: number;
  failures: number;
  outputs: string[];
  totalMs: number;
}

/** Mutable control object the UI uses to stop an in-flight run. */
export interface FlowRunHandle {
  cancelled: boolean;
  currentRequestId: string | null;
}

export function createFlowHandle(): FlowRunHandle {
  return { cancelled: false, currentRequestId: null };
}

export interface FlowHistoryPayload {
  name: string;
  request: HttpRequestDef;
  response: HttpResponseData | null;
  error: string | null;
}

export interface FlowRunDependencies {
  flow: Flow;
  collections: PostmanCollection[];
  environments: PostmanEnvironment[];
  activeEnvironmentId: string | null;
  globals: HttpKeyValue[];
  cookies: PostmanCookie[];
  handle: FlowRunHandle;
  sendRequest: (
    request: HttpRequestDef,
    requestId: string,
  ) => Promise<HttpResponseData>;
  /** Called before each block runs and with null once it settles. */
  onProgress?: (nodeId: string | null) => void;
  onEntry: (entry: FlowRunEntry) => void;
  /** Formatted line from an Output block. */
  onOutput?: (line: string) => void;
  onHistory?: (payload: FlowHistoryPayload) => void;
  /** Write script variable changes back to the live scopes after the run. */
  persistVariables?: boolean;
  /** Persist cookies received during the run. */
  saveCookies?: boolean;
  onGlobalsChange?: (next: HttpKeyValue[]) => void;
  onEnvironmentVariablesChange?: (
    environmentId: string,
    next: HttpKeyValue[],
  ) => void;
  onCollectionVariablesChange?: (
    collectionId: string,
    next: HttpKeyValue[],
  ) => void;
  onCookiesChange?: (next: PostmanCookie[]) => void;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

function describeCondition(config: FlowConditionConfig): string {
  const path = config.path.trim() === "" ? "value" : config.path.trim();
  if (config.operator === "exists" || config.operator === "truthy") {
    return `${path} ${config.operator}`;
  }
  const symbols: Record<FlowConditionOperator, string> = {
    equals: "=",
    notEquals: "≠",
    contains: "contains",
    exists: "exists",
    truthy: "truthy",
  };
  return `${path} ${symbols[config.operator]} "${config.value}"`;
}

/** Resolve a Set variable value against flow vars, then the incoming value. */
function resolveSetVariableValue(
  template: string,
  input: unknown,
  variables: Record<string, string>,
): string {
  return template.replace(/\{\{([^{}]+)\}\}/g, (match, rawName: string) => {
    const key = rawName.trim();
    if (Object.prototype.hasOwnProperty.call(variables, key)) {
      return variables[key];
    }
    if (input === undefined || input === null) return match;
    const extracted = applyPath(input, key);
    return extracted === undefined ? match : stringifyFlowValue(extracted);
  });
}

function buildResponseValue(
  response: HttpResponseData,
  sentRequest: HttpRequestDef,
): FlowResponseValue {
  const headers: Record<string, string> = {};
  for (const header of response.headers) {
    const key = header.key.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(headers, key)) {
      headers[key] = header.value;
    }
  }
  let body: unknown = response.body;
  let json = false;
  if (!response.binary && response.body.trim() !== "") {
    try {
      body = JSON.parse(response.body);
      json = true;
    } catch {
      // Not JSON: keep the raw text so `body` stays readable.
    }
  }
  return {
    status: response.status,
    statusText: response.statusText,
    ok: response.status >= 200 && response.status < 300,
    method: sentRequest.method,
    url: response.finalUrl || buildUrl(sentRequest),
    headers,
    body,
    text: response.body,
    json,
    durationMs: response.durationMs,
    sizeBytes: response.sizeBytes,
  };
}

/** Cancellable delay; resolves false when the run was stopped mid-wait. */
function sleep(ms: number, handle: FlowRunHandle): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!handle.cancelled);
  return new Promise((resolve) => {
    const started = Date.now();
    const timer: ReturnType<typeof setInterval> = setInterval(() => {
      if (handle.cancelled) {
        clearInterval(timer);
        resolve(false);
        return;
      }
      if (Date.now() - started >= ms) {
        clearInterval(timer);
        resolve(true);
      }
    }, 50);
  });
}

interface RequestExecution {
  value: FlowResponseValue;
  response: HttpResponseData;
  sentRequest: HttpRequestDef;
  consoleOutput: string[];
  tests: ScriptTestResult[];
  error: string | null;
}

interface NodeOutcome {
  ok: boolean;
  /** Output ports to follow when the block succeeded. */
  nextPorts: string[];
  value: unknown;
  entry: FlowRunEntry;
}

export async function runFlow(
  deps: FlowRunDependencies,
): Promise<FlowRunSummary> {
  const { flow, handle } = deps;
  const startedAt = Date.now();
  const outputs: string[] = [];
  const activeEnvironment =
    deps.environments.find(
      (environment) => environment.id === deps.activeEnvironmentId,
    ) ?? null;

  // In-run copies so scripts and flow blocks feed one another.
  let globals = [...deps.globals];
  let environmentVariables = activeEnvironment
    ? [...activeEnvironment.variables]
    : [];
  const collectionVariableMap = new Map<string, HttpKeyValue[]>();
  let cookies = [...deps.cookies];
  let cookiesChanged = false;
  const flowVariables = Object.create(null) as Record<string, string>;

  function getCollectionVars(collection: PostmanCollection): HttpKeyValue[] {
    const existing = collectionVariableMap.get(collection.id);
    if (existing) return existing;
    const initial = [...collection.variables];
    collectionVariableMap.set(collection.id, initial);
    return initial;
  }

  function setCollectionVars(
    collectionId: string,
    next: HttpKeyValue[],
  ): void {
    collectionVariableMap.set(collectionId, next);
  }

  async function executeRequestNode(
    node: FlowRequestNode,
    requestCounter: number,
  ): Promise<RequestExecution | null> {
    const collection =
      deps.collections.find(
        (item) => item.id === node.config.collectionId,
      ) ?? null;
    if (!collection) {
      throw new Error("Pick a collection for this request block");
    }
    const item = findRequestItem(collection.items, node.config.requestId);
    if (!item) {
      throw new Error("Pick a request for this block");
    }
    const folderPath = findParentFolders(collection.items, item.id) ?? [];
    const requestForExecution = requestWithContainerSettings(
      item.request,
      collection,
      folderPath,
    );
    const folderVariableRecords = folderPath.map((folder) =>
      variablesToRecord(folder.variables ?? []),
    );
    const consoleOutput: string[] = [];
    let collectionVars = getCollectionVars(collection);

    const globalsBefore = variablesToRecord(globals);
    const environmentBefore = variablesToRecord(environmentVariables);
    const collectionBefore = variablesToRecord(collectionVars);
    const preScript = await runRequestScript(
      joinScripts([
        collection.preRequestScript,
        ...folderPath.map((folder) => folder.preRequestScript),
        item.request.preRequestScript,
      ]),
      {
        request: requestForExecution,
        globals: globalsBefore,
        environment: environmentBefore,
        collection: collectionBefore,
        folders: folderVariableRecords,
        requestName: item.name,
        scriptType: "prerequest",
      },
    );
    if (handle.cancelled) return null;
    if (preScript.output.length > 0) consoleOutput.push(...preScript.output);
    if (preScript.error) {
      throw new Error(`Pre-request script failed: ${preScript.error}`);
    }
    const nextGlobals = applyScriptVariables(
      globals,
      globalsBefore,
      preScript.globals,
    );
    if (!variablesEqual(nextGlobals, globals)) globals = nextGlobals;
    if (activeEnvironment) {
      const nextEnvironment = applyScriptVariables(
        environmentVariables,
        environmentBefore,
        preScript.environment,
      );
      if (!variablesEqual(nextEnvironment, environmentVariables)) {
        environmentVariables = nextEnvironment;
      }
    }
    const nextCollection = applyScriptVariables(
      collectionVars,
      collectionBefore,
      preScript.collection,
    );
    if (!variablesEqual(nextCollection, collectionVars)) {
      collectionVars = nextCollection;
      setCollectionVars(collection.id, collectionVars);
    }

    // Flow variables and script locals share the request-local scope; locals
    // come second so a script can override a flow variable for this request.
    const local: HttpKeyValue[] = [
      ...Object.entries(flowVariables).map(([key, value]) =>
        makeKeyValue(key, value),
      ),
      ...Object.entries(preScript.variables).map(([key, value]) =>
        makeKeyValue(key, value),
      ),
    ];
    const resolved = resolveRequestVariables(
      requestForExecution,
      {
        globals,
        environment: environmentVariables,
        collection: collectionVars,
        folders: folderPath.map((folder) => folder.variables ?? []),
        local,
      },
      { dynamic: true },
    );
    if (resolved.unresolved.length > 0) {
      throw new Error(
        `Unresolved variable${resolved.unresolved.length === 1 ? "" : "s"}: ${formatUnresolvedVariables(
          resolved.unresolved,
        )}`,
      );
    }

    const cookieHeader = getRequestCookies(
      buildUrl(resolved.request),
      cookies,
    );
    const sentRequest: HttpRequestDef =
      cookieHeader === ""
        ? resolved.request
        : {
            ...resolved.request,
            headers: [
              ...resolved.request.headers.filter(
                (header) =>
                  header.enabled &&
                  header.key.trim().toLowerCase() !== "cookie",
              ),
              makeKeyValue("Cookie", cookieHeader, true),
            ],
          };

    const sendId = `flow-${requestCounter}`;
    handle.currentRequestId = sendId;
    let response: HttpResponseData;
    try {
      response = await deps.sendRequest(sentRequest, sendId);
    } catch (sendError) {
      if (!handle.cancelled) {
        deps.onHistory?.({
          name: node.name,
          request: sentRequest,
          response: null,
          error: messageOf(sendError),
        });
      }
      throw sendError;
    } finally {
      handle.currentRequestId = null;
    }
    if (handle.cancelled) return null;

    const nextCookies = parseSetCookieHeaders(
      response.headers,
      buildUrl(resolved.request),
      cookies,
    );
    if (nextCookies !== cookies) {
      cookies = nextCookies;
      cookiesChanged = true;
    }
    const value = buildResponseValue(response, sentRequest);

    let tests: ScriptTestResult[] = [];
    let scriptError: string | null = null;
    const globalsPostBefore = variablesToRecord(globals);
    const environmentPostBefore = variablesToRecord(environmentVariables);
    const collectionPostBefore = variablesToRecord(collectionVars);
    const postScript = await runRequestScript(
      joinScripts([
        collection.postResponseScript,
        ...folderPath.map((folder) => folder.postResponseScript),
        item.request.postResponseScript,
      ]),
      {
        request: sentRequest,
        globals: globalsPostBefore,
        environment: environmentPostBefore,
        collection: collectionPostBefore,
        folders: folderVariableRecords,
        response,
        requestName: item.name,
        scriptType: "test",
      },
    );
    if (handle.cancelled) return null;
    if (postScript.output.length > 0) consoleOutput.push(...postScript.output);
    tests = postScript.tests;
    if (postScript.error) {
      scriptError = `Post-response script failed: ${postScript.error}`;
    } else {
      const finalGlobals = applyScriptVariables(
        globals,
        globalsPostBefore,
        postScript.globals,
      );
      if (!variablesEqual(finalGlobals, globals)) globals = finalGlobals;
      if (activeEnvironment) {
        const finalEnvironment = applyScriptVariables(
          environmentVariables,
          environmentPostBefore,
          postScript.environment,
        );
        if (!variablesEqual(finalEnvironment, environmentVariables)) {
          environmentVariables = finalEnvironment;
        }
      }
      const finalCollection = applyScriptVariables(
        collectionVars,
        collectionPostBefore,
        postScript.collection,
      );
      if (!variablesEqual(finalCollection, collectionVars)) {
        collectionVars = finalCollection;
        setCollectionVars(collection.id, collectionVars);
      }
    }
    deps.onHistory?.({
      name: node.name,
      request: sentRequest,
      response,
      error: scriptError,
    });
    return {
      value,
      response,
      sentRequest,
      consoleOutput,
      tests,
      error: scriptError,
    };
  }

  const nodeById = new Map<string, FlowNode>();
  for (const node of flow.nodes) nodeById.set(node.id, node);
  const edgesByPort = new Map<string, string[]>();
  for (const edge of flow.edges) {
    const key = `${edge.from}:${edge.fromPort}`;
    const targets = edgesByPort.get(key);
    if (targets) targets.push(edge.to);
    else edgesByPort.set(key, [edge.to]);
  }

  let executed = 0;
  let failures = 0;
  let stopReason: FlowRunStopReason = "completed";
  let entryCounter = 0;
  let requestCounter = 0;
  const visited = new Set<string>();

  async function runNode(
    node: FlowNode,
    input: unknown,
  ): Promise<NodeOutcome | null> {
    entryCounter += 1;
    const id = `flow-entry-${entryCounter}`;
    const startedAt = Date.now();
    const fail = (message: string): NodeOutcome => ({
      ok: false,
      nextPorts: [],
      value: undefined,
      entry: {
        id,
        nodeId: node.id,
        name: node.name,
        kind: node.kind,
        ok: false,
        durationMs: Date.now() - startedAt,
        detail: "Error",
        output: undefined,
        error: message,
        response: null,
        sentRequest: null,
        consoleOutput: [],
        tests: [],
      },
    });
    const okNode = (detail: string): NodeOutcome => ({
      ok: true,
      nextPorts: [FLOW_NEXT_PORT],
      value: input,
      entry: {
        id,
        nodeId: node.id,
        name: node.name,
        kind: node.kind,
        ok: true,
        durationMs: Date.now() - startedAt,
        detail,
        output: input,
        error: null,
        response: null,
        sentRequest: null,
        consoleOutput: [],
        tests: [],
      },
    });

    try {
      switch (node.kind) {
        case "request": {
          requestCounter += 1;
          const result = await executeRequestNode(node, requestCounter);
          if (result === null || handle.cancelled) return null;
          const ok = result.error === null;
          return {
            ok,
            nextPorts: ok ? [FLOW_NEXT_PORT] : [],
            value: result.value,
            entry: {
              id,
              nodeId: node.id,
              name: node.name,
              kind: node.kind,
              ok,
              durationMs: Date.now() - startedAt,
              detail: `HTTP ${result.response.status}`,
              output: result.value,
              error: result.error,
              response: result.response,
              sentRequest: result.sentRequest,
              consoleOutput: result.consoleOutput,
              tests: result.tests,
            },
          };
        }
        case "delay": {
          const ms = clampFlowDelay(node.config.ms);
          const slept = await sleep(ms, handle);
          if (!slept) return null;
          return okNode(`Waited ${ms} ms`);
        }
        case "setVariable": {
          const name = node.config.name.trim();
          if (name === "") return fail("Variable name is required");
          const value = resolveSetVariableValue(
            node.config.value,
            input,
            flowVariables,
          );
          flowVariables[name] = value;
          return okNode(`${name} = ${previewFlowValue(value)}`);
        }
        case "condition": {
          const actual = applyPath(input, node.config.path);
          const matched = evaluateFlowCondition(
            node.config.operator,
            actual,
            node.config.value,
          );
          const port = matched ? FLOW_TRUE_PORT : FLOW_FALSE_PORT;
          return {
            ...okNode(
              `${describeCondition(node.config)} → ${
                matched ? "true" : "false"
              }`,
            ),
            nextPorts: [port],
          };
        }
        case "output": {
          const label = node.config.label.trim() || node.name;
          const line =
            input === undefined
              ? `${label}: (no input value)`
              : `${label}: ${stringifyFlowValue(input)}`;
          outputs.push(line);
          deps.onOutput?.(line);
          return okNode(
            line.length > 200 ? `${line.slice(0, 199)}…` : line,
          );
        }
      }
    } catch (error) {
      if (handle.cancelled) return null;
      return fail(messageOf(error));
    }
  }

  const queue: Array<{ nodeId: string; input: unknown }> = flowStartNodeIds(
    flow,
  ).map((nodeId) => ({ nodeId, input: undefined }));

  while (queue.length > 0) {
    if (handle.cancelled) {
      stopReason = "cancelled";
      break;
    }
    const task = queue.shift();
    if (!task) break;
    if (visited.has(task.nodeId)) continue;
    const node = nodeById.get(task.nodeId);
    if (!node) continue;
    visited.add(node.id);
    deps.onProgress?.(node.id);
    const outcome = await runNode(node, task.input);
    deps.onProgress?.(null);
    if (outcome === null) {
      stopReason = "cancelled";
      break;
    }
    deps.onEntry(outcome.entry);
    executed += 1;
    if (!outcome.ok) {
      failures += 1;
      continue;
    }
    for (const port of outcome.nextPorts) {
      const targets = edgesByPort.get(`${node.id}:${port}`) ?? [];
      for (const targetId of targets) {
        if (!visited.has(targetId)) {
          queue.push({ nodeId: targetId, input: outcome.value });
        }
      }
    }
  }
  deps.onProgress?.(null);

  if (deps.persistVariables !== false) {
    if (!variablesEqual(globals, deps.globals)) {
      deps.onGlobalsChange?.(globals);
    }
    if (
      activeEnvironment &&
      !variablesEqual(environmentVariables, activeEnvironment.variables)
    ) {
      deps.onEnvironmentVariablesChange?.(
        activeEnvironment.id,
        environmentVariables,
      );
    }
    for (const [collectionId, vars] of collectionVariableMap) {
      const collection = deps.collections.find(
        (item) => item.id === collectionId,
      );
      if (collection && !variablesEqual(collection.variables, vars)) {
        deps.onCollectionVariablesChange?.(collectionId, vars);
      }
    }
  }
  if (deps.saveCookies !== false && cookiesChanged) {
    deps.onCookiesChange?.(cookies);
  }

  return {
    stopReason,
    executed,
    failures,
    outputs,
    totalMs: Date.now() - startedAt,
  };
}
