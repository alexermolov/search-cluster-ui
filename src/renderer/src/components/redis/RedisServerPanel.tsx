import type { RedisServerInfo } from "../../../../shared/types";
import { formatUptime, serverLabel } from "./utils";

export interface RedisServerPanelProps {
  server: RedisServerInfo | null;
  loadingServer: boolean;
}

interface Metric {
  label: string;
  value: string | number;
}

function buildMetrics(server: RedisServerInfo): Metric[] {
  return [
    {
      label: "Mode",
      value: `${server.mode}${server.role ? ` · ${server.role}` : ""}`,
    },
    { label: "Connected clients", value: server.connectedClients ?? "—" },
    { label: "Blocked clients", value: server.blockedClients ?? "—" },
    { label: "Used memory", value: serverLabel(server.usedMemory) },
    { label: "Memory RSS", value: serverLabel(server.usedMemoryRss) },
    { label: "Memory limit", value: serverLabel(server.maxmemory) },
    { label: "Maxmemory policy", value: server.maxmemoryPolicy ?? "—" },
    { label: "Uptime", value: formatUptime(server.uptimeSeconds) },
    { label: "Ops/sec", value: server.instantaneousOpsPerSec ?? "—" },
    {
      label: "Total commands",
      value: server.totalCommandsProcessed?.toLocaleString() ?? "—",
    },
    { label: "Expired keys", value: server.expiredKeys?.toLocaleString() ?? "—" },
    { label: "Evicted keys", value: server.evictedKeys?.toLocaleString() ?? "—" },
    { label: "Connected slaves", value: server.connectedSlaves ?? "—" },
    { label: "Master link", value: server.masterLinkStatus ?? "—" },
    { label: "CPU sys", value: server.usedCpuSys ?? "—" },
    { label: "CPU user", value: server.usedCpuUser ?? "—" },
    { label: "Total keys", value: server.totalKeys.toLocaleString() },
  ];
}

export function RedisServerPanel({
  server,
  loadingServer,
}: RedisServerPanelProps) {
  const metrics = server ? buildMetrics(server) : [];

  return (
    <section className="redis-server">
      <div className="redis-section-heading">
        <h2>Server info</h2>
        <span className="muted">
          {loadingServer ? "Refreshing…" : `Redis ${server?.version ?? "—"}`}
        </span>
      </div>
      {server && (
        <>
          <div className="redis-metrics">
            {metrics.map((metric) => (
              <article key={metric.label}>
                <span>{metric.label}</span>
                <strong>{metric.value}</strong>
              </article>
            ))}
          </div>
          <div className="redis-section-heading redis-db-heading">
            <h2>Databases</h2>
          </div>
          {server.databases.length ? (
            <div className="redis-database-list">
              {server.databases.map((database) => (
                <article key={database.name}>
                  <strong>{database.name}</strong>
                  <span>{database.keys.toLocaleString()} keys</span>
                  <span>{database.expires.toLocaleString()} expiring</span>
                </article>
              ))}
            </div>
          ) : (
            <div className="muted redis-no-databases">
              No populated databases reported.
            </div>
          )}
        </>
      )}
    </section>
  );
}
