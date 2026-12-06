import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  RedisClusterNodeInfo,
  RedisKeyDetail,
  RedisKeyEntry,
  RedisServerInfo,
  StoredRedisConnection,
} from "../../../../../shared/types";

const apiMock = vi.hoisted(() => ({
  listRedisConnections: vi.fn(),
  saveRedisConnection: vi.fn(),
  deleteRedisConnection: vi.fn(),
  testRedisConnection: vi.fn(),
  scanRedisKeys: vi.fn(),
  getRedisKey: vi.fn(),
  saveRedisKey: vi.fn(),
  deleteRedisKey: vi.fn(),
  runRedisCommand: vi.fn(),
  fetchRedisServerInfo: vi.fn(),
  selectRedisDb: vi.fn(),
  setRedisKeyTtl: vi.fn(),
  renameRedisKey: vi.fn(),
  fetchRedisClusterNodes: vi.fn(),
  exportRedisConnections: vi.fn(),
  importRedisConnections: vi.fn(),
}));
const addToast = vi.hoisted(() => vi.fn());

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));
vi.mock("../../../toasts", () => ({ addToast }));

import { useApp } from "../../../store";
import { RedisWorkspace } from "../RedisWorkspace";

const standalone: StoredRedisConnection = {
  id: "a",
  name: "Alpha",
  topology: "standalone",
  host: "localhost",
  port: 6379,
  db: 0,
  nodes: "localhost:6379",
  masterName: "mymaster",
  username: "",
  password: "",
  sentinelUsername: "",
  sentinelPassword: "",
  tls: { enabled: false, rejectUnauthorized: true, ca: "", cert: "", key: "" },
  timeoutMs: 10_000,
  separator: ":",
  createdAt: 0,
  updatedAt: 0,
};

const cluster: StoredRedisConnection = {
  ...standalone,
  id: "b",
  name: "Beta",
  topology: "cluster",
  db: 0,
};

const entries: RedisKeyEntry[] = [
  { key: "user:1", type: "string", ttlMs: -1 },
  { key: "user:2", type: "hash", ttlMs: 60_000 },
];

function keyDetail(key: string): RedisKeyDetail {
  return { key, type: "string", ttlMs: -1, value: "hello", truncated: false };
}

const serverInfo: RedisServerInfo = {
  version: "7.2.0",
  mode: "standalone",
  role: "master",
  os: "Linux",
  archBits: 64,
  tcpPort: 6379,
  connectedClients: 1,
  blockedClients: 0,
  usedMemory: "1.0M",
  usedMemoryRss: "2.0M",
  maxmemory: "0",
  maxmemoryPolicy: "noeviction",
  uptimeSeconds: 60,
  instantaneousOpsPerSec: 1,
  totalCommandsProcessed: 10,
  keyspaceHits: 1,
  keyspaceMisses: 0,
  expiredKeys: 0,
  evictedKeys: 0,
  connectedSlaves: 0,
  masterLinkStatus: null,
  usedCpuSys: 0,
  usedCpuUser: 0,
  databases: [],
  totalKeys: 2,
};

const clusterNode: RedisClusterNodeInfo = {
  id: "node-1",
  host: "10.0.0.1",
  port: 6379,
  flags: ["master"],
  role: "master",
  masterNodeId: null,
  slots: [[0, 100]],
  lastPingSent: 0,
  lastPongRecv: 0,
  epoch: 1,
  linkState: "connected",
};

beforeEach(() => {
  localStorage.clear();
  useApp.setState({ theme: "dark" });
  for (const fn of Object.values(apiMock)) fn.mockReset();
  addToast.mockReset();

  apiMock.listRedisConnections.mockResolvedValue([standalone]);
  apiMock.scanRedisKeys.mockResolvedValue({ cursor: "", keys: entries });
  apiMock.fetchRedisServerInfo.mockResolvedValue(serverInfo);
  apiMock.selectRedisDb.mockResolvedValue(undefined);
  apiMock.getRedisKey.mockImplementation((_id: string, key: string) =>
    Promise.resolve(keyDetail(key)),
  );
  apiMock.runRedisCommand.mockResolvedValue("PONG");
  apiMock.fetchRedisClusterNodes.mockResolvedValue([clusterNode]);
  apiMock.deleteRedisKey.mockResolvedValue(undefined);
  apiMock.saveRedisKey.mockResolvedValue(undefined);
  apiMock.setRedisKeyTtl.mockResolvedValue(undefined);
  apiMock.renameRedisKey.mockResolvedValue(undefined);
  apiMock.exportRedisConnections.mockResolvedValue(null);
  apiMock.importRedisConnections.mockResolvedValue([]);
});

function renderWorkspace() {
  const onClose = vi.fn();
  const utils = render(<RedisWorkspace onClose={onClose} />);
  return { ...utils, onClose };
}

async function waitForInitialLoad() {
  await screen.findByRole("heading", { name: "Alpha" });
  await screen.findByText("user");
}

async function selectUserKey() {
  fireEvent.click(screen.getByText("user"));
  const leaf = await screen.findByText("1");
  fireEvent.click(leaf);
  await screen.findByRole("heading", { name: "user:1" });
}

