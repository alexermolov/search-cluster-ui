import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLocalStorageState } from "../../../useLocalStorageState";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("useLocalStorageState", () => {
  it("uses the fallback when the key is missing", () => {
    const { result } = renderHook(() => useLocalStorageState("missing", 42));
    expect(result.current[0]).toBe(42);
  });

  it("reads and parses an existing JSON value", () => {
    localStorage.setItem("items", JSON.stringify(["a", "b"]));
    const { result } = renderHook(() =>
      useLocalStorageState<string[]>("items", []),
    );
    expect(result.current[0]).toEqual(["a", "b"]);
  });

  it("persists updates as JSON by default", () => {
    const { result } = renderHook(() =>
      useLocalStorageState<number[]>("numbers", []),
    );
    act(() => result.current[1]([1, 2, 3]));
    expect(JSON.parse(localStorage.getItem("numbers") ?? "null")).toEqual([
      1, 2, 3,
    ]);
  });

  it("supports custom parse/serialize for raw strings", () => {
    localStorage.setItem("kind", "avro");
    const identity = (value: string): string => value;
    const { result } = renderHook(() =>
      useLocalStorageState<string>("kind", "thrift", {
        parse: identity,
        serialize: identity,
      }),
    );
    expect(result.current[0]).toBe("avro");
    act(() => result.current[1]("protobuf"));
    expect(localStorage.getItem("kind")).toBe("protobuf");
  });

  it("falls back safely when the stored value is corrupt", () => {
    localStorage.setItem("broken", "{not json");
    const { result } = renderHook(() =>
      useLocalStorageState("broken", "fallback"),
    );
    expect(result.current[0]).toBe("fallback");
  });
});
