import { describe, expect, it } from "vitest";
import { createPostmanCollection } from "../../../../../shared/postman";
import {
  defaultExampleBody,
  methodClass,
  parseMockServerPort,
  plural,
  resolveSelectedCollectionId,
} from "../mockServerHelpers";

describe("methodClass", () => {
  it("lowercases and trims the method", () => {
    expect(methodClass(" GET ")).toBe("mock-method mock-method-get");
    expect(methodClass("POST")).toBe("mock-method mock-method-post");
  });
});

describe("plural", () => {
  it("returns the singular form only for one", () => {
    expect(plural(1, "route", "routes")).toBe("route");
    expect(plural(0, "route", "routes")).toBe("routes");
    expect(plural(2, "route", "routes")).toBe("routes");
  });
});

describe("parseMockServerPort", () => {
  it("falls back to the default port for an empty input", () => {
    expect(parseMockServerPort("")).toBe(4010);
    expect(parseMockServerPort("   ", 5000)).toBe(5000);
  });

  it("accepts integer ports in range, including 0 for an OS-assigned port", () => {
    expect(parseMockServerPort("8080")).toBe(8080);
    expect(parseMockServerPort(" 0 ")).toBe(0);
    expect(parseMockServerPort("65535")).toBe(65535);
  });

  it("rejects non-integer and out-of-range values", () => {
    expect(parseMockServerPort("abc")).toBeNull();
    expect(parseMockServerPort("1.5")).toBeNull();
    expect(parseMockServerPort("-1")).toBeNull();
    expect(parseMockServerPort("70000")).toBeNull();
  });
});

describe("resolveSelectedCollectionId", () => {
  const first = createPostmanCollection("First");
  const second = createPostmanCollection("Second");

  it("keeps a stored selection that still exists", () => {
    expect(resolveSelectedCollectionId([first, second], second.id)).toBe(
      second.id,
    );
  });

  it("falls back to the first collection when the stored one is missing", () => {
    expect(resolveSelectedCollectionId([first, second], "gone")).toBe(first.id);
    expect(resolveSelectedCollectionId([first, second], null)).toBe(first.id);
  });

  it("returns null when there are no collections", () => {
    expect(resolveSelectedCollectionId([], "gone")).toBeNull();
    expect(resolveSelectedCollectionId([], null)).toBeNull();
  });
});

describe("defaultExampleBody", () => {
  it("seeds a GraphQL data envelope for GraphQL routes", () => {
    expect(JSON.parse(defaultExampleBody(true))).toEqual({ data: {} });
  });

  it("seeds a generic JSON message otherwise", () => {
    expect(JSON.parse(defaultExampleBody(false))).toEqual({ message: "ok" });
  });
});
