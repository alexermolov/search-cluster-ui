import { describe, expect, it } from "vitest";
import { formatGraphqlQuery } from "../graphqlFormat";

describe("formatGraphqlQuery", () => {
  it("expands a compact query onto indented lines", () => {
    expect(formatGraphqlQuery("query{user(id:1){name email}}")).toBe(
      [
        "query {",
        "  user(id: 1) {",
        "    name",
        "    email",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("formats the anonymous query shorthand", () => {
    expect(formatGraphqlQuery("{a b}")).toBe(["{", "  a", "  b", "}"].join("\n"));
  });

  it("is idempotent", () => {
    const once = formatGraphqlQuery("query{user(id:1){name email}}");
    expect(once).not.toBeNull();
    expect(formatGraphqlQuery(once as string)).toBe(once);
  });

  it("keeps aliases, arguments and directives", () => {
    expect(
      formatGraphqlQuery("query{u:user(id:1)@include(if:true){id}}"),
    ).toBe(
      [
        "query {",
        "  u: user(id: 1) @include(if: true) {",
        "    id",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("keeps {{variable}} placeholders as opaque values", () => {
    expect(
      formatGraphqlQuery("query{search(filter:{{filter}}first:10){id}}"),
    ).toBe(
      [
        "query {",
        "  search(filter: {{filter}}, first: 10) {",
        "    id",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("keeps compact input objects and lists inline", () => {
    expect(
      formatGraphqlQuery(
        'mutation{create(input:{name:"x",age:3}){id} ids(values:[1,2,3])}',
      ),
    ).toBe(
      [
        "mutation {",
        '  create(input: { name: "x", age: 3 }) {',
        "    id",
        "  }",
        "  ids(values: [1, 2, 3])",
        "}",
      ].join("\n"),
    );
  });

  it("breaks long argument lists onto separate lines", () => {
    expect(
      formatGraphqlQuery(
        'query{search(first:10,after:"some-very-long-cursor-value-that-pushes-past-the-limit"){id}}',
      ),
    ).toBe(
      [
        "query {",
        "  search(",
        "    first: 10",
        '    after: "some-very-long-cursor-value-that-pushes-past-the-limit"',
        "  ) {",
        "    id",
        "  }",
        "}",
      ].join("\n"),
    );
  });

  it("formats operations with variable definitions", () => {
    expect(
      formatGraphqlQuery(
        "query Search($term:String!,$limit:Int=25,$offset:Int=0,$sort:[String!]!,$filter:String){search}",
      ),
    ).toBe(
      [
        "query Search(",
        "  $term: String!",
        "  $limit: Int = 25",
        "  $offset: Int = 0",
        "  $sort: [String!]!",
        "  $filter: String",
        ") {",
        "  search",
        "}",
      ].join("\n"),
    );
  });

  it("formats fragments and separates definitions with a blank line", () => {
    expect(
      formatGraphqlQuery(
        "query A{a}fragment userFields on User{id name}mutation B{b}",
      ),
    ).toBe(
      [
        "query A {",
        "  a",
        "}",
        "",
        "fragment userFields on User {",
        "  id",
        "  name",
        "}",
        "",
        "mutation B {",
        "  b",
        "}",
      ].join("\n"),
    );
  });

  it("keeps comments on their own indented lines", () => {
    expect(
      formatGraphqlQuery("# top\nquery {\n# inner\na # after\nb\n}"),
    ).toBe(
      [
        "# top",
        "query {",
        "  # inner",
        "  a",
        "  # after",
        "  b",
        "}",
      ].join("\n"),
    );
  });

  it("leaves strings untouched", () => {
    expect(
      formatGraphqlQuery('query{f(s:"a { b }", t:"""raw\ntext""")}'),
    ).toBe(
      [
        "query {",
        '  f(s: "a { b }", t: """raw',
        'text""")',
        "}",
      ].join("\n"),
    );
  });

  it("returns null for text it cannot parse", () => {
    expect(formatGraphqlQuery("query {")).toBeNull();
    expect(formatGraphqlQuery("query { a( }")).toBeNull();
    expect(formatGraphqlQuery("not a graphql document")).toBeNull();
    expect(formatGraphqlQuery("query { a(b: %%) }")).toBeNull();
  });
});
