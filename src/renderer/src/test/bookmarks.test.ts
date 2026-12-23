import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  listBookmarks: vi.fn(),
  saveBookmarks: vi.fn(),
}));

vi.mock("../api", () => ({ api: apiMock }));

beforeEach(() => {
  localStorage.clear();
  apiMock.listBookmarks.mockReset().mockResolvedValue({});
  apiMock.saveBookmarks
    .mockReset()
    .mockImplementation(async (_key: string, names: string[]) => names);
});

/** Fresh module instance so the in-memory store starts empty in each test. */
async function loadBookmarksModule() {
  vi.resetModules();
  return import("../bookmarks");
}

describe("bookmarkStorageKey", () => {
  it("scopes bookmarks to the connection when one is active", async () => {
    const { bookmarkStorageKey } = await loadBookmarksModule();
    expect(bookmarkStorageKey("kafka.topics", "conn-1")).toBe(
      "bookmarks.kafka.topics.conn-1",
    );
  });

  it("falls back to a global key without a connection", async () => {
    const { bookmarkStorageKey } = await loadBookmarksModule();
    expect(bookmarkStorageKey("postman.collections")).toBe(
      "bookmarks.postman.collections",
    );
  });
});

describe("bookmarkedFirst", () => {
  it("keeps the original order when nothing is bookmarked", async () => {
    const { bookmarkedFirst } = await loadBookmarksModule();
    const items = [{ name: "b" }, { name: "a" }];
    expect(bookmarkedFirst(items, (item) => item.name, [])).toBe(items);
  });

  it("puts bookmarked items first while preserving relative order", async () => {
    const { bookmarkedFirst } = await loadBookmarksModule();
    const items = [{ name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }];
    const result = bookmarkedFirst(items, (item) => item.name, ["d", "b"]);
    expect(result.map((item) => item.name)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("useBookmarks", () => {
  it("loads stored bookmarks and persists toggles through the main store", async () => {
    apiMock.listBookmarks.mockResolvedValue({
      "bookmarks.test": ["orders"],
    });
    const { useBookmarks } = await loadBookmarksModule();

    const { result } = renderHook(() => useBookmarks("bookmarks.test"));
    await waitFor(() => expect(result.current.isBookmarked("orders")).toBe(true));

    act(() => result.current.toggleBookmark("products"));
    expect(result.current.isBookmarked("products")).toBe(true);
    expect(apiMock.saveBookmarks).toHaveBeenLastCalledWith("bookmarks.test", [
      "orders",
      "products",
    ]);

    act(() => result.current.toggleBookmark("orders"));
    expect(result.current.isBookmarked("orders")).toBe(false);
    expect(apiMock.saveBookmarks).toHaveBeenLastCalledWith("bookmarks.test", [
      "products",
    ]);
  });

  it("migrates bookmarks left in localStorage into the main store", async () => {
    localStorage.setItem(
      "bookmarks.kafka.topics.conn-1",
      JSON.stringify(["orders"]),
    );
    const { useBookmarks } = await loadBookmarksModule();

    const { result } = renderHook(() =>
      useBookmarks("bookmarks.kafka.topics.conn-1"),
    );
    await waitFor(() => expect(result.current.isBookmarked("orders")).toBe(true));

    expect(apiMock.saveBookmarks).toHaveBeenCalledWith(
      "bookmarks.kafka.topics.conn-1",
      ["orders"],
    );
    expect(localStorage.getItem("bookmarks.kafka.topics.conn-1")).toBeNull();
  });
});
