import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HttpRequestDef,
  HttpResponseData,
  PostmanCollection,
} from "../../../../../shared/postman";
import {
  makeFolder,
  makeKeyValue,
  makeRequestItem,
} from "../../../../../shared/postman";
import {
  buildRunnerPlan,
  clampDelayMs,
  clampIterations,
  createRunnerHandle,
  DEFAULT_RUNNER_OPTIONS,
  runCollection,
  runnerFolderOptions,
  runnerIterationCount,
  type RunnerDependencies,
} from "../collectionRunner";
import type { PostmanDataset } from "../../../../../shared/postmanDatasets";
import { createPostmanDataset } from "../../../../../shared/postmanDatasets";
import type { PostmanEnvironment } from "../postmanStorage";
import { runRequestScript } from "../requestScripts";
import type { RequestScriptContext } from "../requestScripts";

// The real runRequestScript spins up a Web Worker, which jsdom cannot do.
vi.mock("../requestScripts", () => ({
  runRequestScript: vi.fn(),
}));

const runScript = vi.mocked(runRequestScript);

function response(overrides: Partial<HttpResponseData> = {}): HttpResponseData {
  return {
    status: 200,
    statusText: "OK",
    headers: [],
    body: "",
    bodyBase64: null,
    binary: false,
    contentType: "text/plain",
    truncated: false,
    sizeBytes: 10,
    durationMs: 25,
    finalUrl: "https://api.test/",
    redirects: 0,
    ...overrides,
  };
}

/** Default script mock: echo the scopes back without changing anything. */
function echoScript(_script: string, context: RequestScriptContext) {
  return Promise.resolve({
    globals: context.globals,
    environment: context.environment,
    collection: context.collection,
    variables: {},
    tests: [],
    output: [],
  });
}

beforeEach(() => {
  runScript.mockReset();
  runScript.mockImplementation(echoScript);
});

function makeRequest(name: string, url: string, method = "GET") {
  const item = makeRequestItem(name);
  return { ...item, request: { ...item.request, method, url } };
}

function makeCollection(): PostmanCollection {
  const login = makeRequest("Login", "https://api.test/login", "POST");
  const users = makeRequest("Users", "https://api.test/users");
  const inner = makeRequest("Health", "https://api.test/health");
  const folder = makeFolder("Auth");
  folder.items = [login];
  const nested = makeFolder("Admin");
  nested.items = [inner];
  return {
    id: "col1",
    name: "API",
    description: "",
    variables: [makeKeyValue("baseUrl", "https://api.test")],
    items: [folder, nested, users],
    createdAt: 0,
    updatedAt: 0,
  };
}

type SendMock = ReturnType<
  typeof vi.fn<
    (request: HttpRequestDef, requestId: string) => Promise<HttpResponseData>
  >
>;

function makeDeps(
  overrides: Partial<RunnerDependencies> = {},
): RunnerDependencies {
  const collection = overrides.collection ?? makeCollection();
  return {
    collection,
    plan: buildRunnerPlan(collection, null),
    options: { ...DEFAULT_RUNNER_OPTIONS },
    handle: createRunnerHandle(),
    environments: [] as PostmanEnvironment[],
    activeEnvironmentId: null,
    globals: [],
    cookies: [],
    sendRequest: vi
      .fn<(request: HttpRequestDef, requestId: string) => Promise<HttpResponseData>>()
      .mockResolvedValue(response()),
    onEntry: vi.fn(),
    onProgress: vi.fn(),
    onHistory: vi.fn(),
    onGlobalsChange: vi.fn(),
    onEnvironmentVariablesChange: vi.fn(),
    onCollectionVariablesChange: vi.fn(),
    onCookiesChange: vi.fn(),
    ...overrides,
  };
}

function sendMock(deps: RunnerDependencies): SendMock {
  return deps.sendRequest as unknown as SendMock;
}

