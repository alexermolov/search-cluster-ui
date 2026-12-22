import type { HttpRequestDef, HttpResponseData } from "../../../../shared/postman";

export interface ScriptTestResult {
  name: string;
  passed: boolean;
  message?: string;
}

export interface RequestScriptContext {
  request: HttpRequestDef;
  globals: Record<string, string>;
  environment: Record<string, string>;
  collection: Record<string, string>;
  folders?: Record<string, string>[];
  response?: HttpResponseData;
  /** Request name, exposed to scripts as `pm.info.requestName`. */
  requestName?: string;
  /** Which phase the script represents, exposed as `pm.info.eventName`. */
  scriptType?: "prerequest" | "test";
  /** Dataset row for the current collection-run iteration. */
  data?: Record<string, string>;
  /** 1-based iteration number of the enclosing collection run. */
  iteration?: number;
  /** Total iteration count of the enclosing collection run. */
  iterationCount?: number;
}

export interface RequestScriptResult {
  globals: Record<string, string>;
  environment: Record<string, string>;
  collection: Record<string, string>;
  variables: Record<string, string>;
  tests: ScriptTestResult[];
  /** Lines written through `console.*` while the script ran. */
  output: string[];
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
  const dataVars = Object.assign(Object.create(null), data.context.data);
  const locals = Object.create(null);
  const headers = data.context.request.headers
    .filter((header) => header.enabled)
    .map((header) => ({ key: header.key, value: header.value }));
  const toText = (value) => {
    if (typeof value === 'string') return value;
    if (value === undefined) return 'undefined';
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  };
  const variableApi = (store) => ({
    get: (name) => store[name],
    set: (name, value) => { store[name] = String(value); },
    unset: (name) => { delete store[name]; },
    toObject: () => ({ ...store }),
  });
  const variables = {
    get: (name) => locals[name] ?? dataVars[name] ?? environment[name] ?? folders[name] ?? collection[name] ?? globals[name],
    set: (name, value) => { locals[name] = String(value); },
    unset: (name) => { delete locals[name]; },
    toObject: () => ({
      ...globals,
      ...collection,
      ...folders,
      ...environment,
      ...dataVars,
      ...locals,
    }),
    replaceIn: (text) => String(text).replace(/\{\{([^{}]+)\}\}/g, (match, name) =>
      locals[name] ?? dataVars[name] ?? environment[name] ?? folders[name] ?? collection[name] ?? globals[name] ?? match),
  };

  const response = data.context.response;
  const statusCode = response ? response.status : 0;
  const headerValue = (name) =>
    response &&
    response.headers.find(
      (header) => header.key.toLowerCase() === String(name).toLowerCase(),
    )?.value;
  const isSuccess = () => statusCode >= 200 && statusCode < 300;
  const isRedirect = () => statusCode >= 300 && statusCode < 400;
  const isClientError = () => statusCode >= 400 && statusCode < 500;
  const isServerError = () => statusCode >= 500 && statusCode < 600;
  const parseJson = () => {
    try {
      return JSON.parse(response.body);
    } catch (_) {
      throw new Error('Response body is not valid JSON');
    }
  };
  const expectStatus = (expected) => {
    if (statusCode !== expected) {
      throw new Error('Expected status ' + expected + ' but got ' + statusCode);
    }
  };
  const expectHeader = (name, value) => {
    const actual = headerValue(name);
    if (actual === undefined) {
      throw new Error('Expected header "' + name + '" but it was not present');
    }
    if (value !== undefined && actual !== String(value)) {
      throw new Error(
        'Expected header "' + name + '" to equal ' + toText(value) + ' but got ' + toText(actual),
      );
    }
  };
  const jsonPath = (root, path) => {
    const segments = Array.isArray(path) ? path : String(path).split('.');
    let current = root;
    for (const segment of segments) {
      if (current == null) return undefined;
      current = current[segment];
    }
    return current;
  };

