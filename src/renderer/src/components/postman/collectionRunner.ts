/**
 * Collection runner engine: executes every request of a collection (or one
 * folder) sequentially, mirroring Postman's collection runner.
 *
 * The engine owns in-run copies of the variable scopes and the cookie jar so
 * values set by pre/post scripts of earlier requests are visible to later
 * requests. Live workspace state is only touched through the optional
 * `on*Change` callbacks, gated by the "persist variables" / "save cookies"
 * run options.
 */

import type {
  CollectionFolder,
  CollectionNode,
  CollectionRequestItem,
  HttpKeyValue,
  HttpRequestDef,
  HttpResponseData,
  PostmanCollection,
} from "../../../../shared/postman";
import {
  buildUrl,
  formatUnresolvedVariables,
  makeKeyValue,
  resolveRequestVariables,
} from "../../../../shared/postman";
import type { PostmanDataset } from "../../../../shared/postmanDatasets";
import { datasetRowAsVariables } from "../../../../shared/postmanDatasets";
import { getRequestCookies, parseSetCookieHeaders } from "./cookieUtils";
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

export const RUNNER_MIN_ITERATIONS = 1;
export const RUNNER_MAX_ITERATIONS = 1000;
export const RUNNER_MAX_DELAY_MS = 60_000;

export interface RunnerPlanEntry {
  requestId: string;
  name: string;
  item: CollectionRequestItem;
  /** Folder ancestors, ordered from the collection root to the request. */
  folderPath: CollectionFolder[];
}

export interface RunnerFolderOption {
  id: string;
  /** Full path ("Auth / Login") so nested folders stay distinguishable. */
  label: string;
}

/** Depth-first list of every folder in the collection, root folders first. */
export function runnerFolderOptions(
  collection: PostmanCollection,
): RunnerFolderOption[] {
  const options: RunnerFolderOption[] = [];
  function walk(nodes: CollectionNode[], prefix: string): void {
    for (const node of nodes) {
      if (node.kind !== "folder") continue;
      const label = prefix === "" ? node.name : `${prefix} / ${node.name}`;
      options.push({ id: node.id, label });
      walk(node.items, label);
    }
  }
  walk(collection.items, "");
  return options;
}

/**
 * Ordered execution plan: every request under `folderId` (or the whole
 * collection when null), in tree order like Postman's runner.
 */
export function buildRunnerPlan(
  collection: PostmanCollection,
  folderId: string | null,
): RunnerPlanEntry[] {
  const plan: RunnerPlanEntry[] = [];
  function collect(
    nodes: CollectionNode[],
    folderPath: CollectionFolder[],
    insideRoot: boolean,
  ): void {
    for (const node of nodes) {
      if (node.kind === "request") {
        if (folderId === null || insideRoot) {
          plan.push({
            requestId: node.id,
            name: node.name,
            item: node,
            folderPath,
          });
        }
      } else {
        collect(node.items, [...folderPath, node], insideRoot || node.id === folderId);
      }
    }
  }
  collect(collection.items, [], false);
  return plan;
}

export interface RunnerOptions {
  iterations: number;
  /** Pause between requests, in milliseconds. */
  delayMs: number;
  /** Apply script variable changes back to the live scopes after the run. */
  persistVariables: boolean;
  /** Persist cookies received during the run. */
  saveCookies: boolean;
  /** Stop the run as soon as a request errors or a test fails. */
  stopOnError: boolean;
  /**
   * Optional dataset: one row per iteration, columns available as
   * `{{column}}` variables and through `pm.iterationData`.
   */
  dataset?: PostmanDataset | null;
}

export const DEFAULT_RUNNER_OPTIONS: RunnerOptions = {
  iterations: 1,
  delayMs: 0,
  persistVariables: true,
  saveCookies: true,
  stopOnError: false,
  dataset: null,
};

