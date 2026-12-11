import { describe, expect, it } from "vitest";
import { makeKeyValue } from "../../../../../shared/postman";
import {
  applyScriptVariables,
  duplicateVariableKeys,
  variablesToRecord,
} from "../workspaceHelpers";

describe("variablesToRecord", () => {
  it("trims keys and skips disabled or blank entries", () => {
    const record = variablesToRecord([
      makeKeyValue(" baseUrl ", "https://api"),
      makeKeyValue("disabled", "x", false),
      makeKeyValue("   ", "blank"),
    ]);

    expect(record).toEqual({ baseUrl: "https://api" });
  });
});

describe("applyScriptVariables", () => {
  it("updates only the keys the script changed", () => {
    const current = [makeKeyValue("baseUrl", "old"), makeKeyValue("token", "t1")];
    const before = { baseUrl: "old", token: "t1" };

    const next = applyScriptVariables(current, before, {
      baseUrl: "new",
      token: "t1",
    });

    expect(next.map(({ key, value }) => [key, value])).toEqual([
      ["baseUrl", "new"],
      ["token", "t1"],
    ]);
  });

  it("preserves concurrent user edits the script never saw", () => {
    // The script received `before` without `added`, but the user added it while
    // the request was in flight. It must survive the merge.
    const current = [
      makeKeyValue("baseUrl", "old"),
      makeKeyValue("addedWhileSending", "kept"),
    ];
    const before = { baseUrl: "old" };

    const next = applyScriptVariables(current, before, { baseUrl: "new" });

    expect(variablesToRecord(next)).toEqual({
      baseUrl: "new",
      addedWhileSending: "kept",
    });
  });

  it("adds keys the script set that did not exist before", () => {
    const current = [makeKeyValue("a", "1")];

    const next = applyScriptVariables(current, { a: "1" }, { a: "1", b: "2" });

    expect(variablesToRecord(next)).toEqual({ a: "1", b: "2" });
  });

  it("removes keys the script unset (present before, absent after)", () => {
    const current = [makeKeyValue("a", "1"), makeKeyValue("b", "2")];

    const next = applyScriptVariables(current, { a: "1", b: "2" }, { a: "1" });

    expect(variablesToRecord(next)).toEqual({ a: "1" });
  });

  it("does not mutate the input array", () => {
    const current = [makeKeyValue("a", "1")];
    const next = applyScriptVariables(current, { a: "1" }, { a: "2" });

    expect(current[0].value).toBe("1");
    expect(next[0].value).toBe("2");
  });
});

describe("duplicateVariableKeys", () => {
  it("reports enabled keys that appear more than once", () => {
    const items = [
      makeKeyValue("dup", "1"),
      makeKeyValue("dup", "2"),
      makeKeyValue("unique", "3"),
      makeKeyValue("dup", "4", false),
    ];

    expect(duplicateVariableKeys(items)).toEqual(new Set(["dup"]));
  });

  it("ignores blank and disabled keys", () => {
    expect(
      duplicateVariableKeys([
        makeKeyValue("  ", "1"),
        makeKeyValue("  ", "2"),
        makeKeyValue("x", "1", false),
        makeKeyValue("x", "2", false),
      ]),
    ).toEqual(new Set());
  });
});
