import { describe, expect, it } from "vitest";
import type { HttpBody } from "../../../../../shared/postman";
import { makeKeyValue } from "../../../../../shared/postman";
import { convertBodyFor, formatTemplateJson, isValidTemplateJson } from "../requestEditorHelpers";

function rawBody(content: string): HttpBody {
  return { mode: "raw", content, language: "json" };
}

describe("isValidTemplateJson", () => {
  it("accepts template variables used as bare JSON values", () => {
    const variables = `{
  "filter": {
    "category": {
      "id": {
        "in": {{categoryIdsJson}}
      }
    }
  },
  "first": {{pageSize}},
  "after": null
}`;

    expect(isValidTemplateJson(variables)).toBe(true);
  });

  it("accepts placeholders that sit inside a string", () => {
    expect(isValidTemplateJson('{"token": "{{token}}"}')).toBe(true);
  });

  it("rejects JSON that is genuinely malformed", () => {
    expect(isValidTemplateJson('{"first": {{pageSize}}')).toBe(false);
    expect(isValidTemplateJson("{oops")).toBe(false);
    expect(isValidTemplateJson("not json")).toBe(false);
  });
});

describe("formatTemplateJson", () => {
  it("formats templated JSON and keeps every placeholder", () => {
    const formatted = formatTemplateJson('{"in":{{ids}},"token":"{{token}}"}');

    expect(formatted).not.toBeNull();
    expect(formatted).toContain('"in": {{ids}}');
    expect(formatted).toContain('"token": "{{token}}"');
  });

  it("returns null when the JSON cannot be parsed", () => {
    expect(formatTemplateJson("{oops")).toBeNull();
  });
});

