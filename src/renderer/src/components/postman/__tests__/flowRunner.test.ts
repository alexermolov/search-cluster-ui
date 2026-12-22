import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HttpRequestDef,
  HttpResponseData,
  PostmanCollection,
} from "../../../../../shared/postman";
import { makeKeyValue, makeRequestItem } from "../../../../../shared/postman";
import {
  FLOW_FALSE_PORT,
  FLOW_NEXT_PORT,
  FLOW_TRUE_PORT,
  addFlowEdge,
  createFlow,
  makeFlowNode,
  patchFlowNodeConfig,
  type Flow,
  type FlowConditionNode,
  type FlowDelayNode,
  type FlowOutputNode,
  type FlowRequestNode,
  type FlowSetVariableNode,
} from "../flowModel";
import {
  createFlowHandle,
  runFlow,
  type FlowRunDependencies,
} from "../flowRunner";
import type { PostmanEnvironment } from "../postmanStorage";
import { runRequestScript } from "../requestScripts";
import type { RequestScriptContext } from "../requestScripts";

// The real runRequestScript spins up a Web Worker, which jsdom cannot do.
vi.mock("../requestScripts", () => ({
  runRequestScript: vi.fn(),
}));

const runScript = vi.mocked(runRequestScript);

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

function makeRequest(name: string, url: string, method = "GET") {
  const item = makeRequestItem(name);
  return { ...item, request: { ...item.request, method, url } };
}

function makeCollection(): PostmanCollection {
  const login = makeRequest("Login", "https://api.test/login", "POST");
  const users = makeRequest("Users", "https://api.test/users");
  return {
    id: "col1",
    name: "API",
    description: "",
    variables: [makeKeyValue("baseUrl", "https://api.test")],
    items: [login, users],
    createdAt: 0,
    updatedAt: 0,
  };
}

function requestNode(
  collection: PostmanCollection,
  requestIndex: number,
  name?: string,
): FlowRequestNode {
  const item = collection.items[requestIndex];
  if (item.kind !== "request") throw new Error("expected request");
  const node = makeFlowNode("request", 0, requestIndex * 120, name ?? item.name);
  if (node.kind !== "request") throw new Error("expected request node");
  node.config = { collectionId: collection.id, requestId: item.id };
  return node;
}

function connect(
  flow: Flow,
  from: string,
  port: string,
  to: string,
): Flow {
  return addFlowEdge(flow, from, port, to);
}

function baseFlow(nodes: Flow["nodes"]): Flow {
  const flow = createFlow("Test flow");
  flow.nodes = nodes;
  return flow;
}

type SendMock = ReturnType<
  typeof vi.fn<
    (request: HttpRequestDef, requestId: string) => Promise<HttpResponseData>
  >
>;

function makeDeps(
  flow: Flow,
  overrides: Partial<FlowRunDependencies> = {},
): FlowRunDependencies {
  return {
    flow,
    collections: [makeCollection()],
    environments: [] as PostmanEnvironment[],
    activeEnvironmentId: null,
    globals: [],
    cookies: [],
    handle: createFlowHandle(),
    sendRequest: vi
      .fn<(request: HttpRequestDef, requestId: string) => Promise<HttpResponseData>>()
      .mockResolvedValue(response()),
    onProgress: vi.fn(),
    onEntry: vi.fn(),
    onOutput: vi.fn(),
    onHistory: vi.fn(),
    onGlobalsChange: vi.fn(),
    onEnvironmentVariablesChange: vi.fn(),
    onCollectionVariablesChange: vi.fn(),
    onCookiesChange: vi.fn(),
    ...overrides,
  };
}

function sendMock(deps: FlowRunDependencies): SendMock {
  return deps.sendRequest as unknown as SendMock;
}

function entryNames(deps: FlowRunDependencies): string[] {
  return (deps.onEntry as ReturnType<typeof vi.fn>).mock.calls.map(
    (call) => call[0].name,
  );
}

/** Request → Condition → true/false Outputs. */
function conditionFlow(collection: PostmanCollection): {
  flow: Flow;
  req: FlowRequestNode;
  cond: FlowConditionNode;
  outTrue: FlowOutputNode;
  outFalse: FlowOutputNode;
} {
  const req = requestNode(collection, 0);
  const cond = makeFlowNode("condition", 300, 0, "Has token") as FlowConditionNode;
  cond.config = { path: "body.token", operator: "equals", value: "abc" };
  const outTrue = makeFlowNode("output", 600, -60, "Success") as FlowOutputNode;
  outTrue.config = { label: "Success" };
  const outFalse = makeFlowNode("output", 600, 60, "Failure") as FlowOutputNode;
  outFalse.config = { label: "Failure" };
  let flow = baseFlow([req, cond, outTrue, outFalse]);
  flow = connect(flow, req.id, FLOW_NEXT_PORT, cond.id);
  flow = connect(flow, cond.id, FLOW_TRUE_PORT, outTrue.id);
  flow = connect(flow, cond.id, FLOW_FALSE_PORT, outFalse.id);
  return { flow, req, cond, outTrue, outFalse };
}

