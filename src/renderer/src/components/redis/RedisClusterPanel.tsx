import type { RedisClusterNodeInfo } from "../../../../shared/types";

export interface RedisClusterPanelProps {
  clusterNodes: RedisClusterNodeInfo[] | null;
  loadingCluster: boolean;
}

export function RedisClusterPanel({
  clusterNodes,
  loadingCluster,
}: RedisClusterPanelProps) {
  return (
    <section className="redis-server">
      <div className="redis-section-heading">
        <h2>Cluster nodes</h2>
        <span className="muted">
          {loadingCluster ? "Refreshing…" : `${clusterNodes?.length ?? 0} nodes`}
        </span>
      </div>
      {clusterNodes && (
        <div className="redis-cluster-list">
          {clusterNodes.map((node) => (
            <article key={node.id}>
              <div className="redis-cluster-node-header">
                <strong>
                  {node.host}:{node.port}
                </strong>
                <span className={`redis-role-${node.role ?? "unknown"}`}>
                  {node.role ?? "unknown"}
                </span>
                <span className={`redis-link-${node.linkState ?? "unknown"}`}>
                  {node.linkState ?? "unknown"}
                </span>
              </div>
              <div className="redis-cluster-node-meta">
                <span className="mono" title="Node ID">
                  {node.id}
                </span>
                {node.masterNodeId && (
                  <span className="muted">
                    master: {node.masterNodeId.slice(0, 8)}…
                  </span>
                )}
              </div>
              {node.slots.length > 0 && (
                <div className="redis-cluster-slots">
                  {node.slots.map((slot, i) => (
                    <span key={i} className="redis-slot">
                      {Array.isArray(slot) ? `${slot[0]}-${slot[1]}` : slot}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