  const responseApi = response
    ? {
        code: statusCode,
        status: statusCode,
        statusText: response.statusText,
        responseTime: response.durationMs,
        responseSize: response.sizeBytes,
        text: () => response.body,
        json: parseJson,
        headers: {
          get: headerValue,
          has: (name) => headerValue(name) !== undefined,
          all: () => response.headers.map((header) => ({ ...header })),
          toObject: () => {
            const result = {};
            for (const header of response.headers) {
              if (!Object.prototype.hasOwnProperty.call(result, header.key)) {
                result[header.key] = header.value;
              }
            }
            return result;
          },
        },
        to: {
          have: {
            status: expectStatus,
            header: expectHeader,
            body: (expected) => {
              if (expected === undefined) {
                if (response.body === '') {
                  throw new Error('Expected a response body but it was empty');
                }
                return;
              }
              if (response.body !== String(expected)) {
                throw new Error('Expected the response body to equal the provided text');
              }
            },
            jsonBody: (path, expected) => {
              const root = parseJson();
              if (path === undefined || path === null) {
                if (expected !== undefined && toText(root) !== toText(expected)) {
                  throw new Error('Expected the JSON body to equal ' + toText(expected));
                }
                return;
              }
              const actual = jsonPath(root, path);
              if (expected === undefined) {
                if (actual === undefined) {
                  throw new Error('Expected JSON body property ' + toText(path) + ' to exist');
                }
                return;
              }
              if (toText(actual) !== toText(expected)) {
                throw new Error(
                  'Expected JSON body property ' + toText(path) + ' to equal ' +
                    toText(expected) + ' but got ' + toText(actual),
                );
              }
            },
          },
          be: {
            get ok() {
              if (!isSuccess()) throw new Error('Expected a 2xx response but got ' + statusCode);
            },
            get success() {
              if (!isSuccess()) throw new Error('Expected a successful response but got ' + statusCode);
            },
            get redirect() {
              if (!isRedirect()) throw new Error('Expected a 3xx response but got ' + statusCode);
            },
            get clientError() {
              if (!isClientError()) throw new Error('Expected a 4xx response but got ' + statusCode);
            },
            get serverError() {
              if (!isServerError()) throw new Error('Expected a 5xx response but got ' + statusCode);
            },
            get error() {
              if (statusCode < 400) throw new Error('Expected an error response but got ' + statusCode);
            },
            get accepted() { expectStatus(202); },
            get badRequest() { expectStatus(400); },
            get unauthorized() { expectStatus(401); },
            get forbidden() { expectStatus(403); },
            get notFound() { expectStatus(404); },
            get json() {
              if (response.binary) {
                throw new Error('Expected a JSON response but the body is binary');
              }
              parseJson();
            },
          },
        },
      }
    : undefined;

