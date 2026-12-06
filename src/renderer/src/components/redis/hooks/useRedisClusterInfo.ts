import { useCallback, useState } from "react";
import type {
  RedisClusterNodeInfo,
  StoredRedisConnection,
} from "../../../../../shared/types";
import { api, errorMessage } from "../../../api";

interface Options {
  setError: (value: string | null) => void;
}

export function useRedisClusterInfo(
  active: StoredRedisConnection | null,
  { setError }: Options,
) {
  const [clusterNodes, setClusterNodes] = useState<
    RedisClusterNodeInfo[] | null
  >(null);
  const [loadingCluster, setLoadingCluster] = useState(false);

  const loadCluster = useCallback(
    async (connectionId: string): Promise<void> => {
      if (!active || active.topology !== "cluster") return;
      setLoadingCluster(true);
      try {
        const result = await api.fetchRedisClusterNodes(connectionId);
        setClusterNodes(result);
      } catch (reason) {
        setError(errorMessage(reason));
      } finally {
        setLoadingCluster(false);
      }
    },
    [active, setError],
  );

  const resetCluster = useCallback(() => {
    setClusterNodes(null);
  }, []);

  return { clusterNodes, loadingCluster, loadCluster, resetCluster };
}