export interface RunnerResultEntry {
  id: string;
  /** 1-based iteration number. */
  iteration: number;
  /** 0-based position of the request inside the plan. */
  index: number;
  requestId: string;
  name: string;
  method: string;
  /** Resolved URL that was (or would have been) requested. */
  url: string;
  ok: boolean;
  status: number | null;
  durationMs: number | null;
  sizeBytes: number | null;
  error: string | null;
  tests: ScriptTestResult[];
  testsPassed: number;
  testsFailed: number;
  response: HttpResponseData | null;
  sentRequest: HttpRequestDef | null;
  consoleOutput: string[];
}

export type RunnerStopReason = "completed" | "cancelled" | "error";

export interface RunnerSummary {
  stopReason: RunnerStopReason;
  executed: number;
  planned: number;
  failures: number;
  testsPassed: number;
  testsFailed: number;
  avgResponseMs: number | null;
  /** Wall-clock run duration in milliseconds, including delays. */
  totalMs: number;
}

export interface RunnerProgress {
  iteration: number;
  index: number;
  name: string;
}

/** Number of iterations a run will perform, dataset rows taking priority. */
export function runnerIterationCount(options: RunnerOptions): number {
  if (options.dataset) return options.dataset.rows.length;
  return clampIterations(options.iterations);
}

/** Mutable control object the UI uses to stop an in-flight run. */
export interface RunnerHandle {
  cancelled: boolean;
  currentRequestId: string | null;
}

export function createRunnerHandle(): RunnerHandle {
  return { cancelled: false, currentRequestId: null };
}

export interface RunnerHistoryPayload {
  name: string;
  request: HttpRequestDef;
  response: HttpResponseData | null;
  error: string | null;
}

export interface RunnerDependencies {
  collection: PostmanCollection;
  plan: RunnerPlanEntry[];
  options: RunnerOptions;
  handle: RunnerHandle;
  environments: PostmanEnvironment[];
  activeEnvironmentId: string | null;
  globals: HttpKeyValue[];
  cookies: PostmanCookie[];
  sendRequest: (
    request: HttpRequestDef,
    requestId: string,
  ) => Promise<HttpResponseData>;
  /** Called once per executed request, in execution order. */
  onEntry: (entry: RunnerResultEntry) => void;
  /** Called before each request and with null once the run ends. */
  onProgress?: (progress: RunnerProgress | null) => void;
  onHistory?: (payload: RunnerHistoryPayload) => void;
  onGlobalsChange?: (next: HttpKeyValue[]) => void;
  onEnvironmentVariablesChange?: (
    environmentId: string,
    next: HttpKeyValue[],
  ) => void;
  onCollectionVariablesChange?: (collectionId: string, next: HttpKeyValue[]) => void;
  onCookiesChange?: (next: PostmanCookie[]) => void;
}

export function clampIterations(value: number): number {
  if (!Number.isFinite(value)) return RUNNER_MIN_ITERATIONS;
  return Math.min(
    RUNNER_MAX_ITERATIONS,
    Math.max(RUNNER_MIN_ITERATIONS, Math.floor(value)),
  );
}

