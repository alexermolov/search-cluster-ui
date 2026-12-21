import { describe, expect, it } from "vitest";
import {
  createPostmanCollection,
  emptyHttpRequest,
  exportPostmanCollection,
  makeKeyValue,
  makeMockExample,
  makeRequestItem,
  parsePostmanCollection,
  type PostmanCollection,
} from "./postman";
import {
  allowedMockMethods,
  compileMockRoutes,
  filterMockResponseHeaders,
  findMockRoute,
  inferMockContentType,
  matchMockPath,
  mockPathFromUrl,
  mockServerBaseUrl,
  normalizeMockPath,
  normalizeMockStatus,
  selectMockExample,
  type MockRoute,
} from "./mockServer";

function route(overrides: Partial<MockRoute> & Pick<MockRoute, "id" | "method" | "path">): MockRoute {
  return {
    collectionId: "col_1",
    collectionName: "Test",
    requestId: overrides.id,
    requestName: overrides.id,
    url: overrides.path,
    examples: [],
    unresolved: [],
    ...overrides,
  };
}

function collectionWithRequest(
  url: string,
  method = "GET",
  name = "Request",
): PostmanCollection {
  const collection = createPostmanCollection("Mock API");
  const item = makeRequestItem(name, {
    ...emptyHttpRequest(),
    method,
    url,
  });
  collection.items = [item];
  return collection;
}

describe("normalizeMockPath and mockPathFromUrl", () => {
  it("normalizes decoded segments and dot segments", () => {
    expect(normalizeMockPath("users/%D0%B0/../42?x=1#hash")).toBe("/users/42");
    expect(normalizeMockPath("")).toBe("/");
  });

  it("extracts the pathname from absolute, protocol-relative and relative URLs", () => {
    expect(mockPathFromUrl("https://api.example.com/v1/users?page=2")).toBe(
      "/v1/users",
    );
    expect(mockPathFromUrl("//cdn.example.com/assets/app.js")).toBe(
      "/assets/app.js",
    );
    expect(mockPathFromUrl("items/{id}?expand=true")).toBe("/items/{id}");
  });
});

describe("matchMockPath", () => {
  it("captures :name, {name} and {{name}} parameters", () => {
    expect(matchMockPath("/users/:id/posts/{postId}", "/users/7/posts/99")).toEqual(
      { id: "7", postId: "99" },
    );
    expect(matchMockPath("/items/{{itemId}}", "/items/abc")).toEqual({
      itemId: "abc",
    });
  });

  it("returns null when segment counts or literals differ", () => {
    expect(matchMockPath("/users/:id", "/users")).toBeNull();
    expect(matchMockPath("/users/:id", "/orders/5")).toBeNull();
    expect(matchMockPath("/users/:id", "/users/")).toBeNull();
  });
});

describe("compileMockRoutes", () => {
  it("resolves collection, global and environment variables into route paths", () => {
    const collection = collectionWithRequest("{{baseUrl}}/users/:id?expand=1");
    collection.variables = [makeKeyValue("baseUrl", "https://api.example.test")];
    const routes = compileMockRoutes(collection, {
      globals: [makeKeyValue("unused", "x")],
      environment: [makeKeyValue("baseUrl", "https://env.example.test")],
    });
    expect(routes).toHaveLength(1);
    expect(routes[0].method).toBe("GET");
    expect(routes[0].path).toBe("/users/:id");
    expect(routes[0].url).toContain("env.example.test/users/:id");
    expect(routes[0].unresolved).toEqual([]);
  });

  it("keeps examples and reports unresolved variables", () => {
    const collection = collectionWithRequest("{{baseUrl}}/orders/{{orderId}}");
    collection.variables = [makeKeyValue("baseUrl", "https://api.example.test")];
    const example = makeMockExample("OK", { body: "{}" });
    collection.items[0] = {
      ...(collection.items[0] as ReturnType<typeof makeRequestItem>),
      examples: [example],
    };
    const routes = compileMockRoutes(collection);
    expect(routes[0].examples).toHaveLength(1);
    expect(routes[0].unresolved).toEqual(["orderId"]);
    expect(routes[0].path).toBe("/orders/{{orderId}}");
    // Unresolved mustache segments become parameter patterns.
    expect(matchMockPath(routes[0].path, "/orders/123")).toEqual({
      orderId: "123",
    });
  });

  it("skips requests without a URL", () => {
    const collection = createPostmanCollection("Empty");
    collection.items = [
      makeRequestItem("No URL", emptyHttpRequest()),
      makeRequestItem("Has URL", {
        ...emptyHttpRequest(),
        url: "http://localhost/health",
      }),
    ];
    const routes = compileMockRoutes(collection);
    expect(routes.map((item) => item.requestName)).toEqual(["Has URL"]);
  });
});

describe("findMockRoute and allowedMockMethods", () => {
  const routes: MockRoute[] = [
    route({ id: "users-id", method: "GET", path: "/users/:id" }),
    route({ id: "users-me", method: "GET", path: "/users/me" }),
    route({ id: "users-create", method: "POST", path: "/users" }),
  ];

  it("matches method and path and captures params", () => {
    const match = findMockRoute(routes, "get", "/users/42");
    expect(match?.route.id).toBe("users-id");
    expect(match?.params).toEqual({ id: "42" });
  });

  it("prefers a static route over a parameter route", () => {
    expect(findMockRoute(routes, "GET", "/users/me")?.route.id).toBe("users-me");
  });

  it("falls back from HEAD to GET and returns null on misses", () => {
    expect(findMockRoute(routes, "HEAD", "/users/me")?.route.id).toBe("users-me");
    expect(findMockRoute(routes, "DELETE", "/users/me")).toBeNull();
    expect(findMockRoute(routes, "GET", "/unknown")).toBeNull();
  });

  it("lists allowed methods for a path, adding HEAD for GET", () => {
    expect(allowedMockMethods(routes, "/users/me")).toEqual(["GET", "HEAD"]);
    expect(allowedMockMethods(routes, "/users")).toEqual(["POST"]);
    expect(allowedMockMethods(routes, "/missing")).toEqual([]);
  });
});