describe("buildRunnerPlan", () => {
  it("lists requests in tree order with their folder paths", () => {
    const plan = buildRunnerPlan(makeCollection(), null);
    expect(plan.map((entry) => entry.name)).toEqual([
      "Login",
      "Health",
      "Users",
    ]);
    expect(plan[0].folderPath.map((folder) => folder.name)).toEqual(["Auth"]);
    expect(plan[2].folderPath).toEqual([]);
  });

  it("scopes to a folder when a folder id is given", () => {
    const collection = makeCollection();
    const folder = collection.items[0];
    if (folder.kind !== "folder") throw new Error("expected folder");
    const plan = buildRunnerPlan(collection, folder.id);
    expect(plan.map((entry) => entry.name)).toEqual(["Login"]);
  });
});

describe("runnerFolderOptions", () => {
  it("labels nested folders with their full path", () => {
    const root = makeFolder("Tokens");
    const collection = makeCollection();
    const auth = collection.items[0];
    if (auth.kind !== "folder") throw new Error("expected folder");
    auth.items = [...auth.items, root];
    const options = runnerFolderOptions(collection);
    expect(options.map((option) => option.label)).toEqual([
      "Auth",
      "Auth / Tokens",
      "Admin",
    ]);
  });
});

describe("clampIterations / clampDelayMs", () => {
  it("clamps iterations into range", () => {
    expect(clampIterations(0)).toBe(1);
    expect(clampIterations(2.9)).toBe(2);
    expect(clampIterations(9999)).toBe(1000);
    expect(clampIterations(Number.NaN)).toBe(1);
  });

  it("clamps delay into range", () => {
    expect(clampDelayMs(-5)).toBe(0);
    expect(clampDelayMs(120_000)).toBe(60_000);
    expect(clampDelayMs(Number.NaN)).toBe(0);
  });
});

describe("runnerIterationCount", () => {
  it("uses dataset rows as the iteration count", () => {
    const dataset = createPostmanDataset("Users", {
      columns: ["userId"],
      rows: [["1"], ["2"], ["3"]],
    });
    expect(
      runnerIterationCount({
        ...DEFAULT_RUNNER_OPTIONS,
        iterations: 50,
        dataset,
      }),
    ).toBe(3);
  });

  it("falls back to the iterations option without a dataset", () => {
    expect(
      runnerIterationCount({ ...DEFAULT_RUNNER_OPTIONS, iterations: 7 }),
    ).toBe(7);
  });
});