  const buildExpect = (initial) => {
    let value = initial;
    let negated = false;
    const deepEqual = (left, right) => {
      if (left === right) return true;
      if (typeof left !== typeof right || left === null || right === null) return false;
      if (typeof left !== 'object') return false;
      try {
        return JSON.stringify(left) === JSON.stringify(right);
      } catch (_) {
        return false;
      }
    };
    const typeOf = (input) => {
      if (input === null) return 'null';
      if (Array.isArray(input)) return 'array';
      return typeof input;
    };
    const check = (condition, message) => {
      const shouldNegate = negated;
      negated = false;
      if (shouldNegate ? condition : !condition) {
        throw new Error((shouldNegate ? 'Expected not: ' : '') + message);
      }
    };
    const chain = {
      equal: (expected) => {
        check(value === expected, 'Expected ' + toText(value) + ' to equal ' + toText(expected));
        return chain;
      },
      equals: (expected) => chain.equal(expected),
      eql: (expected) => {
        check(deepEqual(value, expected), 'Expected ' + toText(value) + ' to deeply equal ' + toText(expected));
        return chain;
      },
      include: (expected) => {
        check(
          value != null && typeof value.includes === 'function' && value.includes(expected),
          'Expected ' + toText(value) + ' to include ' + toText(expected),
        );
        return chain;
      },
      contain: (expected) => chain.include(expected),
      above: (expected) => {
        check(value > expected, 'Expected ' + toText(value) + ' to be above ' + toText(expected));
        return chain;
      },
      greaterThan: (expected) => chain.above(expected),
      below: (expected) => {
        check(value < expected, 'Expected ' + toText(value) + ' to be below ' + toText(expected));
        return chain;
      },
      lessThan: (expected) => chain.below(expected),
      least: (expected) => {
        check(value >= expected, 'Expected ' + toText(value) + ' to be at least ' + toText(expected));
        return chain;
      },
      most: (expected) => {
        check(value <= expected, 'Expected ' + toText(value) + ' to be at most ' + toText(expected));
        return chain;
      },
      match: (pattern) => {
        const regex = pattern instanceof RegExp ? pattern : new RegExp(String(pattern));
        check(
          typeof value === 'string' && regex.test(value),
          'Expected ' + toText(value) + ' to match ' + String(pattern),
        );
        return chain;
      },
      oneOf: (values) => {
        check(
          Array.isArray(values) && values.some((entry) => deepEqual(entry, value)),
          'Expected ' + toText(value) + ' to be one of ' + toText(values),
        );
        return chain;
      },
      lengthOf: (expected) => {
        check(
          value != null && value.length === expected,
          'Expected ' + toText(value) + ' to have length ' + expected,
        );
        return chain;
      },
      length: (expected) => chain.lengthOf(expected),
      a: (type) => {
        check(
          typeOf(value) === String(type).toLowerCase(),
          'Expected ' + toText(value) + ' to be a ' + type,
        );
        return chain;
      },
      an: (type) => chain.a(type),
      property: (name, expected) => {
        check(
          value != null && Object.prototype.hasOwnProperty.call(value, name),
          'Expected property ' + name,
        );
        if (expected !== undefined) {
          check(
            deepEqual(value[name], expected),
            'Expected property ' + name + ' to equal ' + toText(expected),
          );
        }
        value = value[name];
        return chain;
      },
      get not() {
        negated = !negated;
        return chain;
      },
      get true() {
        check(value === true, 'Expected ' + toText(value) + ' to be true');
        return chain;
      },
      get false() {
        check(value === false, 'Expected ' + toText(value) + ' to be false');
        return chain;
      },
      get null() {
        check(value === null, 'Expected ' + toText(value) + ' to be null');
        return chain;
      },
      get undefined() {
        check(value === undefined, 'Expected ' + toText(value) + ' to be undefined');
        return chain;
      },
      get ok() {
        check(Boolean(value), 'Expected ' + toText(value) + ' to be truthy');
        return chain;
      },
      get exist() {
        check(value !== null && value !== undefined, 'Expected ' + toText(value) + ' to exist');
        return chain;
      },
      get empty() {
        check(
          value != null && (value.length === 0 || Object.keys(value).length === 0),
          'Expected ' + toText(value) + ' to be empty',
        );
        return chain;
      },
    };
    chain.to = chain;
    chain.be = chain;
    chain.been = chain;
    chain.is = chain;
    chain.that = chain;
    chain.which = chain;
    chain.and = chain;
    chain.has = chain;
    chain.have = chain;
    chain.with = chain;
    return chain;
  };

  const pm = {
    info: {
      eventName: data.context.scriptType || 'prerequest',
      requestName: data.context.requestName || '',
      iteration: data.context.iteration || 0,
      iterationCount: data.context.iterationCount || 1,
    },
    variables,
    iterationData: {
      get: (name) => dataVars[name],
      toObject: () => ({ ...dataVars }),
    },
    collectionVariables: variableApi(collection),
    environment: variableApi(environment),
    globals: variableApi(globals),
    request: {
      method: data.context.request.method,
      url: data.context.request.url,
      headers: {
        all: () => headers.map((header) => ({ ...header })),
        get: (name) => headers.find((header) => header.key.toLowerCase() === String(name).toLowerCase())?.value,
        has: (name) => headers.some((header) => header.key.toLowerCase() === String(name).toLowerCase()),
      },
    },
    response: responseApi,
    test: (name, callback) => {
      // Register the result up front so the UI lists tests in script order even
      // though some callbacks resolve synchronously and others do not.
      const result = { name: String(name), passed: true };
      tests.push(result);
      const run = (async () => {
        try {
          await callback();
          result.passed = true;
          delete result.message;
        } catch (error) {
          result.passed = false;
          result.message = error instanceof Error ? error.message : String(error);
        }
      })();
      pendingTests.push(run);
      return run;
    },
    expect: buildExpect,
  };
  const logger = {
    log: (...args) => output.push(args.map(toText).join(' ')),
    info: (...args) => output.push(args.map(toText).join(' ')),
    warn: (...args) => output.push(args.map(toText).join(' ')),
    error: (...args) => output.push(args.map(toText).join(' ')),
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
      output: [],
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
