import type { MutableRefObject } from "react";
import type {
  CollectionRequestItem,
  HttpKeyValue,
  HttpRequestDef,
  HttpResponseData,
  PendingRequestRef,
  PostmanCollection,
} from "../../../../shared/postman";
import {
  buildUrl,
  findParentFolders,
  formatUnresolvedVariables,
  makeKeyValue,
  resolveRequestVariables,
} from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { getRequestCookies, parseSetCookieHeaders } from "./cookieUtils";
import {
  type PostmanCookie,
  type PostmanEnvironment,
  type PostmanHistoryEntry,
  pushHistory,
  saveCookies,
} from "./postmanStorage";
import type { ScriptTestResult } from "./requestScripts";
import { runRequestScript } from "./requestScripts";
import {
  joinScripts,
  applyScriptVariables,
  requestWithContainerSettings,
  variablesEqual,
  variablesToRecord,
} from "./workspaceHelpers";

export interface SendDependencies {
  item: CollectionRequestItem | null;
  selection: PendingRequestRef | null;
  sending: boolean;
  sendCounter: MutableRefObject<number>;
  activeSendId: MutableRefObject<string | null>;
  collectionsRef: MutableRefObject<PostmanCollection[]>;
  selectedRef: MutableRefObject<PendingRequestRef | null>;
  globalsRef: MutableRefObject<HttpKeyValue[]>;
  environmentsRef: MutableRefObject<PostmanEnvironment[]>;
  activeEnvironment: PostmanEnvironment | null;
  cookies: PostmanCookie[];
  setSending: (sending: boolean) => void;
  setSendError: (error: string | null) => void;
  setResponse: (response: HttpResponseData | null) => void;
  setSentRequest: (request: HttpRequestDef | null) => void;
  setTestSummary: (
    summary: { text: string; failed: boolean } | null,
  ) => void;
  setScriptTests: (tests: ScriptTestResult[]) => void;
  setConsoleOutput: (lines: string[]) => void;
  setCookies: (cookies: PostmanCookie[]) => void;
  setHistory: (history: PostmanHistoryEntry[]) => void;
  updateGlobals: (next: HttpKeyValue[]) => void;
  updateEnvironmentVariables: (
    environmentId: string | null,
    items: HttpKeyValue[],
  ) => void;
  updateCollectionVariables: (
    collectionId: string,
    items: HttpKeyValue[],
  ) => void;
}

