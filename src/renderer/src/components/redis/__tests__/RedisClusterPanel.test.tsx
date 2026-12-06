import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { RedisClusterNodeInfo } from "../../../../../shared/types";
import { RedisClusterPanel } from "../RedisClusterPanel";

function node(
  overrides: Partial<RedisClusterNodeInfo> = {},
): RedisClusterNodeInfo {
  return {
    id: "abcdef0123456789",
    host: "10.0.0.1",
    port: 6379,
    flags: ["master"],
    role: "master",
    masterNodeId: null,
    slots: [
      [0, 5460],
      5461,
    ],
    lastPingSent: 0,
    lastPongRecv: 0,
    epoch: 1,
    linkState: "connected",
    ...overrides,
  };
}

describe("RedisClusterPanel", () => {
  it("shows a zero count and no list when there is no data", () => {
    render(<RedisClusterPanel clusterNodes={null} loadingCluster={false} />);
    expect(screen.getByText("0 nodes")).toBeInTheDocument();
    expect(screen.queryByText("10.0.0.1:6379")).not.toBeInTheDocument();
  });

  it("shows a refreshing label while loading", () => {
    render(<RedisClusterPanel clusterNodes={null} loadingCluster />);
    expect(screen.getByText("Refreshing…")).toBeInTheDocument();
  });

  it("renders node details, roles, links and slots", () => {
    render(
      <RedisClusterPanel
        clusterNodes={[node()]}
        loadingCluster={false}
      />,
    );
    expect(screen.getByText("1 nodes")).toBeInTheDocument();
    expect(screen.getByText("10.0.0.1:6379")).toBeInTheDocument();
    expect(screen.getByText("master")).toBeInTheDocument();
    expect(screen.getByText("connected")).toBeInTheDocument();
    expect(screen.getByText("abcdef0123456789")).toBeInTheDocument();
    expect(screen.getByText("0-5460")).toBeInTheDocument();
    expect(screen.getByText("5461")).toBeInTheDocument();
  });

  it("shortens the master node id when present", () => {
    render(
      <RedisClusterPanel
        clusterNodes={[node({ role: "slave", masterNodeId: "1234567890abcdef" })]}
        loadingCluster={false}
      />,
    );
    expect(screen.getByText(/master: 12345678…/)).toBeInTheDocument();
  });

  it("omits the master link and slot list when empty", () => {
    render(
      <RedisClusterPanel
        clusterNodes={[node({ masterNodeId: null, slots: [] })]}
        loadingCluster={false}
      />,
    );
    expect(screen.queryByText(/master:/)).not.toBeInTheDocument();
    expect(document.querySelector(".redis-cluster-slots")).not.toBeInTheDocument();
  });
});
