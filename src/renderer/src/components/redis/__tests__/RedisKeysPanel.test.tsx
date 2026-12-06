import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RedisKeyDetail, RedisKeyEntry } from "../../../../../shared/types";
import { REDIS_MAX_LOADED_KEYS } from "../constants";
import { RedisKeysPanel } from "../RedisKeysPanel";

function entry(key: string): RedisKeyEntry {
  return { key, type: "string", ttlMs: -1 };
}

function detail(overrides: Partial<RedisKeyDetail> = {}): RedisKeyDetail {
  return {
    key: "user:1",
    type: "string",
    ttlMs: -1,
    value: "hello",
    truncated: false,
    ...overrides,
  };
}

type Props = React.ComponentProps<typeof RedisKeysPanel>;

function setup(overrides: Partial<Props> = {}) {
  const props: Props = {
    keys: [entry("a"), entry("b")],
    separator: ":",
    selectedKey: null,
    loadingKeys: false,
    loadingDetail: false,
    keyPattern: "",
    onChangePattern: vi.fn(),
    onSearch: vi.fn(),
    cursor: "",
    expandedFolders: new Set(),
    onToggleFolder: vi.fn(),
    treeTop: 0,
    treeHeight: 600,
    onTreeScroll: vi.fn(),
    onSelectKey: vi.fn(),
    onLoadMore: vi.fn(),
    onCreateKey: vi.fn(),
    onEditKey: vi.fn(),
    onDeleteKey: vi.fn(),
    onOpenTtl: vi.fn(),
    onOpenRename: vi.fn(),
    ...overrides,
  };
  const utils = render(<RedisKeysPanel {...props} />);
  return { ...utils, props };
}

describe("RedisKeysPanel", () => {
  it("shows the number of loaded keys", () => {
    setup({ keys: [entry("a"), entry("b"), entry("c")] });
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("reports pattern edits and searches", () => {
    const { props } = setup({ keyPattern: "" });
    const search = screen.getByPlaceholderText("Filter keys or pattern…");
    fireEvent.change(search, { target: { value: "user:*" } });
    expect(props.onChangePattern).toHaveBeenCalledWith("user:*");

    fireEvent.submit(search.closest("form") as HTMLFormElement);
    expect(props.onSearch).toHaveBeenCalled();
  });

  it("disables Search while keys are loading", () => {
    setup({ loadingKeys: true });
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
  });

  it("disables Load more at the end of the scan", () => {
    setup({ cursor: "" });
    const button = screen.getByRole("button", { name: "End of key scan" });
    expect(button).toBeDisabled();
  });

  it("offers Load more while the scan is incomplete", () => {
    const { props } = setup({ cursor: "42" });
    expect(screen.getByText(/Scan incomplete/)).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Load more" });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(props.onLoadMore).toHaveBeenCalled();
  });

  it("shows the load limit message once the cap is reached", () => {
    setup({
      keys: Array.from({ length: REDIS_MAX_LOADED_KEYS }, (_, i) => entry(`k${i}`)),
      cursor: "42",
    });
    expect(screen.getByText(/Showing the first 5,000 keys/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load more" })).toBeDisabled();
  });

  it("shows the empty detail placeholder", () => {
    setup({ selectedKey: null });
    expect(screen.getByText("Select a key")).toBeInTheDocument();
  });

  it("shows a loading placeholder while fetching a key", () => {
    setup({ selectedKey: null, loadingDetail: true });
    expect(screen.getByText("Loading key…")).toBeInTheDocument();
  });

  it("renders the selected key with its actions", () => {
    const selected = detail({ key: "user:1", type: "string", ttlMs: 60_000 });
    const { props } = setup({ selectedKey: selected });
    expect(screen.getByRole("heading", { name: "user:1" })).toBeInTheDocument();
    expect(screen.getByText("string · 1 m")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(props.onEditKey).toHaveBeenCalledWith(selected);

    fireEvent.click(screen.getByRole("button", { name: "Set TTL" }));
    expect(props.onOpenTtl).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(props.onOpenRename).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(props.onDeleteKey).toHaveBeenCalledWith("user:1");
  });

  it("hides Edit for stream keys", () => {
    setup({ selectedKey: detail({ type: "stream" }) });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("hides Edit and explains truncation for truncated collections", () => {
    setup({ selectedKey: detail({ truncated: true, type: "list" }) });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.getByText(/Only the first 1,000 collection values/)).toBeInTheDocument();
  });

  it("explains truncation for streams", () => {
    setup({ selectedKey: detail({ truncated: true, type: "stream" }) });
    expect(
      screen.getByText("Only the first 100 stream entries are shown."),
    ).toBeInTheDocument();
  });

  it("creates a key from the panel", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("button", { name: "+ Create key" }));
    expect(props.onCreateKey).toHaveBeenCalled();
  });

  it("renders the empty key tree", () => {
    setup({ keys: [] });
    expect(screen.getByText("No keys found.")).toBeInTheDocument();
  });
});
