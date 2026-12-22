import { describe, expect, it } from "vitest";
import {
  createPostmanDataset,
  datasetFromText,
  datasetRowAsVariables,
  datasetToCsv,
  datasetToJson,
  isPostmanDataset,
  normalizeDatasets,
  normalizeDataset,
  parseCsv,
  parseJsonTable,
} from "../../../../../shared/postmanDatasets";

describe("parseCsv", () => {
  it("parses a simple CSV with a header row", () => {
    const result = parseCsv("userId,name\n1,Ada\n2,Grace");
    expect(result.columns).toEqual(["userId", "name"]);
    expect(result.rows).toEqual([
      ["1", "Ada"],
      ["2", "Grace"],
    ]);
  });

  it("handles quoted cells with commas, quotes and newlines", () => {
    const csv = 'name,note\n"Ada, L.","said ""hi"""\n"Grace","line1\nline2"';
    const result = parseCsv(csv);
    expect(result.rows).toEqual([
      ["Ada, L.", 'said "hi"'],
      ["Grace", "line1\nline2"],
    ]);
  });

  it("accepts CRLF line endings and drops trailing empty rows", () => {
    const result = parseCsv("a,b\r\n1,2\r\n\r\n");
    expect(result.columns).toEqual(["a", "b"]);
    expect(result.rows).toEqual([["1", "2"]]);
  });

  it("strips a BOM from Excel-style exports", () => {
    const result = parseCsv("\uFEFFa,b\n1,2");
    expect(result.columns).toEqual(["a", "b"]);
  });

  it("pads short rows and trims extra cells to the header width", () => {
    const result = parseCsv("a,b,c\n1\n1,2,3,4");
    expect(result.rows).toEqual([
      ["1", "", ""],
      ["1", "2", "3"],
    ]);
  });

  it("fills empty and duplicate header names with unique ones", () => {
    const result = parseCsv("id,,id\n1,2,3");
    expect(result.columns).toEqual(["id", "column2", "id_2"]);
  });

  it("returns empty data for a blank document", () => {
    expect(parseCsv("")).toEqual({ columns: [], rows: [] });
    expect(parseCsv("\n\n")).toEqual({ columns: [], rows: [] });
  });
});

describe("parseJsonTable", () => {
  it("parses an array of objects with the union of keys", () => {
    const result = parseJsonTable(
      '[{"userId": 1, "name": "Ada"}, {"userId": 2, "admin": true}]',
    );
    expect(result.columns).toEqual(["userId", "name", "admin"]);
    expect(result.rows).toEqual([
      ["1", "Ada", ""],
      ["2", "", "true"],
    ]);
  });

  it("maps the same key in different objects to one column", () => {
    const result = parseJsonTable('[{"a": 1}, {"a": 2}, {"b": 3}]');
    expect(result.columns).toEqual(["a", "b"]);
    expect(result.rows).toEqual([
      ["1", ""],
      ["2", ""],
      ["", "3"],
    ]);
  });

  it("parses an array of arrays into generated column names", () => {
    const result = parseJsonTable("[[1, \"x\"], [2]]");
    expect(result.columns).toEqual(["column1", "column2"]);
    expect(result.rows).toEqual([
      ["1", "x"],
      ["2", ""],
    ]);
  });

  it("stringifies null, numbers and nested objects", () => {
    const result = parseJsonTable('[{"a": null, "b": {"c": 1}, "d": 3.5}]');
    expect(result.rows).toEqual([['', '{"c":1}', "3.5"]]);
  });

  it("rejects non-array or mixed JSON", () => {
    expect(() => parseJsonTable('{"a": 1}')).toThrow(/array/);
    expect(() => parseJsonTable('[{"a": 1}, [2]]')).toThrow(/array/);
    expect(() => parseJsonTable("not json")).toThrow(/Invalid JSON/);
  });
});

describe("datasetFromText", () => {
  it("auto-detects JSON input", () => {
    const dataset = datasetFromText("Users", '[{"userId": "1"}]');
    expect(dataset.name).toBe("Users");
    expect(dataset.columns).toEqual(["userId"]);
    expect(dataset.rows).toEqual([["1"]]);
  });

  it("auto-detects CSV input", () => {
    const dataset = datasetFromText("Users", "userId\n1");
    expect(dataset.columns).toEqual(["userId"]);
    expect(dataset.rows).toEqual([["1"]]);
  });
});

describe("datasetToCsv / datasetToJson", () => {
  it("round-trips values with special characters", () => {
    const dataset = createPostmanDataset("d", {
      columns: ["name", "note"],
      rows: [["Ada", 'a,b "c"\nd']],
    });
    const csv = datasetToCsv(dataset);
    expect(csv).toBe('name,note\nAda,"a,b ""c""\nd"');
    const parsed = parseCsv(csv);
    expect(parsed.rows).toEqual(dataset.rows);
  });

  it("serializes rows as an array of objects", () => {
    const dataset = createPostmanDataset("d", {
      columns: ["userId", "name"],
      rows: [
        ["1", "Ada"],
        ["2", "Grace"],
      ],
    });
    expect(JSON.parse(datasetToJson(dataset))).toEqual([
      { userId: "1", name: "Ada" },
      { userId: "2", name: "Grace" },
    ]);
  });
});

describe("datasetRowAsVariables", () => {
  it("maps a row to keyed variables aligned with columns", () => {
    const dataset = createPostmanDataset("d", {
      columns: ["userId", "name"],
      rows: [["7", "Ada"]],
    });
    const variables = datasetRowAsVariables(dataset, 0);
    expect(variables.map((item) => [item.key, item.value])).toEqual([
      ["userId", "7"],
      ["name", "Ada"],
    ]);
    expect(variables.every((item) => item.enabled)).toBe(true);
  });

  it("returns empty for out-of-range rows", () => {
    const dataset = createPostmanDataset("d", {
      columns: ["userId"],
      rows: [["1"]],
    });
    expect(datasetRowAsVariables(dataset, 5)).toEqual([]);
  });
});

describe("normalizeDataset / normalizeDatasets", () => {
  it("keeps well-formed datasets and pads ragged rows", () => {
    const normalized = normalizeDataset({
      id: "d1",
      name: "d",
      columns: ["a", "b"],
      rows: [["1"], ["1", "2", "3"]],
      createdAt: 1,
      updatedAt: 2,
    });
    expect(normalized).not.toBeNull();
    expect(normalized?.rows).toEqual([
      ["1", ""],
      ["1", "2"],
    ]);
  });

  it("drops malformed entries", () => {
    expect(normalizeDatasets(["nope", null, 5])).toEqual([]);
    expect(isPostmanDataset({ id: "a" })).toBe(false);
  });

  it("fills empty column names and dedupes them", () => {
    const normalized = normalizeDataset({
      id: "d1",
      name: "d",
      columns: ["", "x", "x"],
      rows: [["1", "2", "3"]],
    });
    expect(normalized?.columns).toEqual(["column1", "x", "x_2"]);
  });
});