describe("RedisWorkspace", () => {
  it("loads the last/first connection, its keys and server info", async () => {
    renderWorkspace();
    await waitForInitialLoad();

    expect(apiMock.scanRedisKeys).toHaveBeenCalledWith("a", {
      pattern: "*",
      cursor: "",
      count: 200,
    });
    expect(apiMock.selectRedisDb).toHaveBeenCalledWith("a", 0);
    expect(apiMock.fetchRedisServerInfo).toHaveBeenCalledWith("a");
  });

  it("shows an empty state when no connections exist", async () => {
    apiMock.listRedisConnections.mockResolvedValue([]);
    renderWorkspace();
    expect(
      await screen.findByText("No Redis connection selected"),
    ).toBeInTheDocument();
  });

  it("surfaces a connection listing error", async () => {
    apiMock.listRedisConnections.mockRejectedValue(new Error("boom"));
    renderWorkspace();
    expect(await screen.findByText("boom")).toBeInTheDocument();
  });

  it("wraps bare patterns with wildcards when searching", async () => {
    renderWorkspace();
    await waitForInitialLoad();

    const search = screen.getByPlaceholderText("Filter keys or pattern…");
    fireEvent.change(search, { target: { value: "user" } });
    fireEvent.submit(search.closest("form") as HTMLFormElement);

    await waitFor(() =>
      expect(apiMock.scanRedisKeys).toHaveBeenCalledWith(
        "a",
        expect.objectContaining({ pattern: "*user*" }),
      ),
    );
  });

  it("runs a command from the console tab", async () => {
    renderWorkspace();
    await waitForInitialLoad();

    fireEvent.click(screen.getByRole("button", { name: "Console" }));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "PING" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() =>
      expect(apiMock.runRedisCommand).toHaveBeenCalledWith("a", "PING"),
    );
    expect(await screen.findByText(/"PONG"/)).toBeInTheDocument();
  });

  it("shows server info on the server tab", async () => {
    renderWorkspace();
    await waitForInitialLoad();

    fireEvent.click(screen.getByRole("button", { name: "Server info" }));
    expect(await screen.findByText("Redis 7.2.0")).toBeInTheDocument();
  });

  it("does not show the cluster tab for standalone connections", async () => {
    renderWorkspace();
    await waitForInitialLoad();
    expect(
      screen.queryByRole("button", { name: "Cluster" }),
    ).not.toBeInTheDocument();
  });

  it("loads cluster nodes for a cluster connection", async () => {
    apiMock.listRedisConnections.mockResolvedValue([cluster]);
    renderWorkspace();
    await screen.findByRole("heading", { name: "Beta" });

    // Cluster has a single implicit database, so no SELECT is issued.
    expect(apiMock.selectRedisDb).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cluster" }));
    expect(await screen.findByText("10.0.0.1:6379")).toBeInTheDocument();
    expect(apiMock.fetchRedisClusterNodes).toHaveBeenCalledWith("b");
  });

  it("selects a key and shows its detail", async () => {
    renderWorkspace();
    await waitForInitialLoad();
    await selectUserKey();
    expect(apiMock.getRedisKey).toHaveBeenCalledWith("a", "user:1");
  });

  it("refreshes keys with the Ctrl+R shortcut", async () => {
    renderWorkspace();
    await waitForInitialLoad();
    const callsBefore = apiMock.scanRedisKeys.mock.calls.length;

    fireEvent.keyDown(window, { key: "r", ctrlKey: true });

    await waitFor(() =>
      expect(apiMock.scanRedisKeys.mock.calls.length).toBeGreaterThan(
        callsBefore,
      ),
    );
  });

  it("deletes a key after confirmation", async () => {
    const { container } = renderWorkspace();
    await waitForInitialLoad();
    await selectUserKey();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = container.querySelector(".confirm-modal") as HTMLElement;
    expect(
      within(dialog).getByText('Delete Redis key "user:1"?'),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(apiMock.deleteRedisKey).toHaveBeenCalledWith("a", "user:1"),
    );
  });

  it("updates the ttl of the selected key", async () => {
    const { container } = renderWorkspace();
    await waitForInitialLoad();
    await selectUserKey();

    fireEvent.click(screen.getByRole("button", { name: "Set TTL" }));
    const modal = container.querySelector(".modal") as HTMLElement;
    fireEvent.click(within(modal).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(apiMock.setRedisKeyTtl).toHaveBeenCalledWith("a", "user:1", -1),
    );
    expect(addToast).toHaveBeenCalledWith("TTL updated", "success");
  });

  it("renames the selected key", async () => {
    const { container } = renderWorkspace();
    await waitForInitialLoad();
    await selectUserKey();

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const modal = container.querySelector(".modal") as HTMLElement;
    fireEvent.change(within(modal).getByLabelText("New name"), {
      target: { value: "user:9" },
    });
    fireEvent.click(within(modal).getByRole("button", { name: "Rename" }));

    await waitFor(() =>
      expect(apiMock.renameRedisKey).toHaveBeenCalledWith(
        "a",
        "user:1",
        "user:9",
      ),
    );
    expect(addToast).toHaveBeenCalledWith("Key renamed", "success");
  });

  it("creates a new key from the editor", async () => {
    renderWorkspace();
    await waitForInitialLoad();

    fireEvent.click(screen.getByRole("button", { name: "+ Create key" }));
    fireEvent.change(await screen.findByLabelText("Key"), {
      target: { value: "brand:new" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    await waitFor(() =>
      expect(apiMock.saveRedisKey).toHaveBeenCalledWith("a", {
        key: "brand:new",
        type: "string",
        value: "",
        ttlMs: -1,
      }),
    );
  });

  it("reports scan failures through the error banner", async () => {
    apiMock.scanRedisKeys.mockRejectedValue(new Error("SCAN failed"));
    renderWorkspace();
    expect(await screen.findByText("SCAN failed")).toBeInTheDocument();
  });
});
