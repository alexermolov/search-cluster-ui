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

`pm.response` is only available in Post-response scripts. An error outside
`pm.test` stops processing: a Pre-request error prevents the request from being
sent, while a Post-response error occurs after the response has arrived. Errors
inside `pm.test` mark those tests as failed without stopping the other tests.

Each script runs separately and has a 10-second time limit.

## Variables

All variable values are converted to strings.

| API | Scope and purpose |
| --- | --- |
| `pm.variables` | Temporary variables for the current script: `get`, `set`, `unset`, `toObject`, `replaceIn` |
| `pm.environment` | Collection variables: `get`, `set`, `unset`, `toObject` |
| `pm.collectionVariables` | An alias for the collection variables store |
| `pm.globals` | Global variables: `get`, `set`, `unset`, `toObject` |

`pm.variables.get(name)` searches temporary variables first, then collection
variables, and finally global variables. Temporary variables set in Pre-request
are substituted into the outgoing request and are not retained after the script
finishes. Calls to `set` and `unset` through `pm.environment`,
`pm.collectionVariables`, or `pm.globals` modify the corresponding store.

### Example: Set a temporary request value

```js
pm.variables.set("requestId", Date.now());
```

Use `{{requestId}}` in the URL, a header, or the request body. The value is
substituted after Pre-request and is not saved as a collection variable.

### Example: Save a collection variable

```js
pm.environment.set("apiVersion", "v2");
```

To remove the value, use `pm.environment.unset("apiVersion")`. Use the equivalent
`pm.globals` methods for the global store.

## Accessing the Request

Both script types provide:

- `pm.request.method` - the HTTP method;
- `pm.request.url` - the URL;
- `pm.request.headers.get(name)` - the enabled header value, or `undefined`;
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
- `pm.response.to.have.status(expected)` - assert the status code.

### Example: Check a JSON response

```js
pm.test("The response is successful", () => {
  pm.response.to.have.status(200);
});

pm.test("The response contains a user", () => {
  const body = pm.response.json();
  pm.expect(body).to.have.property("id").that.ok;
});
```

`pm.test(name, callback)` adds a test result. The callback can be asynchronous;
the script waits for it to finish. Test results are shown after the request is
sent. A failed test does not cancel the request.

`pm.expect(value)` supports the `.to`, `.be`, `.have`, and `.that` chain modifiers
and these assertions:

| Assertion | Example |
| --- | --- |
| Strict equality | `pm.expect(status).to.equal(200)` |
| Compare JSON representations | `pm.expect(actual).to.eql(expected)` |
| Contains a value | `pm.expect(text).to.include("ready")` |
| Greater than / less than | `pm.expect(count).to.be.above(0)` / `.below(10)` |
| Object property | `pm.expect(body).to.have.property("id")` |
| True / false / truthy | `pm.expect(value).to.be.true` / `.false` / `.ok` |

Put assertions inside `pm.test` so that a failed assertion is reported as a test
result.