export function clampDelayMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(RUNNER_MAX_DELAY_MS, Math.max(0, Math.floor(value)));
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** Cancellable delay; resolves false when the run was stopped mid-wait. */
function sleep(ms: number, handle: RunnerHandle): Promise<boolean> {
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

export async function runCollection(
  deps: RunnerDependencies,
): Promise<RunnerSummary> {
  const { collection, plan, options, handle } = deps;
  const startedAt = Date.now();
  const dataset = options.dataset ?? null;
  // With a dataset, one iteration runs per row (Postman data-file behavior).
  const iterations = runnerIterationCount(options);
  const delayMs = clampDelayMs(options.delayMs);
  const planned = plan.length * iterations;
  const activeEnvironment =
    deps.environments.find(
      (environment) => environment.id === deps.activeEnvironmentId,
    ) ?? null;

  // In-run copies so scripts of earlier requests feed later ones.
  let globals = [...deps.globals];
  let environmentVariables = activeEnvironment
    ? [...activeEnvironment.variables]
    : [];
  let collectionVariables = [...collection.variables];
  let cookies = [...deps.cookies];

  let executed = 0;
  let failures = 0;
  let testsPassed = 0;
  let testsFailed = 0;
  let responseTimeTotal = 0;
  let responseCount = 0;
  let stopReason: RunnerStopReason = "completed";
  let counter = 0;

  function syncVariables(): void {
    if (!options.persistVariables) return;
    deps.onGlobalsChange?.(globals);
    if (activeEnvironment) {
      deps.onEnvironmentVariablesChange?.(
        activeEnvironment.id,
        environmentVariables,
      );
    }
    deps.onCollectionVariablesChange?.(collection.id, collectionVariables);
  }

  /**
   * Execute one request. Returns null when the run was cancelled mid-flight
   * (nothing is recorded for a cancelled request).
   */
  async function runOne(
    entry: RunnerPlanEntry,
    iteration: number,
    index: number,
    dataVariables: HttpKeyValue[],
  ): Promise<RunnerResultEntry | null> {
    counter += 1;
    const id = `runner-entry-${counter}`;
    const consoleOutput: string[] = [];
    const folderVariableRecords = entry.folderPath.map((folder) =>
      variablesToRecord(folder.variables ?? []),
    );
    const requestForExecution = requestWithContainerSettings(
      entry.item.request,
      collection,
      entry.folderPath,
    );

    let error: string | null = null;
    let response: HttpResponseData | null = null;
    let sentRequest: HttpRequestDef | null = null;
    let tests: ScriptTestResult[] = [];

    const globalsBefore = variablesToRecord(globals);
    const environmentBefore = variablesToRecord(environmentVariables);
    const collectionBefore = variablesToRecord(collectionVariables);

    const preScript = await runRequestScript(
      joinScripts([
        collection.preRequestScript,
        ...entry.folderPath.map((folder) => folder.preRequestScript),
        entry.item.request.preRequestScript,
      ]),
      {
        request: requestForExecution,
        globals: globalsBefore,
        environment: environmentBefore,
        collection: collectionBefore,
        folders: folderVariableRecords,
        requestName: entry.name,
        scriptType: "prerequest",
        data: variablesToRecord(dataVariables),
        iteration,
        iterationCount: iterations,
      },
    );
    if (handle.cancelled) return null;
    if (preScript.output.length > 0) consoleOutput.push(...preScript.output);
    if (preScript.error) {
      error = `Pre-request script failed: ${preScript.error}`;
    } else {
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
        collectionVariables,
        collectionBefore,
        preScript.collection,
      );
      if (!variablesEqual(nextCollection, collectionVariables)) {
        collectionVariables = nextCollection;
      }
      syncVariables();
    }

    if (error === null) {
      const resolved = resolveRequestVariables(
        requestForExecution,
        {
          globals,
          environment: environmentVariables,
          collection: collectionVariables,
          folders: entry.folderPath.map((folder) => folder.variables ?? []),
          data: dataVariables,
          local: Object.entries(preScript.variables).map(([key, value]) =>
            makeKeyValue(key, value),
          ),
        },
        { dynamic: true },
      );
      if (resolved.unresolved.length > 0) {
        error = `Unresolved variable${
          resolved.unresolved.length === 1 ? "" : "s"
        }: ${formatUnresolvedVariables(resolved.unresolved)}`;
      } else {
        const cookieHeader = getRequestCookies(
          buildUrl(resolved.request),
          cookies,
        );
        sentRequest =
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

        const sendId = `runner-${counter}`;
        handle.currentRequestId = sendId;
        try {
          response = await deps.sendRequest(sentRequest, sendId);
        } catch (sendError) {
          if (!handle.cancelled && !isAbort(sendError)) {
            error = messageOf(sendError);
          }
        } finally {
          handle.currentRequestId = null;
        }
        if (handle.cancelled) return null;

        if (response !== null) {
          const nextCookies = parseSetCookieHeaders(
            response.headers,
            buildUrl(resolved.request),
            cookies,
          );
          if (nextCookies !== cookies) {
            cookies = nextCookies;
            if (options.saveCookies) deps.onCookiesChange?.(cookies);
          }
        }
      }
    }

    if (response === null) {
      // The request never made it out (script error, unresolved variable or
      // a send failure); record it in history like a failed single send.
      deps.onHistory?.({
        name: entry.name,
        request: sentRequest ?? entry.item.request,
        response: null,
        error,
      });
    } else if (error === null) {
      deps.onHistory?.({
        name: entry.name,
        request: sentRequest ?? entry.item.request,
        response,
        error: null,
      });
    }

    if (response !== null && error === null && sentRequest !== null) {
      const requestForScript = sentRequest;
      const postScript = await runRequestScript(
        joinScripts([
          collection.postResponseScript,
          ...entry.folderPath.map((folder) => folder.postResponseScript),
          entry.item.request.postResponseScript,
        ]),
        {
          request: requestForScript,
          globals: variablesToRecord(globals),
          environment: variablesToRecord(environmentVariables),
          collection: variablesToRecord(collectionVariables),
          folders: folderVariableRecords,
          response,
          requestName: entry.name,
          scriptType: "test",
          data: variablesToRecord(dataVariables),
          iteration,
          iterationCount: iterations,
        },
      );
      if (handle.cancelled) return null;
      if (postScript.output.length > 0) consoleOutput.push(...postScript.output);
      tests = postScript.tests;
      if (postScript.error) {
        error = `Post-response script failed: ${postScript.error}`;
      } else {
        const globalsPostBefore = variablesToRecord(globals);
        const environmentPostBefore = variablesToRecord(environmentVariables);
        const collectionPostBefore = variablesToRecord(collectionVariables);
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
          collectionVariables,
          collectionPostBefore,
          postScript.collection,
        );
        if (!variablesEqual(finalCollection, collectionVariables)) {
          collectionVariables = finalCollection;
        }
        syncVariables();
      }
    }

    const passed = tests.filter((test) => test.passed).length;
    const failed = tests.length - passed;
    return {
      id,
      iteration,
      index,
      requestId: entry.requestId,
      name: entry.name,
      method: entry.item.request.method,
      url:
        sentRequest !== null
          ? buildUrl(sentRequest)
          : entry.item.request.url,
      ok: error === null && failed === 0,
      status: response?.status ?? null,
      durationMs: response?.durationMs ?? null,
      sizeBytes: response?.sizeBytes ?? null,
      error,
      tests,
      testsPassed: passed,
      testsFailed: failed,
      response,
      sentRequest,
      consoleOutput,
    };
  }

  run: for (let iteration = 1; iteration <= iterations; iteration += 1) {
    for (let index = 0; index < plan.length; index += 1) {
      if (handle.cancelled) {
        stopReason = "cancelled";
        break run;
      }
      const entry = plan[index];
      deps.onProgress?.({ iteration, index, name: entry.name });
      const dataVariables = dataset
        ? datasetRowAsVariables(dataset, iteration - 1)
        : [];
      const result = await runOne(entry, iteration, index, dataVariables);
      if (result === null) {
        stopReason = "cancelled";
        break run;
      }
      deps.onEntry(result);
      executed += 1;
      if (!result.ok) failures += 1;
      testsPassed += result.testsPassed;
      testsFailed += result.testsFailed;
      if (result.durationMs !== null) {
        responseTimeTotal += result.durationMs;
        responseCount += 1;
      }
      if (!result.ok && options.stopOnError) {
        stopReason = "error";
        break run;
      }
      const isLast =
        iteration === iterations && index === plan.length - 1;
      if (!isLast && delayMs > 0) {
        const slept = await sleep(delayMs, handle);
        if (!slept) {
          stopReason = "cancelled";
          break run;
        }
      }
    }
  }
  deps.onProgress?.(null);

  return {
    stopReason,
    executed,
    planned,
    failures,
    testsPassed,
    testsFailed,
    avgResponseMs:
      responseCount > 0
        ? Math.round(responseTimeTotal / responseCount)
        : null,
    totalMs: Date.now() - startedAt,
  };
}
