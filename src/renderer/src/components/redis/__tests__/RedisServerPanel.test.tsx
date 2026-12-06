import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { RedisServerInfo } from "../../../../../shared/types";
import { RedisServerPanel } from "../RedisServerPanel";

function server(overrides: Partial<RedisServerInfo> = {}): RedisServerInfo {
  return {
    version: "7.2.0",
    mode: "standalone",
    role: "master",
    os: "Linux",
    archBits: 64,
    tcpPort: 6379,
    connectedClients: 3,
    blockedClients: 0,
    usedMemory: "1.20M",
    usedMemoryRss: null,
    maxmemory: "0",
    maxmemoryPolicy: "noeviction",
    uptimeSeconds: 90061,
    instantaneousOpsPerSec: 12,
    totalCommandsProcessed: 12345,
    keyspaceHits: 1,
    keyspaceMisses: 0,
    expiredKeys: 2,
    evictedKeys: 0,
    connectedSlaves: 1,
    masterLinkStatus: "up",
    usedCpuSys: 0.1,
    usedCpuUser: 0.2,
    databases: [{ name: "db0", keys: 1500, expires: 3 }],
    totalKeys: 1500,
    ...overrides,
  };
}

describe("RedisServerPanel", () => {
  it("shows the version and no metrics when there is no data", () => {
    render(<RedisServerPanel server={null} loadingServer={false} />);
    expect(screen.getByText("Redis —")).toBeInTheDocument();
    expect(screen.queryByText("Total keys")).not.toBeInTheDocument();
  });

  it("shows a refreshing label while loading", () => {
    render(<RedisServerPanel server={null} loadingServer />);
    expect(screen.getByText("Refreshing…")).toBeInTheDocument();
  });

  it("renders the core metrics", () => {
    render(<RedisServerPanel server={server()} loadingServer={false} />);
    expect(screen.getByText("standalone · master")).toBeInTheDocument();
    expect(screen.getByText("1d 1h 1m")).toBeInTheDocument();
    expect(screen.getByText("12,345")).toBeInTheDocument();
    // total keys uses toLocaleString
    expect(screen.getAllByText("1,500")[0]).toBeInTheDocument();
  });

  it("falls back to a dash for missing values", () => {
    render(
      <RedisServerPanel
        server={server({ usedMemoryRss: null, blockedClients: null })}
        loadingServer={false}
      />,
    );
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("lists populated databases", () => {
    render(<RedisServerPanel server={server()} loadingServer={false} />);
    expect(screen.getByText("db0")).toBeInTheDocument();
    expect(screen.getByText("1,500 keys")).toBeInTheDocument();
    expect(screen.getByText("3 expiring")).toBeInTheDocument();
  });

  it("shows a message when no databases are populated", () => {
    render(
      <RedisServerPanel
        server={server({ databases: [] })}
        loadingServer={false}
      />,
    );
    expect(
      screen.getByText("No populated databases reported."),
    ).toBeInTheDocument();
  });
});