describe("runCollection", () => {
  it("executes every request in order across iterations", async () => {
    const deps = makeDeps();
    deps.options.iterations = 2;

    const summary = await runCollection(deps);

    expect(deps.onEntry).toHaveBeenCalledTimes(6);
    const names = (deps.onEntry as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => call[0].name,
    );
    expect(names).toEqual([
      "Login",
      "Health",
      "Users",
      "Login",
      "Health",
      "Users",
    ]);
    expect(sendMock(deps).mock.calls).toHaveLength(6);
    expect(deps.sendRequest).toHaveBeenCalledTimes(6);
    expect(summary.stopReason).toBe("completed");
    expect(summary.executed).toBe(6);
    expect(summary.planned).toBe(6);
    expect(summary.failures).toBe(0);
    expect(summary.avgResponseMs).toBe(25);
  });

  it("marks a request failed when sending throws", async () => {
    const deps = makeDeps();
    sendMock(deps)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(response());

    const summary = await runCollection(deps);

    expect(summary.failures).toBe(1);
    const entry = (deps.onEntry as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(entry.ok).toBe(false);
    expect(entry.error).toBe("boom");
    expect(entry.status).toBeNull();
    // The remaining requests still run.
    expect(summary.executed).toBe(3);
  });

  it("marks a request failed when a post-response test fails", async () => {
    const deps = makeDeps();
    runScript.mockImplementation((_script, context) => {
      if (context.scriptType !== "test") return echoScript(_script, context);
      return Promise.resolve({
        globals: context.globals,
        environment: context.environment,
        collection: context.collection,
        variables: {},
        tests: [
          { name: "status is 200", passed: true },
          { name: "body has data", passed: false, message: "no data" },
        ],
        output: [],
      });
    });

    const summary = await runCollection(deps);

    expect(summary.failures).toBe(3);
    expect(summary.testsFailed).toBe(3);
    expect(summary.testsPassed).toBe(3);
  });

  it("propagates script variables to later requests in the same run", async () => {
    const collection = makeCollection();
    const users = collection.items[2];
    if (users.kind !== "request") throw new Error("expected request");
    collection.items[2] = {
      ...users,
      request: { ...users.request, url: "https://api.test/users/{{token}}" },
    };
    const deps = makeDeps({ collection });
    const send = sendMock(deps);
    // The post-response script of the first request sets `token` as a global.
    runScript.mockImplementation((_script, context) => {
      const base = echoScript(_script, context);
      if (context.scriptType !== "test") return base;
      return base.then((result) => ({
        ...result,
        globals: { ...result.globals, token: "abc" },
      }));
    });

    await runCollection(deps);

    expect(send.mock.calls[2][0].url).toBe("https://api.test/users/abc");
  });

  it("fails a request with unresolved variables without sending it", async () => {
    const collection = makeCollection();
    collection.items[2] = makeRequest("Broken", "https://api.test/{{missing}}");
    const deps = makeDeps({ collection });

    const summary = await runCollection(deps);

    expect(summary.failures).toBe(1);
    const entry = (deps.onEntry as ReturnType<typeof vi.fn>).mock.calls[2][0];
    expect(entry.ok).toBe(false);
    expect(entry.error).toContain("Unresolved variable");
    // The first two requests still ran; only the broken one was not sent.
    expect(deps.sendRequest).toHaveBeenCalledTimes(2);
  });

  it("stops on the first error when stopOnError is set", async () => {
    const deps = makeDeps();
    deps.options.stopOnError = true;
    sendMock(deps)
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue(response());

    const summary = await runCollection(deps);

    expect(summary.stopReason).toBe("error");
    expect(summary.executed).toBe(1);
    expect(deps.onEntry).toHaveBeenCalledTimes(1);
  });

  it("stops without recording a request when cancelled mid-run", async () => {
    const deps = makeDeps();
    deps.sendRequest = vi.fn(
      async (
        _request: HttpRequestDef,
        _requestId: string,
      ): Promise<HttpResponseData> => {
        // Cancel while the first request is in flight.
        deps.handle.cancelled = true;
        throw new Error("aborted by test");
      },
    );

    const summary = await runCollection(deps);

    expect(summary.stopReason).toBe("cancelled");
    expect(deps.onEntry).not.toHaveBeenCalled();
    expect(summary.executed).toBe(0);
  });

  it("carries cookies from one response to the next request", async () => {
    const deps = makeDeps();
    const send = sendMock(deps);
    send.mockImplementation(async (request: HttpRequestDef) => {
      if (request.url === "https://api.test/login") {
        return response({
          headers: [{ key: "set-cookie", value: "sid=42; Path=/" }],
        });
      }
      return response();
    });

    await runCollection(deps);

    const usersRequest = send.mock.calls[2][0];
    const cookieHeader = usersRequest.headers.find(
      (header) => header.key.toLowerCase() === "cookie",
    );
    expect(cookieHeader?.value).toBe("sid=42");
    expect(deps.onCookiesChange).toHaveBeenCalled();
  });

  it("does not touch live variable scopes when persistVariables is off", async () => {
    const deps = makeDeps();
    deps.options.persistVariables = false;

    await runCollection(deps);

    expect(deps.onGlobalsChange).not.toHaveBeenCalled();
    expect(deps.onCollectionVariablesChange).not.toHaveBeenCalled();
    expect(deps.onEnvironmentVariablesChange).not.toHaveBeenCalled();
  });

  it("sends each request with a unique send id", async () => {
    const deps = makeDeps();
    const send = sendMock(deps);

    await runCollection(deps);

    const ids = send.mock.calls.map((call) => call[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("stops during the inter-request delay when cancelled", async () => {
    const deps = makeDeps();
    deps.options.delayMs = 5_000;
    setTimeout(() => {
      deps.handle.cancelled = true;
    }, 80);

    const summary = await runCollection(deps);

    expect(summary.stopReason).toBe("cancelled");
    expect(summary.executed).toBe(1);
  });

  it("runs one iteration per dataset row and resolves row values", async () => {
    const collection = makeCollection();
    const users = collection.items[2];
    if (users.kind !== "request") throw new Error("expected request");
    collection.items[2] = {
      ...users,
      request: { ...users.request, url: "https://api.test/users/{{userId}}" },
    };
    const dataset: PostmanDataset = createPostmanDataset("Users", {
      columns: ["userId", "name"],
      rows: [
        ["1", "Ada"],
        ["2", "Grace"],
      ],
    });
    const deps = makeDeps({ collection });
    deps.options.dataset = dataset;
    // The manual iteration count must be ignored in favor of the rows.
    deps.options.iterations = 10;

    const summary = await runCollection(deps);

    expect(summary.planned).toBe(6);
    expect(summary.executed).toBe(6);
    const send = sendMock(deps);
    const usersUrls = send.mock.calls
      .filter((call) => call[0].url.startsWith("https://api.test/users/"))
      .map((call) => call[0].url);
    expect(usersUrls).toEqual([
      "https://api.test/users/1",
      "https://api.test/users/2",
    ]);
  });

  it("passes dataset row data and iteration info to scripts", async () => {
    const dataset: PostmanDataset = createPostmanDataset("Users", {
      columns: ["userId"],
      rows: [["7"]],
    });
    const deps = makeDeps();
    deps.options.dataset = dataset;
    const contexts: RequestScriptContext[] = [];
    runScript.mockImplementation((_script, context) => {
      contexts.push(context);
      return echoScript(_script, context);
    });

    await runCollection(deps);

    expect(contexts.length).toBeGreaterThan(0);
    for (const context of contexts) {
      expect(context.data).toEqual({ userId: "7" });
      expect(context.iteration).toBe(1);
      expect(context.iterationCount).toBe(1);
    }
  });

  it("lets dataset values override environment variables", async () => {
    const collection = makeCollection();
    const users = collection.items[2];
    if (users.kind !== "request") throw new Error("expected request");
    collection.items[2] = {
      ...users,
      request: { ...users.request, url: "https://api.test/users/{{userId}}" },
    };
    const dataset: PostmanDataset = createPostmanDataset("Users", {
      columns: ["userId"],
      rows: [["from-dataset"]],
    });
    const deps = makeDeps({ collection });
    deps.options.dataset = dataset;
    deps.environments = [
      {
        id: "env1",
        name: "Test",
        variables: [makeKeyValue("userId", "from-environment")],
      },
    ];
    deps.activeEnvironmentId = "env1";

    await runCollection(deps);

    const send = sendMock(deps);
    expect(send.mock.calls[2][0].url).toBe("https://api.test/users/from-dataset");
  });

  it("prefers request-local script variables over dataset values", async () => {
    const collection = makeCollection();
    const users = collection.items[2];
    if (users.kind !== "request") throw new Error("expected request");
    collection.items[2] = {
      ...users,
      request: { ...users.request, url: "https://api.test/users/{{userId}}" },
    };
    const dataset: PostmanDataset = createPostmanDataset("Users", {
      columns: ["userId"],
      rows: [["from-dataset"]],
    });
    const deps = makeDeps({ collection });
    deps.options.dataset = dataset;
    runScript.mockImplementation((_script, context) => {
      const base = echoScript(_script, context);
      if (context.scriptType !== "prerequest") return base;
      return base.then((result) => ({
        ...result,
        variables: { userId: "from-script" },
      }));
    });

    await runCollection(deps);

    const send = sendMock(deps);
    expect(send.mock.calls[2][0].url).toBe("https://api.test/users/from-script");
  });
});