describe("convertBodyFor", () => {
  it("converts a raw GraphQL payload into a GraphQL body", () => {
    const result = convertBodyFor(
      "graphql",
      rawBody(
        JSON.stringify({
          query: "query { a }",
          variables: { first: 10 },
        }),
      ),
    );

    expect(result).toEqual({
      ok: true,
      body: {
        mode: "graphql",
        query: "query { a }",
        variables: JSON.stringify({ first: 10 }, null, 2),
      },
    });
  });

  it("preserves bare variable placeholders when converting raw to GraphQL", () => {
    // This is the shape users commonly paste: placeholders make the raw body
    // invalid JSON, but the conversion must still keep every value.
    const content = `{
  "query": "query($filter: ProductSpecificationFilterInput) { x }",
  "variables": {
    "filter": { "id": { "in": {{categoryIdsJson}} } },
    "first": {{pageSize}},
    "after": {{afterJson}}
  }
}`;

    const result = convertBodyFor("graphql", rawBody(content));
    expect(result.ok).toBe(true);
    if (!result.ok || result.body.mode !== "graphql") return;

    expect(result.body.query).toBe(
      "query($filter: ProductSpecificationFilterInput) { x }",
    );
    expect(result.body.variables).toContain('"in": {{categoryIdsJson}}');
    expect(result.body.variables).toContain('"first": {{pageSize}}');
    expect(result.body.variables).toContain('"after": {{afterJson}}');
  });

  it("keeps placeholders that sit inside a string", () => {
    const result = convertBodyFor(
      "graphql",
      rawBody(JSON.stringify({ query: "query { a }", variables: "{{vars}}" })),
    );

    expect(result).toEqual({
      ok: true,
      body: { mode: "graphql", query: "query { a }", variables: "{{vars}}" },
    });
  });

  it("refuses to convert a raw body that is not valid JSON", () => {
    expect(convertBodyFor("graphql", rawBody("query { a }"))).toEqual({
      ok: false,
      reason: "The raw body is not valid JSON.",
    });
  });

  it("refuses to convert a raw body without a query field", () => {
    expect(
      convertBodyFor("graphql", rawBody(JSON.stringify({ variables: {} }))),
    ).toEqual({
      ok: false,
      reason: 'The raw body has no string "query" field.',
    });
  });

  it("converts raw JSON into form fields", () => {
    const result = convertBodyFor(
      "urlencoded",
      rawBody(JSON.stringify({ name: "Ada", active: true, tags: ["x"] })),
    );

    expect(result.ok).toBe(true);
    if (!result.ok || result.body.mode !== "urlencoded") return;
    expect(result.body.items.map(({ key, value }) => [key, value])).toEqual([
      ["name", "Ada"],
      ["active", "true"],
      ["tags", '["x"]'],
    ]);
  });

  it("converts a GraphQL body back to raw JSON", () => {
    const result = convertBodyFor("raw", {
      mode: "graphql",
      query: "query { a }",
      variables: '{"first": 10}',
    });

    expect(result).toEqual({
      ok: true,
      body: {
        mode: "raw",
        content: JSON.stringify(
          { query: "query { a }", variables: { first: 10 } },
          null,
          2,
        ),
        language: "json",
      },
    });
  });

  it("preserves placeholders when converting GraphQL back to raw", () => {
    const result = convertBodyFor("raw", {
      mode: "graphql",
      query: "query { a }",
      variables: '{"in": {{ids}}, "token": "{{token}}"}',
    });

    expect(result.ok).toBe(true);
    if (!result.ok || result.body.mode !== "raw") return;
    expect(result.body.content).toContain('"in": {{ids}}');
    expect(result.body.content).toContain('"token": "{{token}}"');
  });

  it("refuses to convert a GraphQL body whose variables are not JSON", () => {
    expect(
      convertBodyFor("raw", {
        mode: "graphql",
        query: "query { a }",
        variables: "{oops",
      }),
    ).toEqual({
      ok: false,
      reason: "The GraphQL variables are not valid JSON.",
    });
  });

  it("converts form fields into raw JSON", () => {
    const result = convertBodyFor("raw", {
      mode: "formdata",
      items: [makeKeyValue("name", "Ada")],
    });

    expect(result).toEqual({
      ok: true,
      body: {
        mode: "raw",
        content: JSON.stringify({ name: "Ada" }, null, 2),
        language: "json",
      },
    });
  });

  it("refuses to convert form fields with duplicate keys", () => {
    expect(
      convertBodyFor("raw", {
        mode: "formdata",
        items: [makeKeyValue("name", "Ada"), makeKeyValue("name", "Grace")],
      }),
    ).toEqual({
      ok: false,
      reason: 'The form has duplicate "name" fields.',
    });
  });

  it("switches between form modes without losing fields", () => {
    const result = convertBodyFor("urlencoded", {
      mode: "formdata",
      items: [makeKeyValue("name", "Ada")],
    });

    expect(result.ok).toBe(true);
    if (!result.ok || result.body.mode !== "urlencoded") return;
    expect(result.body.items).toHaveLength(1);
    expect(result.body.items[0]).toMatchObject({ key: "name", value: "Ada" });
  });

  it("refuses conversions that have no meaningful mapping", () => {
    expect(
      convertBodyFor("graphql", {
        mode: "formdata",
        items: [makeKeyValue("name", "Ada")],
      }),
    ).toEqual({
      ok: false,
      reason: "A form-data body cannot be converted to GraphQL.",
    });
  });

  it("preserves the body in previous when switching to none", () => {
    const original = rawBody('{"a":1}');
    expect(convertBodyFor("none", original)).toEqual({
      ok: true,
      body: { mode: "none", previous: original },
    });
  });

  it("restores the previous body when switching away from none", () => {
    const previous = rawBody('{"a":1}');
    expect(convertBodyFor("raw", { mode: "none", previous })).toEqual({
      ok: true,
      body: previous,
    });
  });

  it("converts the previous body when switching away from none to a different mode", () => {
    const previous = rawBody('{"name":"Ada"}');
    const result = convertBodyFor("urlencoded", { mode: "none", previous });
    expect(result.ok).toBe(true);
    if (!result.ok || result.body.mode !== "urlencoded") return;
    expect(result.body.items.map(({ key, value }) => [key, value])).toEqual([
      ["name", "Ada"],
    ]);
  });

  it("starts empty when switching away from none with no previous body", () => {
    expect(convertBodyFor("raw", { mode: "none" })).toEqual({
      ok: true,
      body: { mode: "raw", content: "", language: "json" },
    });
  });
});
