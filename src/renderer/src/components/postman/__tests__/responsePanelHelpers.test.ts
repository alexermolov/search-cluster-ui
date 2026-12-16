import { describe, expect, it } from "vitest";
import type { HttpResponseData } from "../../../../../shared/postman";
import { emptyHttpRequest, makeKeyValue } from "../../../../../shared/postman";
import { rawHttpRequest, rawHttpResponse } from "../responsePanelHelpers";

describe("rawHttpRequest", () => {
  it("renders the method, path, host, headers and body", () => {
    const request = emptyHttpRequest();
    request.method = "post";
    request.url = "https://api.example.com/v1/search";
    request.params = [makeKeyValue("q", "hello")];
    request.headers = [makeKeyValue("Accept", "application/json")];
    request.body = { mode: "raw", content: '{"x":1}', language: "json" };

    const raw = rawHttpRequest(request);

    expect(raw).toContain("POST /v1/search?q=hello HTTP/1.1");
    expect(raw).toContain("Host: api.example.com");
    expect(raw).toContain("Accept: application/json");
    expect(raw).toContain("Content-Type: application/json");
    expect(raw).toContain('\n\n{"x":1}');
  });

  it("omits the body when the request has none", () => {
    const request = emptyHttpRequest();
    request.url = "https://api.example.com/health";

    const raw = rawHttpRequest(request);

    expect(raw).toBe(
      "GET /health HTTP/1.1\nHost: api.example.com",
    );
  });
});

describe("rawHttpResponse", () => {
  it("renders the status line, headers and body", () => {
    const response: HttpResponseData = {
      status: 200,
      statusText: "OK",
      headers: [{ key: "Content-Type", value: "application/json" }],
      body: '{"ok":true}',
      bodyBase64: null,
      binary: false,
      contentType: "application/json",
      truncated: false,
      sizeBytes: 11,
      durationMs: 5,
      finalUrl: "https://api.example.com/v1/search",
      redirects: 0,
    };

    expect(rawHttpResponse(response)).toBe(
      'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"ok":true}',
    );
  });

  it("uses the base64 body for binary responses", () => {
    const response: HttpResponseData = {
      status: 200,
      statusText: "OK",
      headers: [{ key: "Content-Type", value: "image/png" }],
      body: "",
      bodyBase64: "iVBORw0KGgo=",
      binary: true,
      contentType: "image/png",
      truncated: false,
      sizeBytes: 8,
      durationMs: 5,
      finalUrl: "https://api.example.com/logo.png",
      redirects: 0,
    };

    expect(rawHttpResponse(response)).toContain("\n\niVBORw0KGgo=");
  });
});