describe("runFlow", () => {
  it("routes a condition down the true branch only", async () => {
    const collection = makeCollection();
    const { flow } = conditionFlow(collection);
    const deps = makeDeps(flow, { collections: [collection] });
    sendMock(deps).mockResolvedValue(
      response({ body: JSON.stringify({ token: "abc" }) }),
    );

    const summary = await runFlow(deps);

    expect(summary.stopReason).toBe("completed");
    expect(summary.failures).toBe(0);
    expect(summary.executed).toBe(3);
    expect(entryNames(deps)).toEqual(["Login", "Has token", "Success"]);
    expect(summary.outputs).toHaveLength(1);
    expect(summary.outputs[0].startsWith("Success:")).toBe(true);
    expect(deps.onOutput).toHaveBeenCalledTimes(1);
  });

  it("routes a condition down the false branch when it does not match", async () => {
    const collection = makeCollection();
    const { flow } = conditionFlow(collection);
    const deps = makeDeps(flow, { collections: [collection] });
    sendMock(deps).mockResolvedValue(
      response({ body: JSON.stringify({ token: "wrong" }) }),
    );

    const summary = await runFlow(deps);

    expect(entryNames(deps)).toEqual(["Login", "Has token", "Failure"]);
    expect(summary.outputs).toHaveLength(1);
    expect(summary.outputs[0].startsWith("Failure:")).toBe(true);
  });

  it("stores a response field in a variable and uses it in a later request", async () => {
    const collection = makeCollection();
    const usersItem = collection.items[1];
    if (usersItem.kind !== "request") throw new Error("expected request");
    usersItem.request.url = "https://api.test/users/{{token}}";

    const req1 = requestNode(collection, 0);
    const setVar = makeFlowNode(
      "setVariable",
      300,
      0,
      "Store token",
    ) as FlowSetVariableNode;
    const req2 = requestNode(collection, 1);
    let flow = baseFlow([req1, setVar, req2]);
    flow = patchFlowNodeConfig(flow, setVar.id, {
      name: "token",
      value: "{{body.token}}",
    });
    flow = connect(flow, req1.id, FLOW_NEXT_PORT, setVar.id);
    flow = connect(flow, setVar.id, FLOW_NEXT_PORT, req2.id);

    const deps = makeDeps(flow, { collections: [collection] });
    const send = sendMock(deps);
    send.mockImplementation(async (request: HttpRequestDef) => {
      if (request.url === "https://api.test/login") {
        return response({ body: JSON.stringify({ token: "abc123" }) });
      }
      return response();
    });

    const summary = await runFlow(deps);

    expect(summary.failures).toBe(0);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].url).toBe("https://api.test/users/abc123");
  });

  it("stops a branch on request failure without running downstream blocks", async () => {
    const collection = makeCollection();
    const { flow } = conditionFlow(collection);
    const deps = makeDeps(flow, { collections: [collection] });
    sendMock(deps).mockRejectedValue(new Error("boom"));

    const summary = await runFlow(deps);

    expect(summary.stopReason).toBe("completed");
    expect(summary.failures).toBe(1);
    expect(summary.executed).toBe(1);
    expect(entryNames(deps)).toEqual(["Login"]);
    const entry = (deps.onEntry as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(entry.ok).toBe(false);
    expect(entry.error).toBe("boom");
    expect(deps.onOutput).not.toHaveBeenCalled();
  });

  it("cancels during a delay block", async () => {
    const collection = makeCollection();
    const req = requestNode(collection, 0);
    const delay = makeFlowNode("delay", 300, 0, "Pause") as FlowDelayNode;
    delay.config = { ms: 5_000 };
    const out = makeFlowNode("output", 600, 0, "Done") as FlowOutputNode;
    out.config = { label: "Done" };
    let flow = baseFlow([req, delay, out]);
    flow = connect(flow, req.id, FLOW_NEXT_PORT, delay.id);
    flow = connect(flow, delay.id, FLOW_NEXT_PORT, out.id);
    const deps = makeDeps(flow, { collections: [collection] });
    setTimeout(() => {
      deps.handle.cancelled = true;
    }, 80);

    const summary = await runFlow(deps);

    expect(summary.stopReason).toBe("cancelled");
    expect(summary.executed).toBe(1);
    expect(entryNames(deps)).toEqual(["Login"]);
  });

  it("records history and carries cookies between requests", async () => {
    const collection = makeCollection();
    const req1 = requestNode(collection, 0);
    const req2 = requestNode(collection, 1);
    let flow = baseFlow([req1, req2]);
    flow = connect(flow, req1.id, FLOW_NEXT_PORT, req2.id);
    const deps = makeDeps(flow, { collections: [collection] });
    const send = sendMock(deps);
    send.mockImplementation(async (request: HttpRequestDef) => {
      if (request.url === "https://api.test/login") {
        return response({
          headers: [{ key: "set-cookie", value: "sid=42; Path=/" }],
        });
      }
      return response();
    });

    await runFlow(deps);

    expect(deps.onHistory).toHaveBeenCalledTimes(2);
    const usersRequest = send.mock.calls[1][0];
    const cookieHeader = usersRequest.headers.find(
      (header) => header.key.toLowerCase() === "cookie",
    );
    expect(cookieHeader?.value).toBe("sid=42");
    expect(deps.onCookiesChange).toHaveBeenCalled();
  });
});
