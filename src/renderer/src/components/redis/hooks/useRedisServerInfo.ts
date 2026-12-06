import { useCallback, useRef, useState } from "react";
import type { RedisServerInfo } from "../../../../../shared/types";
import { api, errorMessage } from "../../../api";

interface Options {
  setError: (value: string | null) => void;
}

export function useRedisServerInfo({ setError }: Options) {
  const [server, setServer] = useState<RedisServerInfo | null>(null);
  const [loadingServer, setLoadingServer] = useState(false);
  const serverRequest = useRef(0);

  const loadServer = useCallback(
    async (connectionId: string): Promise<void> => {
      const request = ++serverRequest.current;
      setLoadingServer(true);
      try {
        const result = await api.fetchRedisServerInfo(connectionId);
        if (request === serverRequest.current) setServer(result);
      } catch (reason) {
        if (request === serverRequest.current) setError(errorMessage(reason));
      } finally {
        if (request === serverRequest.current) setLoadingServer(false);
      }
    },
    [setError],
  );

  const resetServer = useCallback(() => {
    serverRequest.current += 1;
    setServer(null);
  }, []);

  return { server, loadingServer, loadServer, resetServer };
}
