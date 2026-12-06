import { useCallback, useRef, useState } from "react";
import type { RedisKeyDetail, RedisKeyEntry } from "../../../../../shared/types";
import { api, errorMessage } from "../../../api";
import { mergeKeyPages } from "../utils";

interface Options {
  setError: (value: string | null) => void;
}

export function useRedisKeys({ setError }: Options) {
  const [keys, setKeys] = useState<RedisKeyEntry[]>([]);
  const [keyPattern, setKeyPattern] = useState("");
  const [scanMatch, setScanMatch] = useState("*");
  const [cursor, setCursor] = useState("");
  const [selectedKey, setSelectedKey] = useState<RedisKeyDetail | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    new Set(),
  );
  const [keyTreeTop, setKeyTreeTop] = useState(0);
  const [keyTreeHeight, setKeyTreeHeight] = useState(600);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const keyRequest = useRef(0);
  const detailRequest = useRef(0);
  // Mirror the scan state in refs so reloadKeys can stay stable while still
  // reading the latest pattern/cursor when the caller omits them.
  const keyPatternRef = useRef(keyPattern);
  const scanMatchRef = useRef(scanMatch);
  const cursorRef = useRef(cursor);
  keyPatternRef.current = keyPattern;
  scanMatchRef.current = scanMatch;
  cursorRef.current = cursor;

  const reloadKeys = useCallback(
    async (
      connectionId: string,
      append = false,
      filter?: string,
    ): Promise<void> => {
      const request = ++keyRequest.current;
      const pattern = (filter ?? keyPatternRef.current).trim();
      const match = append
        ? scanMatchRef.current
        : pattern
          ? pattern.includes("*") || pattern.includes("?")
            ? pattern
            : `*${pattern}*`
          : "*";
      const requestCursor = append ? cursorRef.current : "";
      setLoadingKeys(true);
      setError(null);
      if (!append) {
        setScanMatch(match);
        setKeys([]);
        setCursor("");
        setExpandedFolders(new Set());
        setKeyTreeTop(0);
        setSelectedKey(null);
        detailRequest.current += 1;
      }
      try {
        const result = await api.scanRedisKeys(connectionId, {
          pattern: match,
          cursor: requestCursor,
          count: 200,
        });
        if (request !== keyRequest.current) return;
        setKeys((previous) =>
          mergeKeyPages(append ? previous : [], result.keys),
        );
        setCursor(result.cursor);
      } catch (reason) {
        if (request === keyRequest.current) setError(errorMessage(reason));
      } finally {
        if (request === keyRequest.current) setLoadingKeys(false);
      }
    },
    [setError],
  );

  const selectKey = useCallback(
    async (connectionId: string, key: string): Promise<void> => {
      const request = ++detailRequest.current;
      setLoadingDetail(true);
      setError(null);
      try {
        const detail = await api.getRedisKey(connectionId, key);
        if (request === detailRequest.current) setSelectedKey(detail);
      } catch (reason) {
        if (request === detailRequest.current) setError(errorMessage(reason));
      } finally {
        if (request === detailRequest.current) setLoadingDetail(false);
      }
    },
    [setError],
  );

  const resetDetail = useCallback(() => {
    detailRequest.current += 1;
    setSelectedKey(null);
  }, []);

  const resetKeys = useCallback(() => {
    keyRequest.current += 1;
    detailRequest.current += 1;
    setKeys([]);
    setSelectedKey(null);
  }, []);

  const toggleFolder = useCallback((fullKey: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(fullKey)) next.delete(fullKey);
      else next.add(fullKey);
      return next;
    });
  }, []);

  const handleTreeScroll = useCallback((top: number, height: number) => {
    setKeyTreeTop(top);
    setKeyTreeHeight(height);
  }, []);

  return {
    keys,
    keyPattern,
    setKeyPattern,
    cursor,
    selectedKey,
    setSelectedKey,
    expandedFolders,
    keyTreeTop,
    keyTreeHeight,
    loadingKeys,
    loadingDetail,
    reloadKeys,
    selectKey,
    resetDetail,
    resetKeys,
    toggleFolder,
    handleTreeScroll,
    setKeyTreeTop,
  };
}