describe("selectMockExample", () => {
  const success = makeMockExample("Success", { status: 200 });
  const notFound = makeMockExample("Not Found", { status: 404 });
  const created = makeMockExample("Created", { status: 201 });
  const examples = [success, notFound, created];

  it("returns the first example by default", () => {
    expect(selectMockExample(examples)?.id).toBe(success.id);
  });

  it("selects by x-mock-response-id, -name (case-insensitive) and -code", () => {
    expect(
      selectMockExample(examples, { "x-mock-response-id": created.id })?.id,
    ).toBe(created.id);
    expect(
      selectMockExample(examples, { "x-mock-response-name": "not found" })?.id,
    ).toBe(notFound.id);
    expect(
      selectMockExample(examples, { "x-mock-response-code": "201" })?.id,
    ).toBe(created.id);
    expect(
      selectMockExample(examples, [
        { key: "X-Mock-Response-Code", value: "404" },
      ])?.id,
    ).toBe(notFound.id);
  });

  it("falls back to the first example when headers do not match", () => {
    expect(
      selectMockExample(examples, { "x-mock-response-name": "Missing" })?.id,
    ).toBe(success.id);
    expect(selectMockExample([], {})).toBeNull();
  });
});

describe("filterMockResponseHeaders", () => {
  it("drops hop-by-hop headers, content-length/encoding and invalid entries", () => {
    const filtered = filterMockResponseHeaders([
      { key: " Content-Type ", value: "application/json" },
      { key: "Connection", value: "close" },
      { key: "Content-Length", value: "999" },
      { key: "Content-Encoding", value: "gzip" },
      { key: "", value: "ignored" },
      { key: "Bad\r\nName", value: "x" },
      { key: "X-Test", value: "line\nbreak" },
      { key: "X-Keep", value: "ok" },
    ]);
    expect(filtered).toEqual([
      { key: "Content-Type", value: "application/json" },
      { key: "X-Keep", value: "ok" },
    ]);
  });
});

describe("inferMockContentType and status helpers", () => {
  it("infers content type from the body", () => {
    expect(inferMockContentType(makeMockExample("Empty", { body: "" }))).toBeNull();
    expect(
      inferMockContentType(makeMockExample("Binary", { body: "AA==", binary: true })),
    ).toBe("application/octet-stream");
    expect(
      inferMockContentType(makeMockExample("JSON", { body: '{"ok": true}' })),
    ).toBe("application/json");
    expect(
      inferMockContentType(makeMockExample("Bad JSON", { body: "{not json" })),
    ).toBe("text/plain; charset=utf-8");
    expect(
      inferMockContentType(makeMockExample("Text", { body: "hello" })),
    ).toBe("text/plain; charset=utf-8");
  });

  it("clamps statuses into the valid final range", () => {
    expect(normalizeMockStatus(200)).toBe(200);
    expect(normalizeMockStatus(404)).toBe(404);
    expect(normalizeMockStatus(199)).toBe(200);
    expect(normalizeMockStatus(600)).toBe(200);
    expect(normalizeMockStatus(Number.NaN)).toBe(200);
    expect(normalizeMockStatus(418.9)).toBe(418);
  });

  it("maps wildcard bind addresses to localhost in the base URL", () => {
    expect(mockServerBaseUrl("0.0.0.0", 4010)).toBe("http://localhost:4010");
    expect(mockServerBaseUrl("::", 8080)).toBe("http://localhost:8080");
    expect(mockServerBaseUrl("::1", 3000)).toBe("http://[::1]:3000");
    expect(mockServerBaseUrl("127.0.0.1", 4010)).toBe("http://127.0.0.1:4010");
  });
});

describe("examples export/import round trip", () => {
  it("exports response examples as Postman responses and parses them back", () => {
    const collection = createPostmanCollection("Examples");
    const item = {
      ...makeRequestItem("Get thing", {
        ...emptyHttpRequest(),
        method: "GET",
        url: "https://api.example.com/thing",
      }),
      examples: [
        makeMockExample("Success", {
          status: 200,
          statusText: "OK",
          headers: [{ key: "Content-Type", value: "application/json" }],
          body: '{"ok":true}',
        }),
        makeMockExample("Missing", {
          status: 404,
          statusText: "Not Found",
          headers: [],
          body: '{"error":"not found"}',
        }),
      ],
    };
    collection.items = [item];

    const exported = exportPostmanCollection(collection);
    const parsed = parsePostmanCollection(JSON.parse(JSON.stringify(exported)));
    const parsedItem = parsed.items[0];
    expect(parsedItem.kind).toBe("request");
    if (parsedItem.kind !== "request") return;
    expect(parsedItem.examples).toHaveLength(2);
    expect(parsedItem.examples?.[0]).toMatchObject({
      name: "Success",
      status: 200,
      statusText: "OK",
      headers: [{ key: "Content-Type", value: "application/json" }],
      body: '{"ok":true}',
      binary: false,
    });
    expect(parsedItem.examples?.[1]).toMatchObject({
      name: "Missing",
      status: 404,
      statusText: "Not Found",
      headers: [],
      body: '{"error":"not found"}',
    });
  });
});
