import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bookmarkStorageKey,
  bookmarkedFirst,
  useBookmarks,
} from "../bookmarks";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("bookmarkStorageKey", () => {
  it("scopes bookmarks to the connection when one is active", () => {
    expect(bookmarkStorageKey("kafka.topics", "conn-1")).toBe(
      "bookmarks.kafka.topics.conn-1",
    );
  });

  it("falls back to a global key without a connection", () => {
    expect(bookmarkStorageKey("postman.collections")).toBe(
      "bookmarks.postman.collections",
    );
  });
});

describe("bookmarkedFirst", () => {
  it("keeps the original order when nothing is bookmarked", () => {
    const items = [{ name: "b" }, { name: "a" }];
    expect(bookmarkedFirst(items, (item) => item.name, [])).toBe(items);
  });

  it("puts bookmarked items first while preserving relative order", () => {
    const items = [
      { name: "a" },
      { name: "b" },
      { name: "c" },
      { name: "d" },
    ];
    const result = bookmarkedFirst(items, (item) => item.name, ["d", "b"]);
    expect(result.map((item) => item.name)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("useBookmarks", () => {
  it("toggles names and persists them to localStorage", () => {
    const { result } = renderHook(() => useBookmarks("bookmarks.test"));

    expect(result.current.isBookmarked("orders")).toBe(false);

    act(() => result.current.toggleBookmark("orders"));
    expect(result.current.isBookmarked("orders")).toBe(true);
    expect(JSON.parse(localStorage.getItem("bookmarks.test") ?? "[]")).toEqual([
      "orders",
    ]);

    act(() => result.current.toggleBookmark("orders"));
    expect(result.current.isBookmarked("orders")).toBe(false);
  });
});
