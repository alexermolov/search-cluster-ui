import type { HttpRequestDef, HttpResponseData } from "../../../../shared/postman";

export interface RequestScriptContext {
  request: HttpRequestDef;
  globals: Record<string, string>;
  environment: Record<string, string>;
  collection: Record<string, string>;
  folders?: Record<string, string>[];
  response?: HttpResponseData;
}

export interface RequestScriptResult {
  globals: Record<string, string>;
  environment: Record<string, string>;
  collection: Record<string, string>;
  variables: Record<string, string>;
  tests: Array<{ name: string; passed: boolean; message?: string }>;
}

interface WorkerResult extends RequestScriptResult {
  error?: string;
}

const SCRIPT_TIMEOUT_MS = 10_000;

const SCRIPT_WORKER = `
self.onmessage = async ({ data }) => {
  const tests = [];
  const pendingTests = [];
  const output = [];
  const globals = Object.assign(Object.create(null), data.context.globals);
  const collection = Object.assign(Object.create(null), data.context.collection);
  const environment = Object.assign(Object.create(null), data.context.environment);
  const folders = Object.assign(Object.create(null), ...(data.context.folders || []));
  const locals = Object.create(null);
  const headers = data.context.request.headers
    .filter((header) => header.enabled)
    .map((header) => ({ key: header.key, value: header.value }));
  const variableApi = (store) => ({
    get: (name) => store[name],
    set: (name, value) => { store[name] = String(value); },
    unset: (name) => { delete store[name]; },
    toObject: () => ({ ...store }),
  });
  const variables = {
    get: (name) => locals[name] ?? environment[name] ?? folders[name] ?? collection[name] ?? globals[name],
    set: (name, value) => { locals[name] = String(value); },
    unset: (name) => { delete locals[name]; },
    toObject: () => ({
      ...globals,
      ...collection,
      ...folders,
      ...environment,
      ...locals,
    }),
    replaceIn: (text) => String(text).replace(/\\{\\{([^{}]+)\\}\\}/g, (match, name) =>
      locals[name] ?? environment[name] ?? folders[name] ?? collection[name] ?? globals[name] ?? match),
  };
  const response = data.context.response;
  const responseApi = response ? {
    code: response.status,
    status: response.status,
    statusText: response.statusText,
    responseTime: response.durationMs,
    responseSize: response.sizeBytes,
    text: () => response.body,
    json: () => JSON.parse(response.body),
    headers: { get: (name) => response.headers.find((header) => header.key.toLowerCase() === String(name).toLowerCase())?.value },
    to: {
      have: {
        status: (expected) => {
          if (response.status !== expected) throw new Error('Expected status ' + expected + ' but got ' + response.status);
        },
      },
    },
  } : undefined;
  const pm = {
    variables,
    collectionVariables: variableApi(collection),
    environment: variableApi(environment),
    globals: variableApi(globals),
    request: {
      method: data.context.request.method,
      url: data.context.request.url,
      headers: {
        all: () => headers.map((header) => ({ ...header })),
        get: (name) => headers.find((header) => header.key.toLowerCase() === String(name).toLowerCase())?.value,
      },
    },
    response: responseApi,
    test: (name, callback) => {
      const test = (async () => {
        try {
          await callback();
          tests.push({ name: String(name), passed: true });
        } catch (error) {
          tests.push({ name: String(name), passed: false, message: error instanceof Error ? error.message : String(error) });
        }
      })();
      pendingTests.push(test);
      return test;
    },
    expect: (actual) => {
      let value = actual;
      const assert = (condition, message) => { if (!condition) throw new Error(message); };
      const chain = {
        equal: (expected) => assert(value === expected, 'Expected ' + JSON.stringify(value) + ' to equal ' + JSON.stringify(expected)),
        eql: (expected) => assert(JSON.stringify(value) === JSON.stringify(expected), 'Expected values to deeply equal'),
        include: (expected) => assert(value != null && typeof value.includes === 'function' && value.includes(expected), 'Expected value to include ' + JSON.stringify(expected)),
        above: (expected) => assert(value > expected, 'Expected value to be above ' + expected),
        below: (expected) => assert(value < expected, 'Expected value to be below ' + expected),
        property: (name) => {
          assert(value != null && Object.prototype.hasOwnProperty.call(value, name), 'Expected property ' + name);
          value = value[name];
          return chain;
        },
        get true() { assert(value === true, 'Expected true'); return chain; },
        get false() { assert(value === false, 'Expected false'); return chain; },
        get ok() { assert(Boolean(value), 'Expected a truthy value'); return chain; },
      };
      chain.to = chain;
      chain.be = chain;
      chain.have = chain;
      chain.that = chain;
      return chain;
    },
  };
  const logger = {
    log: (...args) => output.push(args.map(String).join(' ')),
    info: (...args) => output.push(args.map(String).join(' ')),
    warn: (...args) => output.push(args.map(String).join(' ')),
    error: (...args) => output.push(args.map(String).join(' ')),
  };
  let scriptError;
  try {
    const execute = new Function('pm', 'console', '"use strict"; return (async () => {\\n' + data.script + '\\n})()');
    await execute(pm, logger);
  } catch (error) {
    scriptError = error instanceof Error ? error.message : String(error);
  }
  await Promise.all(pendingTests);
  self.postMessage({
    globals,
    environment,
    collection,
    variables: locals,
    tests,
    output,
    ...(scriptError ? { error: scriptError } : {}),
  });
};
`;

export function runRequestScript(
  script: string,
  context: RequestScriptContext,
): Promise<WorkerResult> {
  if (!script.trim()) {
    return Promise.resolve({
      globals: context.globals,
      environment: context.environment,
      collection: context.collection,
      variables: Object.create(null) as Record<string, string>,
      tests: [],
    });
  }

  const workerUrl = URL.createObjectURL(
    new Blob([SCRIPT_WORKER], { type: "text/javascript" }),
  );
  const worker = new Worker(workerUrl);

  return new Promise<WorkerResult>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      worker.terminate();
      reject(new Error(`Script exceeded the ${SCRIPT_TIMEOUT_MS / 1000}s time limit`));
    }, SCRIPT_TIMEOUT_MS);

    worker.onmessage = (event: MessageEvent<WorkerResult>) => {
      window.clearTimeout(timeout);
      resolve(event.data);
      worker.terminate();
    };
    worker.onerror = (event) => {
      window.clearTimeout(timeout);
      reject(new Error(event.message || "Script worker failed"));
      worker.terminate();
    };
    worker.postMessage({ script, context });
  }).finally(() => URL.revokeObjectURL(workerUrl));
}
