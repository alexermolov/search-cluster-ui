import type { RedisServerInfo } from "../../../../shared/types";
import { formatUptime, serverLabel } from "./utils";

export interface RedisServerPanelProps {
  server: RedisServerInfo | null;
  loadingServer: boolean;
}

export function RedisServerPanel({
  server,
  loadingServer,
}: RedisServerPanelProps) {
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
            <article>
              <span>Mode</span>
              <strong>
                {server.mode}
                {server.role ? ` · ${server.role}` : ""}
              </strong>
            </article>
            <article>
              <span>Connected clients</span>
              <strong>{server.connectedClients ?? "—"}</strong>
            </article>
            <article>
              <span>Blocked clients</span>
              <strong>{server.blockedClients ?? "—"}</strong>
            </article>
            <article>
              <span>Used memory</span>
              <strong>{serverLabel(server.usedMemory)}</strong>
            </article>
            <article>
              <span>Memory RSS</span>
              <strong>{serverLabel(server.usedMemoryRss)}</strong>
            </article>
            <article>
              <span>Memory limit</span>
              <strong>{serverLabel(server.maxmemory)}</strong>
            </article>
            <article>
              <span>Maxmemory policy</span>
              <strong>{server.maxmemoryPolicy ?? "—"}</strong>
            </article>
            <article>
              <span>Uptime</span>
              <strong>{formatUptime(server.uptimeSeconds)}</strong>
            </article>
            <article>
              <span>Ops/sec</span>
              <strong>{server.instantaneousOpsPerSec ?? "—"}</strong>
            </article>
            <article>
              <span>Total commands</span>
              <strong>
                {server.totalCommandsProcessed?.toLocaleString() ?? "—"}
              </strong>
            </article>
            <article>
              <span>Expired keys</span>
              <strong>{server.expiredKeys?.toLocaleString() ?? "—"}</strong>
            </article>
            <article>
              <span>Evicted keys</span>
              <strong>{server.evictedKeys?.toLocaleString() ?? "—"}</strong>
            </article>
            <article>
              <span>Connected slaves</span>
              <strong>{server.connectedSlaves ?? "—"}</strong>
            </article>
            <article>
              <span>Master link</span>
              <strong>{server.masterLinkStatus ?? "—"}</strong>
            </article>
            <article>
              <span>CPU sys</span>
              <strong>{server.usedCpuSys ?? "—"}</strong>
            </article>
            <article>
              <span>CPU user</span>
              <strong>{server.usedCpuUser ?? "—"}</strong>
            </article>
            <article>
              <span>Total keys</span>
              <strong>{server.totalKeys.toLocaleString()}</strong>
            </article>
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
