# Pre-request and Post-response Scripts

Scripts are written in JavaScript and run when a request is sent. Only the `pm`
API documented below is supported; this is not the full Postman API.

## When Scripts Run

1. **Pre-request** runs before the request is sent. Use it to prepare variable
   values and reference them in the URL, parameters, headers, and body with
   `{{name}}` placeholders.
2. The app substitutes variables and sends the request.
3. **Post-response** runs after the response is received. The response and
   `pm.test` assertions are available here.

Scripts can be defined at three levels. For each phase they run outermost to
innermost, so a request script can rely on setup performed by its collection and
folders:

1. collection scripts,
2. folder scripts (outer folder first),
3. the request script.

A script error outside `pm.test` stops processing: a Pre-request error prevents
the request from being sent, while a Post-response error occurs after the
response has arrived. Errors inside `pm.test` mark those tests as failed without
stopping the other tests.

Each level runs as a separate script with its own 10-second time limit.

## Variables

All variable values are converted to strings.

| API | Scope and purpose |
| --- | --- |
| `pm.variables` | Temporary variables for the current script: `get`, `set`, `unset`, `toObject`, `replaceIn` |
| `pm.environment` | Active environment variables: `get`, `set`, `unset`, `toObject` |
| `pm.collectionVariables` | Collection variables for the current collection: `get`, `set`, `unset`, `toObject` |
| `pm.globals` | Global variables: `get`, `set`, `unset`, `toObject` |

`pm.variables.get(name)` searches temporary variables first, then dataset
values (collection runs with a dataset), the environment, folder variables,
collection variables, and finally global variables. Temporary variables set in
Pre-request are substituted into the outgoing request and are not retained
after the script finishes. Calls to `set` and `unset` through
`pm.environment`, `pm.collectionVariables`, or `pm.globals` modify the
corresponding store.

`pm.variables.replaceIn("{{baseUrl}}/v1")` resolves placeholders using the same
precedence.

### Example: Set a temporary request value

```js
pm.variables.set("requestId", Date.now());
```

Use `{{requestId}}` in the URL, a header, or the request body. The value is
substituted after Pre-request and is not saved as a collection variable.

### Example: Save a collection variable

```js
pm.collectionVariables.set("apiVersion", "v2");
```

To remove the value, use `pm.collectionVariables.unset("apiVersion")`. Use the
equivalent `pm.globals` methods for the global store.

## Script Information

`pm.info` describes the script being run:

- `pm.info.requestName` - the name of the request;
- `pm.info.eventName` - `"prerequest"` or `"test"`;
- `pm.info.iteration` - the 1-based iteration number inside a collection run
  (`0` when the request is sent outside the runner);
- `pm.info.iterationCount` - the total iteration count of the run.

## Iteration Data (Datasets)

When a collection run uses a dataset, every row drives one iteration and its
columns are available as `{{column}}` variables (overriding environment,
folder, collection and global values) and through `pm.iterationData`:

- `pm.iterationData.get(name)` - the value of the current row's column, or
  `undefined`;
- `pm.iterationData.toObject()` - the whole current row as an object.

## Accessing the Request

Both script types provide:

- `pm.request.method` - the HTTP method;
- `pm.request.url` - the URL;
- `pm.request.headers.get(name)` - the enabled header value, or `undefined`;
- `pm.request.headers.has(name)` - whether the header is present;
- `pm.request.headers.all()` - an array of enabled headers with `key` and `value`.

In Pre-request, these are the original request values, before variable
substitution. In Post-response, they are the values of the request that was sent,
after substitution.

## Response and Assertions

The following are only available in Post-response:

- `pm.response.code` and `pm.response.status` - the HTTP status code;
- `pm.response.statusText` - the status text;
- `pm.response.responseTime` - request duration in milliseconds;
- `pm.response.responseSize` - response size in bytes;
- `pm.response.text()` - the response body as text;
- `pm.response.json()` - parse the body as JSON; throws an error if the body is
  not valid JSON;
- `pm.response.headers.get(name)` - the header value, or `undefined`;
- `pm.response.headers.has(name)` - whether the header is present;
- `pm.response.headers.all()` - an array of headers with `key` and `value`;
- `pm.response.headers.toObject()` - headers as an object (first value wins).

### Status and header assertions

`pm.response.to.have.status(expected)` asserts the status code.

`pm.response.to.have.header(name)` asserts the header exists; add a second
argument to also assert its value.

`pm.response.to.have.body()` asserts a non-empty body; pass a string to assert
the exact body.

`pm.response.to.have.jsonBody(path, expected)` parses the JSON body and checks a
dot-separated property path. With only a path it asserts the property exists.

`pm.response.to.be` provides convenience checks:

| Property | Passes when |
| --- | --- |
| `.ok`, `.success` | status is 2xx |
| `.redirect` | status is 3xx |
| `.clientError` | status is 4xx |
| `.serverError` | status is 5xx |
| `.error` | status is 4xx or 5xx |
| `.accepted`, `.badRequest`, `.unauthorized`, `.forbidden`, `.notFound` | status is 202, 400, 401, 403, 404 |
| `.json` | the body parses as JSON |

### Example: Check a JSON response

```js
pm.test("The response is successful", () => {
  pm.response.to.have.status(200);
});

pm.test("The response contains a user", () => {
  const body = pm.response.json();
  pm.expect(body).to.have.property("id").that.ok;
});

pm.test("The user has an id", () => {
  pm.response.to.have.jsonBody("user.id");
});
```

`pm.test(name, callback)` adds a test result. The callback can be asynchronous;
the script waits for it to finish. Results appear in the **Tests** tab of the
response panel in the order they were declared. A failed test does not cancel
the request.

## Console Output

`console.log`, `console.info`, `console.warn`, and `console.error` collect lines
that are shown in the **Console** tab of the response panel. Values that are not
strings are shown as JSON.

## Assertions

`pm.expect(value)` supports the `.to`, `.be`, `.is`, `.that`, `.have`, `.has`,
`.with`, and `.and` chain modifiers, plus `.not` to invert the next assertion.

| Assertion | Example |
| --- | --- |
| Strict equality | `pm.expect(status).to.equal(200)` |
| Compare JSON representations | `pm.expect(actual).to.eql(expected)` |
| Contains a value | `pm.expect(text).to.include("ready")` |
| Greater than / less than | `pm.expect(count).to.be.above(0)` / `.below(10)` |
| At least / at most | `pm.expect(count).to.be.at.least(1)` / `.most(10)` |
| Matches a regular expression | `pm.expect(id).to.match(/^usr_/)` |
| One of several values | `pm.expect(method).to.be.oneOf(["GET", "HEAD"])` |
| Length | `pm.expect(items).to.have.lengthOf(3)` |
| Type check | `pm.expect(body).to.be.an("array")` |
| Object property | `pm.expect(body).to.have.property("id")` |
| True / false / null / undefined | `pm.expect(value).to.be.true` / `.false` / `.null` / `.undefined` |
| Truthy / exists / empty | `pm.expect(value).to.be.ok` / `.exist` / `.empty` |
| Negation | `pm.expect(value).to.not.equal(0)` |

Put assertions inside `pm.test` so that a failed assertion is reported as a test
result.
