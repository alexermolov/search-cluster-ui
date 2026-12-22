import { useEffect, useMemo, useRef, useState } from "react";
import type { HttpKeyValue, PostmanCollection } from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";
import {
  buildRunnerPlan,
  clampDelayMs,
  clampIterations,
  createRunnerHandle,
  DEFAULT_RUNNER_OPTIONS,
  runCollection,
  runnerFolderOptions,
  runnerIterationCount,
  type RunnerHandle,
  type RunnerHistoryPayload,
  type RunnerProgress,
  type RunnerResultEntry,
  type RunnerSummary,
} from "./collectionRunner";
import type { PostmanDataset } from "../../../../shared/postmanDatasets";
import type { PostmanCookie, PostmanEnvironment } from "./postmanStorage";

export interface CollectionRunnerDialogProps {
  open: boolean;
  onClose: () => void;
  collections: PostmanCollection[];
  /** Collection to preselect when the runner opens. */
  initialCollectionId: string | null;
  /** Datasets that can drive iterations (one row per iteration). */
  datasets: PostmanDataset[];
  /** Opens the dataset manager next to the runner. */
  onManageDatasets: () => void;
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
  onHistory: (payload: RunnerHistoryPayload) => void;
}

type RunnerPhase = "config" | "running" | "done";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CollectionRunnerDialog({
  open,
  onClose,
  collections,
  initialCollectionId,
  datasets,
  onManageDatasets,
  environments,
  activeEnvironmentId,
  globals,
  cookies,
  onGlobalsChange,
  onEnvironmentVariablesChange,
  onCollectionVariablesChange,
  onCookiesChange,
  onHistory,
}: CollectionRunnerDialogProps) {
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [datasetId, setDatasetId] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [iterations, setIterations] = useState(
    DEFAULT_RUNNER_OPTIONS.iterations,
  );
  const [delayMs, setDelayMs] = useState(DEFAULT_RUNNER_OPTIONS.delayMs);
  const [persistVariables, setPersistVariables] = useState(
    DEFAULT_RUNNER_OPTIONS.persistVariables,
  );
  const [saveCookies, setSaveCookies] = useState(
    DEFAULT_RUNNER_OPTIONS.saveCookies,
  );
  const [stopOnError, setStopOnError] = useState(
    DEFAULT_RUNNER_OPTIONS.stopOnError,
  );
  const [phase, setPhase] = useState<RunnerPhase>("config");
  const [entries, setEntries] = useState<RunnerResultEntry[]>([]);
  const [progress, setProgress] = useState<RunnerProgress | null>(null);
  const [summary, setSummary] = useState<RunnerSummary | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const handleRef = useRef<RunnerHandle | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const collection =
    collectionId !== null
      ? collections.find((item) => item.id === collectionId) ?? null
      : null;
  const plan = useMemo(
    () => (collection ? buildRunnerPlan(collection, folderId) : []),
    [collection, folderId],
  );
  const folderOptions = useMemo(
    () => (collection ? runnerFolderOptions(collection) : []),
    [collection],
  );
  const selectedPlan = plan.filter((entry) => !excluded.has(entry.requestId));
  const dataset =
    datasetId !== null
      ? datasets.find((item) => item.id === datasetId) ?? null
      : null;
  const runOptions = {
    ...DEFAULT_RUNNER_OPTIONS,
    iterations: clampIterations(iterations),
    delayMs: clampDelayMs(delayMs),
    persistVariables,
    saveCookies,
    stopOnError,
    dataset,
  };
  const runIterations = runnerIterationCount(runOptions);
  const plannedTotal = selectedPlan.length * runIterations;
  const datasetEmpty = dataset !== null && dataset.rows.length === 0;

  // Fresh configuration every time the runner opens.
  useEffect(() => {
    if (!open) return;
    setCollectionId(initialCollectionId ?? collections[0]?.id ?? null);
    setFolderId(null);
    setDatasetId(null);
    setExcluded(new Set());
    setIterations(DEFAULT_RUNNER_OPTIONS.iterations);
    setDelayMs(DEFAULT_RUNNER_OPTIONS.delayMs);
    setPersistVariables(DEFAULT_RUNNER_OPTIONS.persistVariables);
    setSaveCookies(DEFAULT_RUNNER_OPTIONS.saveCookies);
    setStopOnError(DEFAULT_RUNNER_OPTIONS.stopOnError);
    setPhase("config");
    setEntries([]);
    setProgress(null);
    setSummary(null);
    setExpandedId(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the scroll at the newest result while a run is active.
  useEffect(() => {
    if (phase === "running" && resultsRef.current) {
      resultsRef.current.scrollTop = resultsRef.current.scrollHeight;
    }
  }, [entries, phase]);

  function stopRun(): void {
    const handle = handleRef.current;
    if (!handle) return;
    handle.cancelled = true;
    if (handle.currentRequestId) api.cancelRequest(handle.currentRequestId);
  }

  function handleClose(): void {
    if (phase === "running") stopRun();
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
  }); // re-register every render so handleClose sees the current phase

  async function startRun(): Promise<void> {
    const runCollectionData = collection;
    if (runCollectionData === null || selectedPlan.length === 0) return;
    const handle = createRunnerHandle();
    handleRef.current = handle;
    setEntries([]);
    setSummary(null);
    setProgress(null);
    setExpandedId(null);
    setPhase("running");
    try {
      const result = await runCollection({
        collection: runCollectionData,
        plan: selectedPlan,
        options: {
          iterations: runOptions.iterations,
          delayMs: runOptions.delayMs,
          persistVariables,
          saveCookies,
          stopOnError,
          dataset,
        },
        handle,
        environments,
        activeEnvironmentId,
        globals,
        cookies,
        sendRequest: (request, requestId) =>
          api.sendPostmanRequest(request, requestId),
        onEntry: (entry) => setEntries((previous) => [...previous, entry]),
        onProgress: setProgress,
        onHistory,
        onGlobalsChange,
        onEnvironmentVariablesChange,
        onCollectionVariablesChange,
        onCookiesChange,
      });
      setSummary(result);
      if (result.stopReason === "completed" && result.failures === 0) {
        addToast(
          `Run finished: ${result.executed} request${
            result.executed === 1 ? "" : "s"
          } passed`,
        );
      } else if (result.stopReason === "completed") {
        addToast(
          `Run finished with ${result.failures} failed request${
            result.failures === 1 ? "" : "s"
          }`,
          "error",
        );
      }
    } catch (error) {
      addToast(`Collection run failed: ${errorMessage(error)}`, "error");
    } finally {
      handleRef.current = null;
      setProgress(null);
      setPhase("done");
    }
  }

  const executed = entries.length;
  const failures = entries.filter((entry) => !entry.ok).length;
  const testsPassed = entries.reduce(
    (total, entry) => total + entry.testsPassed,
    0,
  );
  const testsFailed = entries.reduce(
    (total, entry) => total + entry.testsFailed,
    0,
  );
  const durations = entries
    .map((entry) => entry.durationMs)
    .filter((value): value is number => value !== null);
  const avgResponseMs =
    durations.length > 0
      ? Math.round(
          durations.reduce((total, value) => total + value, 0) /
            durations.length,
        )
      : null;

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && phase !== "running") {
          onClose();
        }
      }}
    >
      <div className="modal postman-runner-modal">
        <h2>Collection runner</h2>
        <p className="muted postman-dialog-hint">
          Run every request in a collection or folder, in order, like Postman.
          Scripts, variables and cookies flow from one request to the next.
        </p>

        {phase === "config" ? (
          <div className="postman-runner-config">
            <div className="postman-runner-form">
              <label className="postman-runner-field">
                <span>Collection</span>
                <select
                  className="input"
                  value={collectionId ?? ""}
                  onChange={(event) => {
                    setCollectionId(event.target.value || null);
                    setFolderId(null);
                    setExcluded(new Set());
                  }}
                >
                  {collections.length === 0 && <option value="">No collections</option>}
                  {collections.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="postman-runner-field">
                <span>Folder</span>
                <select
                  className="input"
                  value={folderId ?? ""}
                  disabled={folderOptions.length === 0}
                  onChange={(event) => {
                    setFolderId(event.target.value || null);
                    setExcluded(new Set());
                  }}
                >
                  <option value="">Whole collection</option>
                  {folderOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="postman-runner-field">
                <span>Data</span>
                <div className="postman-runner-data-select">
                  <select
                    className="input"
                    value={datasetId ?? ""}
                    onChange={(event) => setDatasetId(event.target.value || null)}
                  >
                    <option value="">No dataset</option>
                    {datasets.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({item.rows.length} rows)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn"
                    title="Manage datasets"
                    onClick={onManageDatasets}
                  >
                    Manage…
                  </button>
                </div>
              </label>
              <div className="postman-runner-field-row">
                <label className="postman-runner-field">
                  <span>Iterations</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={1000}
                    value={runIterations}
                    disabled={dataset !== null}
                    title={
                      dataset !== null
                        ? "Iterations follow the dataset rows"
                        : undefined
                    }
                    onChange={(event) => {
                      const next = Number.parseInt(event.target.value, 10);
                      setIterations(
                        Number.isFinite(next)
                          ? clampIterations(next)
                          : DEFAULT_RUNNER_OPTIONS.iterations,
                      );
                    }}
                  />
                </label>
                <label className="postman-runner-field">
                  <span>Delay (ms)</span>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={60000}
                    step={100}
                    value={delayMs}
                    onChange={(event) => {
                      const next = Number.parseInt(event.target.value, 10);
                      setDelayMs(
                        Number.isFinite(next)
                          ? clampDelayMs(next)
                          : DEFAULT_RUNNER_OPTIONS.delayMs,
                      );
                    }}
                  />
                </label>
              </div>
              <label className="postman-runner-check">
                <input
                  type="checkbox"
                  checked={persistVariables}
                  onChange={(event) =>
                    setPersistVariables(event.target.checked)
                  }
                />
                <span>Keep variable values set by scripts</span>
              </label>
              <label className="postman-runner-check">
                <input
                  type="checkbox"
                  checked={saveCookies}
                  onChange={(event) => setSaveCookies(event.target.checked)}
                />
                <span>Save cookies received during the run</span>
              </label>
              <label className="postman-runner-check">
                <input
                  type="checkbox"
                  checked={stopOnError}
                  onChange={(event) => setStopOnError(event.target.checked)}
                />
                <span>Stop run if a request errors or a test fails</span>
              </label>
              <div className="postman-runner-total">
                {selectedPlan.length} request
                {selectedPlan.length === 1 ? "" : "s"} × {runIterations}{" "}
                iteration{runIterations === 1 ? "" : "s"} ={" "}
                <strong>{plannedTotal}</strong> total
              </div>
              {datasetEmpty && (
                <div className="postman-runner-note is-warning">
                  The selected dataset has no rows — the run would execute zero
                  iterations.
                </div>
              )}
              {dataset !== null && !datasetEmpty && (
                <div className="postman-runner-data-preview">
                  <div className="muted postman-runner-data-hint">
                    Columns are available as {"{"}"{"}"}column{"{"}"{"}"} variables
                    and through pm.iterationData; each row runs one iteration.
                  </div>
                  <div className="postman-runner-data-table-wrap">
                    <table className="postman-runner-data-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          {dataset.columns.map((column) => (
                            <th key={column}>{column}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.rows.slice(0, 5).map((row, index) => (
                          <tr key={index}>
                            <td>{index + 1}</td>
                            {dataset.columns.map((column, columnIndex) => (
                              <td key={column}>{row[columnIndex] ?? ""}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {dataset.rows.length > 5 && (
                    <div className="muted postman-runner-data-hint">
                      +{dataset.rows.length - 5} more row
                      {dataset.rows.length - 5 === 1 ? "" : "s"}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="postman-runner-checklist">
              <div className="postman-runner-checklist-head">
                <span>
                  Requests ({selectedPlan.length}/{plan.length})
                </span>
                <span className="postman-runner-checklist-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={excluded.size === 0}
                    onClick={() => setExcluded(new Set())}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={plan.length === 0 || excluded.size === plan.length}
                    onClick={() =>
                      setExcluded(new Set(plan.map((entry) => entry.requestId)))
                    }
                  >
                    None
                  </button>
                </span>
              </div>
              <div className="postman-runner-checklist-body">
                {plan.length === 0 ? (
                  <div className="postman-tab-empty">
                    No requests in this collection or folder.
                  </div>
                ) : (
                  plan.map((entry) => (
                    <label
                      className="postman-runner-check-row"
                      key={entry.requestId}
                    >
                      <input
                        type="checkbox"
                        checked={!excluded.has(entry.requestId)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setExcluded((previous) => {
                            const next = new Set(previous);
                            if (checked) next.delete(entry.requestId);
                            else next.add(entry.requestId);
                            return next;
                          });
                        }}
                      />
                      <span
                        className={`pm-method pm-method-${entry.item.request.method.toLowerCase()}`}
                      >
                        {entry.item.request.method}
                      </span>
                      <span className="postman-runner-check-name" title={entry.name}>
                        {entry.name}
                      </span>
                      {entry.folderPath.length > 0 && (
                        <span
                          className="muted postman-runner-check-path"
                          title={entry.folderPath
                            .map((folder) => folder.name)
                            .join(" / ")}
                        >
                          {entry.folderPath[entry.folderPath.length - 1].name}
                        </span>
                      )}
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="postman-runner-results-wrap">
            <div className="postman-runner-summary">
              <div className="postman-runner-summary-item">
                <span className="postman-runner-summary-value">
                  {executed}/{plannedTotal}
                </span>
                <span className="postman-runner-summary-label">Requests</span>
              </div>
              <div className="postman-runner-summary-item">
                <span
                  className={`postman-runner-summary-value${
                    failures > 0 ? " is-failed" : ""
                  }`}
                >
                  {failures}
                </span>
                <span className="postman-runner-summary-label">Failed</span>
              </div>
              <div className="postman-runner-summary-item">
                <span className="postman-runner-summary-value">
                  {testsPassed}/{testsPassed + testsFailed}
                </span>
                <span className="postman-runner-summary-label">Tests</span>
              </div>
              <div className="postman-runner-summary-item">
                <span className="postman-runner-summary-value">
                  {avgResponseMs !== null ? `${avgResponseMs} ms` : "—"}
                </span>
                <span className="postman-runner-summary-label">Avg time</span>
              </div>
              <div className="postman-runner-summary-item">
                <span className="postman-runner-summary-value">
                  {summary !== null ? `${(summary.totalMs / 1000).toFixed(1)} s` : "…"}
                </span>
                <span className="postman-runner-summary-label">Total</span>
              </div>
            </div>

            {phase === "running" && (
              <div className="postman-runner-progress">
                <div
                  className="postman-runner-progress-bar"
                  style={{
                    width: `${
                      plannedTotal > 0
                        ? Math.min(100, (executed / plannedTotal) * 100)
                        : 100
                    }%`,
                  }}
                />
                <div className="muted postman-runner-progress-text">
                  {progress !== null
                    ? `Iteration ${progress.iteration}/${runIterations} · ${
                        progress.index + 1
                      }/${selectedPlan.length}: ${progress.name}`
                    : "Finishing…"}
                </div>
              </div>
            )}

            {phase === "done" && summary !== null && (
              <div
                className={`postman-runner-note${
                  summary.stopReason === "completed" && failures === 0
                    ? ""
                    : " is-warning"
                }`}
              >
                {summary.stopReason === "completed"
                  ? failures === 0
                    ? "Run completed successfully."
                    : `Run completed with ${failures} failed request${
                        failures === 1 ? "" : "s"
                      }.`
                  : summary.stopReason === "cancelled"
                    ? "Run stopped."
                    : "Run stopped: a request errored or a test failed."}
              </div>
            )}

            <div className="postman-runner-results" ref={resultsRef}>
              {entries.length === 0 && (
                <div className="postman-tab-empty">
                  {phase === "running" ? "Waiting for the first request…" : "No results."}
                </div>
              )}
              {entries.map((entry) => {
                const expanded = expandedId === entry.id;
                return (
                  <div
                    className={`postman-runner-result${expanded ? " expanded" : ""}${
                      entry.ok ? "" : " failed"
                    }`}
                    key={entry.id}
                  >
                    <button
                      type="button"
                      className="postman-runner-row"
                      onClick={() =>
                        setExpandedId(expanded ? null : entry.id)
                      }
                    >
                      <span className="postman-runner-iteration" title="Iteration">
                        {entry.iteration}
                      </span>
                      <span
                        className={`pm-method pm-method-${entry.method.toLowerCase()}`}
                      >
                        {entry.method}
                      </span>
                      <span className="postman-runner-name" title={entry.name}>
                        {entry.name}
                      </span>
                      <span
                        className={`postman-runner-status${entry.ok ? " ok" : " error"}`}
                      >
                        {entry.status !== null
                          ? entry.status
                          : entry.error !== null
                            ? "Error"
                            : "—"}
                      </span>
                      <span className="postman-runner-tests">
                        {entry.tests.length > 0
                          ? `${entry.testsPassed}✓${entry.testsFailed > 0 ? ` ${entry.testsFailed}✗` : ""}`
                          : "—"}
                      </span>
                      <span className="postman-runner-time">
                        {entry.durationMs !== null ? `${entry.durationMs} ms` : "—"}
                      </span>
                      <span className="postman-runner-size">
                        {entry.sizeBytes !== null
                          ? formatBytes(entry.sizeBytes)
                          : "—"}
                      </span>
                    </button>
                    {expanded && (
                      <div className="postman-runner-details">
                        {entry.error !== null && (
                          <div className="postman-runner-error">
                            {entry.error}
                          </div>
                        )}
                        {entry.url !== "" && (
                          <div className="mono postman-runner-url">
                            {entry.method} {entry.url}
                          </div>
                        )}
                        {entry.tests.length > 0 && (
                          <ul className="postman-tests">
                            {entry.tests.map((test, testIndex) => (
                              <li
                                className={`postman-test ${
                                  test.passed
                                    ? "postman-test-passed"
                                    : "postman-test-failed"
                                }`}
                                key={`${entry.id}-test-${testIndex}`}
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
                        {entry.response !== null && (
                          <details className="postman-runner-response">
                            <summary>Response body</summary>
                            <pre className="postman-runner-pre">
                              {entry.response.binary
                                ? "(binary content)"
                                : entry.response.body ||
                                  "(empty response body)"}
                            </pre>
                          </details>
                        )}
                        {entry.consoleOutput.length > 0 && (
                          <details className="postman-runner-console">
                            <summary>Console</summary>
                            <pre className="postman-runner-pre">
                              {entry.consoleOutput.join("\n")}
                            </pre>
                          </details>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="modal-footer">
          {phase === "config" && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={selectedPlan.length === 0 || datasetEmpty}
              onClick={() => void startRun()}
            >
              Run collection
            </button>
          )}
          {phase === "running" && (
            <button type="button" className="btn danger" onClick={stopRun}>
              Stop run
            </button>
          )}
          {phase === "done" && (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => setPhase("config")}
              >
                New run
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedPlan.length === 0 || datasetEmpty}
                onClick={() => void startRun()}
              >
                Run again
              </button>
            </>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={handleClose}>
            {phase === "running" ? "Stop & close" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
