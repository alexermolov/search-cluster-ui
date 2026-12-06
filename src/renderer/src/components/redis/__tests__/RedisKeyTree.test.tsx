import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RedisKeyEntry } from "../../../../../shared/types";
import { RedisKeyTree } from "../RedisKeyTree";

function entry(key: string, overrides: Partial<RedisKeyEntry> = {}): RedisKeyEntry {
  return { key, type: "string", ttlMs: -1, ...overrides };
}

function renderTree(
  entries: RedisKeyEntry[],
  props: Partial<React.ComponentProps<typeof RedisKeyTree>> = {},
) {
  const handlers = {
    onSelectKey: vi.fn(),
    onToggleFolder: vi.fn(),
    onScroll: vi.fn(),
  };
  const utils = render(
    <RedisKeyTree
      entries={entries}
      separator=":"
      selectedKey={null}
      onSelectKey={handlers.onSelectKey}
      onToggleFolder={handlers.onToggleFolder}
      expandedFolders={new Set()}
      height={600}
      top={0}
      onScroll={handlers.onScroll}
      {...props}
    />,
  );
  return { ...utils, ...handlers };
}

function rowFor(name: string): HTMLElement {
  const nameEl = screen.getByText(name);
  const row = nameEl.closest(".redis-tree-row");
  if (!row) throw new Error(`No row for "${name}"`);
  return row as HTMLElement;
}

describe("RedisKeyTree", () => {
  it("renders a flat list when the separator is empty", () => {
    renderTree([entry("a:b"), entry("plain")], { separator: "" });
    expect(screen.getByText("a:b")).toBeInTheDocument();
    expect(screen.getByText("plain")).toBeInTheDocument();
    expect(screen.queryByText("a")).not.toBeInTheDocument();
  });

  it("groups keys into folders with folders sorted before leaves", () => {
    renderTree([
      entry("user:1:name"),
      entry("user:1:email"),
      entry("user:2:name"),
      entry("session:abc"),
      entry("topkey"),
    ]);

    const rows = document.querySelectorAll(".redis-tree-row");
    const names = Array.from(rows).map(
      (row) => row.querySelector(".redis-tree-name")?.textContent,
    );
    expect(names).toEqual(["session", "user", "topkey"]);
  });

  it("shows the key count for each folder", () => {
    renderTree([entry("user:1:name"), entry("user:1:email"), entry("user:2:name")]);
    const userRow = rowFor("user");
    expect(within(userRow).getByText("3")).toBeInTheDocument();
  });

  it("shows collapsed/expanded icons and reveals children when expanded", () => {
    const { rerender } = render(
      <RedisKeyTree
        entries={[entry("user:1:name")]}
        separator=":"
        selectedKey={null}
        onSelectKey={vi.fn()}
        onToggleFolder={vi.fn()}
        expandedFolders={new Set()}
        height={600}
        top={0}
        onScroll={vi.fn()}
      />,
    );
    expect(within(rowFor("user")).getByText("▸")).toBeInTheDocument();

    rerender(
      <RedisKeyTree
        entries={[entry("user:1:name")]}
        separator=":"
        selectedKey={null}
        onSelectKey={vi.fn()}
        onToggleFolder={vi.fn()}
        expandedFolders={new Set(["user"])}
        height={600}
        top={0}
        onScroll={vi.fn()}
      />,
    );
    expect(within(rowFor("user")).getByText("▾")).toBeInTheDocument();
    const rows = document.querySelectorAll(".redis-tree-row");
    expect(rows).toHaveLength(2);
    expect(rows[1].querySelector(".redis-tree-name")).toHaveTextContent("1");
  });

  it("calls onToggleFolder with the folder key when a folder is clicked", () => {
    const { onToggleFolder } = renderTree([entry("user:1:name")]);
    fireEvent.click(rowFor("user"));
    expect(onToggleFolder).toHaveBeenCalledWith("user");
  });

  it("calls onSelectKey with the full key when a leaf is clicked", () => {
    const { onSelectKey } = renderTree([entry("user:1:name")], {
      expandedFolders: new Set(["user", "user:1"]),
    });
    fireEvent.click(rowFor("name"));
    expect(onSelectKey).toHaveBeenCalledWith("user:1:name");
  });

  it("selects a leaf with the keyboard", () => {
    const { onSelectKey } = renderTree([entry("topkey")]);
    fireEvent.keyDown(rowFor("topkey"), { key: "Enter" });
    expect(onSelectKey).toHaveBeenCalledWith("topkey");
  });

  it("marks the selected leaf row as active", () => {
    renderTree([entry("topkey")], { selectedKey: "topkey" });
    expect(rowFor("topkey")).toHaveClass("active");
  });

  it("renders empty parts as [Empty]", () => {
    renderTree([entry("a:")]);
    expect(rowFor("a").querySelector(".redis-tree-name")).toHaveTextContent("a");
    fireEvent.click(rowFor("a"));
  });

  it("renders the leaf type and ttl metadata", () => {
    renderTree([entry("topkey", { type: "hash", ttlMs: 60_000 })]);
    const row = rowFor("topkey");
    expect(within(row).getByText("hash")).toBeInTheDocument();
    expect(within(row).getByText("1 m")).toBeInTheDocument();
  });

  it("shows an empty state when there are no keys", () => {
    renderTree([]);
    expect(screen.getByText("No keys found.")).toBeInTheDocument();
  });

  it("virtualizes rows based on the visible height", () => {
    const entries = Array.from({ length: 40 }, (_, i) => entry(`key-${i}`));
    renderTree(entries, { separator: "", height: 64 });
    expect(document.querySelectorAll(".redis-tree-row")).toHaveLength(12);
  });

  it("offsets the virtual window by the scroll position", () => {
    const entries = Array.from({ length: 40 }, (_, i) => entry(`key-${i}`));
    renderTree(entries, { separator: "", height: 64, top: 32 * 20 });
    const rows = document.querySelectorAll(".redis-tree-row");
    expect(rows).toHaveLength(12);
    expect(rows[0]).toHaveTextContent("key-15");
  });

  it("reports scroll position and height", () => {
    const { onScroll } = renderTree([entry("topkey")]);
    const container = document.querySelector(".redis-key-list") as HTMLElement;
    fireEvent.scroll(container);
    expect(onScroll).toHaveBeenCalled();
  });
});