export async function performSend(deps: SendDependencies): Promise<void> {
  const {
    item,
    selection,
    sending,
    sendCounter,
    activeSendId,
    collectionsRef,
    selectedRef,
    globalsRef,
    environmentsRef,
    activeEnvironment,
    cookies,
    setSending,
    setSendError,
    setResponse,
    setSentRequest,
    setTestSummary,
    setScriptTests,
    setConsoleOutput,
    setCookies,
    setHistory,
    updateGlobals,
    updateEnvironmentVariables,
    updateCollectionVariables,
  } = deps;

  if (
    item === null ||
    selection === null ||
    sending ||
    // Guard against duplicate sends (e.g. Ctrl+Enter or a double click) that
    // fire before React re-renders `sending` to true.
    activeSendId.current !== null
  ) {
    return;
  }

  const sendId = `postman-${++sendCounter.current}`;
  activeSendId.current = sendId;
  setSending(true);
  setSendError(null);
  setResponse(null);
  setSentRequest(null);
  setTestSummary(null);
  setScriptTests([]);
  setConsoleOutput([]);

  try {
    const currentCollection = collectionsRef.current.find(
      (collection) => collection.id === selection.collectionId,
    );
    if (!currentCollection) {
      throw new Error("Selected collection no longer exists");
    }

    const folderPath = findParentFolders(currentCollection.items, item.id) ?? [];
    const requestForExecution = requestWithContainerSettings(
      item.request,
      currentCollection,
      folderPath,
    );
    const folderVariables = folderPath.map((folder) => folder.variables ?? []);
    const folderVariableRecords = folderVariables.map(variablesToRecord);
    const collectionPreScript = joinScripts([
      currentCollection.preRequestScript,
      ...folderPath.map((folder) => folder.preRequestScript),
      item.request.preRequestScript,
    ]);
    // Capture what the script receives so we can apply only the keys it changed
    // back onto the live state without clobbering concurrent user edits.
    const globalsBefore = variablesToRecord(globalsRef.current);
    const environmentBefore = variablesToRecord(activeEnvironment?.variables ?? []);
    const collectionBefore = variablesToRecord(currentCollection.variables);
    const preScript = await runRequestScript(collectionPreScript, {
      request: requestForExecution,
      globals: globalsBefore,
      environment: environmentBefore,
      collection: collectionBefore,
      folders: folderVariableRecords,
      requestName: item.name,
      scriptType: "prerequest",
    });
    if (activeSendId.current !== sendId) return;
    const preOutput = preScript.output;
    if (preOutput.length > 0) setConsoleOutput([...preOutput]);
    if (preScript.error) {
      throw new Error(`Pre-request script failed: ${preScript.error}`);
    }

    const nextGlobals = applyScriptVariables(
      globalsRef.current,
      globalsBefore,
      preScript.globals,
    );
    if (!variablesEqual(nextGlobals, globalsRef.current)) {
      updateGlobals(nextGlobals);
    }

    const liveEnvironmentVariables = activeEnvironment?.id
      ? environmentsRef.current.find(
          (environment) => environment.id === activeEnvironment.id,
        )?.variables ?? []
      : [];
    const nextEnvironmentVariables = activeEnvironment?.id
      ? applyScriptVariables(
          liveEnvironmentVariables,
          environmentBefore,
          preScript.environment,
        )
      : [];
    if (
      activeEnvironment?.id &&
      !variablesEqual(nextEnvironmentVariables, liveEnvironmentVariables)
    ) {
      updateEnvironmentVariables(
        activeEnvironment.id,
        nextEnvironmentVariables,
      );
    }

    const liveCollectionVariables =
      collectionsRef.current.find(
        (collection) => collection.id === selection.collectionId,
      )?.variables ?? [];
    const nextCollectionVariables = applyScriptVariables(
      liveCollectionVariables,
      collectionBefore,
      preScript.collection,
    );
    if (
      !variablesEqual(nextCollectionVariables, liveCollectionVariables)
    ) {
      updateCollectionVariables(
        selection.collectionId,
        nextCollectionVariables,
      );
    }

    const resolved = resolveRequestVariables(
      requestForExecution,
      {
        globals: nextGlobals,
        environment: nextEnvironmentVariables,
        collection: nextCollectionVariables,
        folders: folderVariables,
        local: Object.entries(preScript.variables).map(([key, value]) =>
          makeKeyValue(key, value),
        ),
      },
      // Dynamic variables ({{$guid}}, {{$timestamp}}, …) are generated fresh
      // for every send, matching how the Variables dialog describes them.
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
    const requestWithCookies =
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

    const result = await api.sendPostmanRequest(requestWithCookies, sendId);
    if (activeSendId.current !== sendId) return;
    if (selectedRef.current?.requestId !== selection.requestId) return;
    setSentRequest(requestWithCookies);
    setResponse(result);
    const nextCookies = parseSetCookieHeaders(
      result.headers,
      buildUrl(resolved.request),
      cookies,
    );
    if (nextCookies !== cookies) {
      setCookies(nextCookies);
      saveCookies(nextCookies);
    }
    setHistory(
      pushHistory({
        name: item.name,
        request: requestWithCookies,
        response: result,
        error: null,
      }),
    );

    const liveEnvVariablesForPost = activeEnvironment?.id
      ? environmentsRef.current.find(
          (environment) => environment.id === activeEnvironment.id,
        )?.variables ?? []
      : [];
    const liveCollectionVariablesForPost =
      collectionsRef.current.find(
        (collection) => collection.id === selection.collectionId,
      )?.variables ?? [];
    const globalsPostBefore = variablesToRecord(globalsRef.current);
    const environmentPostBefore = variablesToRecord(liveEnvVariablesForPost);
    const collectionPostBefore = variablesToRecord(liveCollectionVariablesForPost);
    const postScript = await runRequestScript(
      joinScripts([
        currentCollection.postResponseScript,
        ...folderPath.map((folder) => folder.postResponseScript),
        item.request.postResponseScript,
      ]),
      {
        request: requestWithCookies,
        globals: globalsPostBefore,
        environment: environmentPostBefore,
        collection: collectionPostBefore,
        folders: folderVariableRecords,
        response: result,
        requestName: item.name,
        scriptType: "test",
      },
    );
    if (activeSendId.current !== sendId) return;
    setScriptTests(postScript.tests);
    if (postScript.output.length > 0) {
      setConsoleOutput([...preOutput, ...postScript.output]);
    }
    if (postScript.error) {
      throw new Error(`Post-response script failed: ${postScript.error}`);
    }
    const finalGlobals = applyScriptVariables(
      globalsRef.current,
      globalsPostBefore,
      postScript.globals,
    );
    if (!variablesEqual(finalGlobals, globalsRef.current)) {
      updateGlobals(finalGlobals);
    }
    if (activeEnvironment?.id) {
      const liveEnvVariables = environmentsRef.current.find(
        (environment) => environment.id === activeEnvironment.id,
      )?.variables ?? [];
      const finalEnvironmentVariables = applyScriptVariables(
        liveEnvVariables,
        environmentPostBefore,
        postScript.environment,
      );
      if (!variablesEqual(finalEnvironmentVariables, liveEnvVariables)) {
        updateEnvironmentVariables(
          activeEnvironment.id,
          finalEnvironmentVariables,
        );
      }
    }
    const finalLiveCollectionVariables =
      collectionsRef.current.find(
        (collection) => collection.id === selection.collectionId,
      )?.variables ?? [];
    const finalCollectionVariables = applyScriptVariables(
      finalLiveCollectionVariables,
      collectionPostBefore,
      postScript.collection,
    );
    if (
      !variablesEqual(
        finalCollectionVariables,
        finalLiveCollectionVariables,
      )
    ) {
      updateCollectionVariables(
        selection.collectionId,
        finalCollectionVariables,
      );
    }
    if (postScript.tests.length > 0) {
      const passed = postScript.tests.filter((test) => test.passed).length;
      const failed = postScript.tests.length - passed;
      const failureDetails = postScript.tests
        .filter((test) => !test.passed)
        .map((test) => `${test.name}: ${test.message ?? "failed"}`)
        .join("; ");
      setTestSummary({
        text: `Post-response tests: ${passed} passed, ${failed} failed${
          failureDetails ? ` — ${failureDetails}` : ""
        }`,
        failed: failed > 0,
      });
    }
  } catch (error) {
    if (activeSendId.current !== sendId) return;
    if (error instanceof Error && error.name === "AbortError") return;
    const message = errorMessage(error);
    setSendError(message);
    setHistory(
      pushHistory({
        name: item.name,
        request: item.request,
        response: null,
        error: message,
      }),
    );
  } finally {
    if (activeSendId.current === sendId) {
      activeSendId.current = null;
      setSending(false);
    }
  }
}
