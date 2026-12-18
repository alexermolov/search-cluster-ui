import { describe, expect, it } from "vitest";
import {
  emptyHttpRequest,
  makeKeyValue,
  resolveRequestVariables,
} from "./postman";
import { toCurl } from "./curl";

function rawJsonRequest(content: string) {
  return {
    ...emptyHttpRequest(),
    method: "POST",
    url: "https://api.example.com/orders",
    body: { mode: "raw" as const, content, language: "json" as const },
  };
}

function scopeWith(items: ReturnType<typeof makeKeyValue>[]) {
  return {
    globals: items,
    environment: [],
    collection: [],
    folders: [],
  };
}

describe("resolveRequestVariables body substitution", () => {
  it("resolves variables in raw body content", () => {
    const request = {
      ...emptyHttpRequest(),
      body: {
        mode: "raw" as const,
        content: '{"url": "{{baseUrl}}"}',
        language: "json" as const,
      },
    };
    const scope = scopeWith([makeKeyValue("baseUrl", "http://localhost")]);
    const resolved = resolveRequestVariables(request, scope, {
      dynamic: false,
    });
    expect(resolved.request.body.mode).toBe("raw");
    expect(
      (resolved.request.body as { content: string }).content,
    ).toBe('{"url": "http://localhost"}');
    expect(resolved.unresolved).toEqual([]);
  });

  it("resolves variables in urlencoded body items", () => {
    const request = {
      ...emptyHttpRequest(),
      body: {
        mode: "urlencoded" as const,
        items: [makeKeyValue("name", "{{name}}")],
      },
    };
    const scope = scopeWith([makeKeyValue("name", "Ada")]);
    const resolved = resolveRequestVariables(request, scope, {
      dynamic: false,
    });
    expect(
      (resolved.request.body as { items: Array<{ value: string }> })
        .items[0].value,
    ).toBe("Ada");
  });

  it("generates curl with resolved raw body", () => {
    const request = rawJsonRequest('{"token": "{{token}}"}');
    const scope = scopeWith([makeKeyValue("token", "secret123")]);
    const resolved = resolveRequestVariables(request, scope, {
      dynamic: false,
    });
    const curl = toCurl(resolved.request, "bash");
    expect(curl).toContain("secret123");
    expect(curl).not.toContain("{{token}}");
  });

  it("resolves a GUID variable used in a JSON body (app scenario)", () => {
    const guid = "550e8400-e29b-41d4-a716-446655440000";
    const request = rawJsonRequest(
      JSON.stringify(
        { id: "{{guid}}", name: "order", nested: { ref: "{{guid}}" } },
        null,
        2,
      ),
    );
    const scope = scopeWith([makeKeyValue("guid", guid)]);
    const resolved = resolveRequestVariables(request, scope, {
      dynamic: false,
    });
    const curl = toCurl(resolved.request, "bash");
    expect(curl).toContain(guid);
    expect(curl).not.toContain("{{guid}}");
    expect(resolved.unresolved).toEqual([]);
  });

  it("resolves a bare (unquoted) variable inside a JSON body", () => {
    const request = rawJsonRequest('{"in": {{ids}}, "first": {{pageSize}}}');
    const scope = scopeWith([
      makeKeyValue("ids", "[1,2,3]"),
      makeKeyValue("pageSize", "10"),
    ]);
    const resolved = resolveRequestVariables(request, scope, {
      dynamic: false,
    });
    const curl = toCurl(resolved.request, "bash");
    expect(curl).toContain('"in": [1,2,3]');
    expect(curl).toContain('"first": 10');
    expect(curl).not.toContain("{{");
  });

  it("resolves collection scope (not just globals)", () => {
    const request = rawJsonRequest('{"id": "{{guid}}"}');
    const scope = {
      globals: [],
      environment: [],
      collection: [makeKeyValue("guid", "abc-123")],
      folders: [],
    };
    const resolved = resolveRequestVariables(request, scope, {
      dynamic: false,
    });
    const curl = toCurl(resolved.request, "bash");
    expect(curl).toContain("abc-123");
  });

  it("keeps unresolved placeholders and reports them", () => {
    const request = rawJsonRequest('{"id": "{{guid}}"}');
    const scope = {
      globals: [],
      environment: [],
      collection: [],
      folders: [],
    };
    const resolved = resolveRequestVariables(request, scope, {
      dynamic: false,
    });
    const curl = toCurl(resolved.request, "bash");
    expect(curl).toContain("{{guid}}");
    expect(resolved.unresolved).toEqual(["guid"]);
  });
});

describe("resolveRequestVariables dynamic variables", () => {
  const emptyScope = {
    globals: [],
    environment: [],
    collection: [],
    folders: [],
  };
  const guidPattern =
    /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

  it("generates {{$guid}} in a JSON body when dynamic expansion is enabled", () => {
    const request = rawJsonRequest('{"id": "{{$guid}}"}');
    const resolved = resolveRequestVariables(request, emptyScope, {
      dynamic: true,
    });
    const content = (resolved.request.body as { content: string }).content;
    expect(content).not.toContain("{{$guid}}");
    expect(content).toMatch(guidPattern);
    // Dynamic names are never reported as unresolved.
    expect(resolved.unresolved).toEqual([]);
  });

  it("leaves {{$guid}} literal when dynamic expansion is disabled", () => {
    const request = rawJsonRequest('{"id": "{{$guid}}"}');
    const resolved = resolveRequestVariables(request, emptyScope, {
      dynamic: false,
    });
    const content = (resolved.request.body as { content: string }).content;
    expect(content).toContain("{{$guid}}");
    expect(resolved.unresolved).toEqual([]);
  });

  it("generates a numeric {{$timestamp}} in the body", () => {
    const request = rawJsonRequest('{"ts": "{{$timestamp}}"}');
    const resolved = resolveRequestVariables(request, emptyScope, {
      dynamic: true,
    });
    const content = (resolved.request.body as { content: string }).content;
    expect(content).toMatch(/"ts": "\d+"/);
  });
});
