import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RedisServerInfo, StoredRedisConnection } from "../../../../../shared/types";

const apiMock = vi.hoisted(() => ({ testRedisConnection: vi.fn() }));
const addToast = vi.hoisted(() => vi.fn());

vi.mock("../../../api", () => ({
  api: apiMock,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));
vi.mock("../../../toasts", () => ({ addToast }));

import { RedisConnectionForm } from "../RedisConnectionForm";

function serverInfo(overrides: Partial<RedisServerInfo> = {}): RedisServerInfo {
  return {
    version: "7.2.0",
    mode: "standalone",
    role: "master",
    os: null,
    archBits: null,
    tcpPort: null,
    connectedClients: null,
    blockedClients: null,
    usedMemory: null,
    usedMemoryRss: null,
    maxmemory: null,
    maxmemoryPolicy: null,
    uptimeSeconds: null,
    instantaneousOpsPerSec: null,
    totalCommandsProcessed: null,
    keyspaceHits: null,
    keyspaceMisses: null,
    expiredKeys: null,
    evictedKeys: null,
    connectedSlaves: null,
    masterLinkStatus: null,
    usedCpuSys: null,
    usedCpuUser: null,
    databases: [],
    totalKeys: 0,
    ...overrides,
  };
}

function stored(
  overrides: Partial<StoredRedisConnection> = {},
): StoredRedisConnection {
  return {
    id: "c1",
    name: "Prod",
    topology: "standalone",
    host: "redis.example",
    port: 6380,
    db: 4,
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
    ...overrides,
  };
}

function setup(connection: StoredRedisConnection | null = null) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const utils = render(
    <RedisConnectionForm
      connection={connection}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { ...utils, onSave, onClose };
}

beforeEach(() => {
  apiMock.testRedisConnection.mockResolvedValue(serverInfo());
});

describe("RedisConnectionForm", () => {
  it("renders defaults for a new standalone connection", () => {
    setup(null);
    expect(
      screen.getByRole("heading", { name: "New Redis connection" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Topology")).toHaveValue("standalone");
    expect(screen.getByLabelText("Host")).toHaveValue("localhost");
    expect(screen.getByLabelText("Port")).toHaveValue(6379);
    expect(screen.getByLabelText("Database")).toHaveValue(0);
  });

  it("prefills an existing connection", () => {
    setup(stored());
    expect(
      screen.getByRole("heading", { name: "Edit Redis connection" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Prod");
    expect(screen.getByLabelText("Host")).toHaveValue("redis.example");
    expect(screen.getByLabelText("Port")).toHaveValue(6380);
  });

  it("swaps host/port for cluster node input when switching topology", () => {
    setup(null);
    fireEvent.change(screen.getByLabelText("Topology"), {
      target: { value: "cluster" },
    });
    expect(screen.queryByLabelText("Host")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Cluster nodes/)).toBeInTheDocument();
  });

  it("shows sentinel-specific fields", () => {
    setup(null);
    fireEvent.change(screen.getByLabelText("Topology"), {
      target: { value: "sentinel" },
    });
    expect(screen.getByLabelText(/Sentinel nodes/)).toBeInTheDocument();
    expect(screen.getByLabelText("Master name")).toBeInTheDocument();
    expect(screen.getByLabelText("Sentinel username (optional)")).toBeInTheDocument();
  });

  it("reveals TLS fields when encryption is enabled", () => {
    setup(null);
    expect(
      screen.queryByLabelText("Verify server certificate"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Encrypt connection"));
    expect(
      screen.getByLabelText("Verify server certificate"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("CA certificate (PEM, optional)"),
    ).toBeInTheDocument();
  });

  it("tests the connection and reports success", async () => {
    setup(null);
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "My Redis" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    await waitFor(() =>
      expect(apiMock.testRedisConnection).toHaveBeenCalledWith(
        expect.objectContaining({ name: "My Redis", topology: "standalone" }),
      ),
    );
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        "Connected · Redis 7.2.0 · standalone · master",
        "success",
      ),
    );
  });

  it("reports a failed connection test", async () => {
    apiMock.testRedisConnection.mockRejectedValueOnce(new Error("refused"));
    setup(null);
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith("Failed: refused", "error"),
    );
  });

  it("saves the draft", async () => {
    const { onSave } = setup(null);
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "New" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ name: "New", topology: "standalone" }),
      ),
    );
  });

  it("shows an error and stays open when saving fails", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("duplicate"));
    const onClose = vi.fn();
    render(
      <RedisConnectionForm connection={null} onSave={onSave} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("duplicate")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape and backdrop click", () => {
    const { onClose, container } = setup(null);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(container.querySelector(".modal-backdrop") as Element);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
