import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  KafkaConnectionInput,
  KafkaMessage,
  KafkaMessagesCursor,
  KafkaTopicInfo,
  StoredKafkaConnection,
  KafkaPartitionInfo,
  KafkaConsumerGroupInfo,
  KafkaProduceHistoryEntry,
} from "../../../../shared/types";
import type {
  KafkaBatchProduceInput,
  KafkaMessageProduceInput,
  KafkaSearchMode,
  KafkaTopicCreateInput,
} from "../../../../shared/ipc";
import {
  compileCel,
  kafkaMessageCelContext,
  KAFKA_CEL_FIELDS,
  type CelPredicate,
} from "../../../../shared/cel";
import { api, errorMessage } from "../../api";
import { CommandPalettePanel, useKafkaPaletteCommands } from "../CommandPalette";
import { addToast } from "../../toasts";
import { readLastActiveId, writeLastActiveId } from "../../lastActiveId";
import { bookmarkStorageKey, bookmarkedFirst, useBookmarks } from "../../bookmarks";
import { shareConnection, decodeFromBase64 } from "../../share";
import { useApp } from "../../store";
import { ImportDialog } from "../ImportDialog";
import { KafkaThriftProfilesDialog } from "./KafkaThriftProfilesDialog";
import { KafkaAvroProfilesDialog } from "./KafkaAvroProfilesDialog";
import { KafkaProtobufProfilesDialog } from "./KafkaProtobufProfilesDialog";
import {
  KafkaBatchSendDialog,
  type KafkaBatchProduceDraft,
} from "./KafkaBatchSendDialog";
import { ToolsDialog } from "../ToolsDialog";
import { CelEditorModal } from "./CelEditorModal";
import { collectCelMessageFields } from "../../celCompletions";
import { KafkaConnectionForm } from "./KafkaConnectionForm";
import { KafkaTopicCreateDialog } from "./KafkaTopicCreateDialog";
import {
  KafkaProduceDialog,
  type KafkaProduceDraft,
  EMPTY_KAFKA_PRODUCE_DRAFT,
} from "./KafkaProduceDialog";
import { KafkaProduceHistoryDialog } from "./KafkaProduceHistoryDialog";
import {
  historyToProduceDraft,
  produceDraftToHistory,
} from "./kafkaProduce";
import { KafkaTopicDetailDialog } from "./KafkaTopicDetailDialog";
import { KafkaConsumerDetails } from "./KafkaConsumerDetails";
import { useKafkaProfiles } from "./useKafkaProfiles";
import { KafkaSidebar } from "./KafkaSidebar";
import { KafkaBrowserPanel } from "./KafkaBrowserPanel";
import {
  KafkaMessageTools,
  type KafkaFetchMode,
} from "./KafkaMessageTools";
import { KafkaMessageList } from "./KafkaMessageList";

const LIVE_TAIL_INTERVAL_MS = 3000;
const LIVE_TAIL_LIMIT = 100;
const LIVE_TAIL_MAX_MESSAGES = 1000;

/** Parse a `YYYY-MM-DD` date input as local start-of-day epoch ms. */
function parseLocalDateStart(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const time = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  ).getTime();
  return Number.isNaN(time) ? null : time;
}

/** Parse a `YYYY-MM-DD` date input as local end-of-day epoch ms. */
function parseLocalDateEnd(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const time = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    23,
    59,
    59,
    999,
  ).getTime();
  return Number.isNaN(time) ? null : time;
}

export function KafkaWorkspace({
  onClose,
  isActive = true,
}: {
  onClose: () => void;
  isActive?: boolean;
}) {
  const [connections, setConnections] = useState<StoredKafkaConnection[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const topicBookmarks = useBookmarks(
    bookmarkStorageKey("kafka.topics", activeId),
  );
  const [viewMode, setViewMode] = useState<"topics" | "consumers">("topics");
  const [topics, setTopics] = useState<KafkaTopicInfo[]>([]);
  const [topicFilter, setTopicFilter] = useState("");
  const [consumerFilter, setConsumerFilter] = useState("");
  const [selectedConsumerGroupId, setSelectedConsumerGroupId] = useState("");
  const [selectedTopic, setSelectedTopic] = useState("");
  const [messages, setMessages] = useState<KafkaMessage[]>([]);
  const {
    profiles,
    setProfiles,
    avroProfiles,
    setAvroProfiles,
    protobufProfiles,
    setProtobufProfiles,
    selectedProfileId,
    setSelectedProfileId,
    selectedStructName,
    setSelectedStructName,
    decodeFormat,
    setDecodeFormat,
    selectedAvroProfileId,
    setSelectedAvroProfileId,
    selectedProtobufProfileId,
    setSelectedProtobufProfileId,
    profileStructs,
    loadingProfileStructs,
    decoder,
  } = useKafkaProfiles();
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [avroProfilesOpen, setAvroProfilesOpen] = useState(false);
  const [protobufProfilesOpen, setProtobufProfilesOpen] = useState(false);
  const [totalMessages, setTotalMessages] = useState(0);
  const [search, setSearch] = useState("");
  const [searchMode, setSearchMode] = useState<KafkaSearchMode>(() => {
    try {
      return localStorage.getItem("kafka-search-mode") === "cel"
        ? "cel"
        : "text";
    } catch {
      return "text";
    }
  });
  const [celEditorOpen, setCelEditorOpen] = useState(false);
  const [searchStartDate, setSearchStartDate] = useState("");
  const [searchEndDate, setSearchEndDate] = useState("");
  const [searchResults, setSearchResults] = useState<KafkaMessage[] | null>(
    null,
  );
  const [searchScanned, setSearchScanned] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchCancelled, setSearchCancelled] = useState(false);
  const [limit, setLimit] = useState(20);
  const [fetchMode, setFetchMode] = useState<KafkaFetchMode>("end");
  const [offsetPartition, setOffsetPartition] = useState(0);
  const [messageOffset, setMessageOffset] = useState("0");
  const [pageIndex, setPageIndex] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [liveTail, setLiveTail] = useState(false);
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [loadingConsumers, setLoadingConsumers] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<
    StoredKafkaConnection | null | undefined
  >(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [producing, setProducing] = useState(false);
  const [produceDraft, setProduceDraft] = useState<KafkaProduceDraft>(
    EMPTY_KAFKA_PRODUCE_DRAFT,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<
    KafkaProduceHistoryEntry[]
  >([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [batchProducing, setBatchProducing] = useState(false);
  const [batchDraft, setBatchDraft] = useState<KafkaBatchProduceDraft>({
    ...EMPTY_KAFKA_PRODUCE_DRAFT,
    count: 1000,
    threads: 4,
    batchSize: 500,
  });
  const [detailTopic, setDetailTopic] = useState<string | null>(null);
  const [partitions, setPartitions] = useState<KafkaPartitionInfo[]>([]);
  const [consumerGroups, setConsumerGroups] = useState<
    KafkaConsumerGroupInfo[]
  >([]);
  const [loadingPartitions, setLoadingPartitions] = useState(false);
  const [loadingConsumerGroups, setLoadingConsumerGroups] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const theme = useApp((s) => s.theme);
  const toggleTheme = useApp((s) => s.toggleTheme);
  const topicRequest = useRef(0);
  const consumerRequest = useRef(0);
  const messageRequest = useRef(0);
  const liveRequest = useRef(0);
  // Cursors for each visited page of the current topic, indexed by page number.
  // `pageCursors.current[0]` is always null (the first page).
  const pageCursors = useRef<(KafkaMessagesCursor | null)[]>([null]);
  const searchRequest = useRef(0);
  const activeSearchId = useRef<string | null>(null);
  const activeMessageId = useRef<string | null>(null);
  const updateProduceDraft = useCallback(
    (patch: Partial<KafkaProduceDraft>) => {
      setProduceDraft((current) => ({ ...current, ...patch }));
    },
    [],
  );
  const updateBatchProduceDraft = useCallback(
    (patch: Partial<KafkaBatchProduceDraft>) => {
      setBatchDraft((current) => ({ ...current, ...patch }));
    },
    [],
  );
  const loadHistory = useCallback(async (): Promise<void> => {
    if (!activeId) return;
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      setHistoryEntries(await api.listKafkaProduceHistory(activeId));
    } catch (reason) {
      setHistoryError(errorMessage(reason));
    } finally {
      setLoadingHistory(false);
    }
  }, [activeId]);
  const openHistory = useCallback(() => {
    setHistoryOpen(true);
    void loadHistory();
  }, [loadHistory]);
  const prefillFromHistory = useCallback(
    async (topic: string): Promise<void> => {
      if (!activeId || !topic) return;
      try {
        const entries = await api.listKafkaProduceHistory(activeId);
        const entry = entries.find((item) => item.topic === topic);
        if (!entry) return;
        const draft = historyToProduceDraft(entry);
        setProduceDraft(draft);
        setBatchDraft((current) => ({
          ...current,
          ...draft,
          ...(entry.kind === "batch"
            ? {
                count: entry.count ?? current.count,
                threads: entry.threads ?? current.threads,
                batchSize: entry.batchSize ?? current.batchSize,
              }
            : {}),
        }));
      } catch {
        // History is best-effort; a missing registry never blocks producing.
      }
    },
    [activeId],
  );
  const openProduceDialog = useCallback(() => {
    if (!selectedTopic) return;
    setProducing(true);
    void prefillFromHistory(selectedTopic);
  }, [selectedTopic, prefillFromHistory]);
  const openBatchProduceDialog = useCallback(() => {
    if (!selectedTopic) return;
    setBatchProducing(true);
    void prefillFromHistory(selectedTopic);
  }, [selectedTopic, prefillFromHistory]);
  const restoreHistoryEntry = useCallback(
    (entry: KafkaProduceHistoryEntry) => {
      const draft = historyToProduceDraft(entry);
      setSelectedTopic(entry.topic);
      if (entry.kind === "batch") {
        setBatchDraft((current) => ({
          ...current,
          ...draft,
          count: entry.count ?? current.count,
          threads: entry.threads ?? current.threads,
          batchSize: entry.batchSize ?? current.batchSize,
        }));
        setBatchProducing(true);
      } else {
        setProduceDraft(draft);
        setProducing(true);
      }
      setHistoryOpen(false);
    },
    [],
  );
  const deleteHistoryEntry = useCallback(
    async (entry: KafkaProduceHistoryEntry): Promise<void> => {
      if (!activeId) return;
      try {
        await api.deleteKafkaProduceHistory(activeId, entry.topic);
        await loadHistory();
      } catch (reason) {
        setHistoryError(errorMessage(reason));
      }
    },
    [activeId, loadHistory],
  );
  const clearHistory = useCallback(async (): Promise<void> => {
    if (!activeId) return;
    if (!window.confirm("Clear produce history for this connection?")) return;
    try {
      await api.clearKafkaProduceHistory(activeId);
      await loadHistory();
    } catch (reason) {
      setHistoryError(errorMessage(reason));
    }
  }, [activeId, loadHistory]);

  const active =
    connections.find((connection) => connection.id === activeId) ?? null;
  const searchableMessages = useMemo(
    () =>
      messages.map((message) => JSON.stringify(message).toLocaleLowerCase()),
    [messages],
  );
  const celMessageFields = useMemo(
    () => collectCelMessageFields(messages),
    [messages],
  );
  const celFilter = useMemo<{
    predicate: CelPredicate | null;
    error: string | null;
  }>(() => {
    if (searchMode !== "cel") return { predicate: null, error: null };
    const expression = search.trim();
    if (!expression) return { predicate: null, error: null };
    try {
      return {
        predicate: compileCel(expression, {
          allowedIdentifiers: KAFKA_CEL_FIELDS,
        }),
        error: null,
      };
    } catch (reason) {
      return { predicate: null, error: errorMessage(reason) };
    }
  }, [search, searchMode]);
  const searchRange = useMemo(() => {
    const start = parseLocalDateStart(searchStartDate);
    const end = parseLocalDateEnd(searchEndDate);
    return {
      start,
      end,
      error:
        start !== null && end !== null && start > end
          ? "Start date is after end date"
          : null,
    };
  }, [searchStartDate, searchEndDate]);
  const visibleMessages = useMemo(() => {
    if (searchResults !== null) return searchResults;
    const needle = search.trim();
    if (!needle) return messages;
    if (searchMode === "cel") {
      const predicate = celFilter.predicate;
      if (!predicate) return messages;
      return messages.filter((message) =>
        predicate(kafkaMessageCelContext(message)),
      );
    }
    const lowered = needle.toLocaleLowerCase();
    return messages.filter((_, index) =>
      searchableMessages[index].includes(lowered),
    );
  }, [
    messages,
    search,
    searchMode,
    celFilter,
    searchableMessages,
    searchResults,
  ]);
  const visibleTopics = useMemo(() => {
    const needle = topicFilter.trim().toLocaleLowerCase();
    const filtered = needle
      ? topics.filter((item) => item.name.toLocaleLowerCase().includes(needle))
      : topics;
    return bookmarkedFirst(filtered, (item) => item.name, topicBookmarks.names);
  }, [topics, topicFilter, topicBookmarks.names]);
  const visibleConsumerGroups = useMemo(() => {
    const needle = consumerFilter.trim().toLocaleLowerCase();
    return consumerGroups.filter((group) => {
      return [
        group.groupId,
        group.state,
        group.protocol,
        ...group.members.flatMap((member) => [
          member.clientId,
          member.clientHost,
          member.memberId,
          ...member.assignments.map((assignment) => assignment.topic),
        ]),
      ].some((value) => value.toLocaleLowerCase().includes(needle));
    });
  }, [consumerGroups, consumerFilter]);
  const selectedConsumerGroup =
    consumerGroups.find((group) => group.groupId === selectedConsumerGroupId) ??
    null;
  const selectedConsumerTopics = selectedConsumerGroup
    ? [
        ...new Set(
          selectedConsumerGroup.members.flatMap((member) =>
            member.assignments.map((assignment) => assignment.topic),
          ),
        ),
      ].sort((a, b) => a.localeCompare(b))
    : [];

  const cancelSearch = useCallback((): void => {
    const requestId = activeSearchId.current;
    if (!requestId) return;
    activeSearchId.current = null;
    api.cancelRequest(requestId);
    setSearching(false);
    setSearchCancelled(true);
  }, []);

  const cancelMessages = useCallback((): void => {
    const requestId = activeMessageId.current;
    if (!requestId) return;
    activeMessageId.current = null;
    api.cancelRequest(requestId);
  }, []);

  const resetPaging = useCallback((): void => {
    pageCursors.current = [null];
    setPageIndex(0);
    setHasNextPage(false);
  }, []);

  const reloadTopics = useCallback(
    async (connectionId: string): Promise<void> => {
      cancelSearch();
      cancelMessages();
      const request = ++topicRequest.current;
      messageRequest.current += 1;
      setLoadingTopics(true);
      setError(null);
      setTopics([]);
      setSelectedTopic("");
      setMessages([]);
      setTotalMessages(0);
      setSearchResults(null);
      setLoadingMessages(false);
      resetPaging();
      try {
        const result = await api.listKafkaTopics(connectionId);
        if (request !== topicRequest.current) return;
        setTopics(result);
      } catch (reason) {
        if (request !== topicRequest.current) return;
        setError(errorMessage(reason));
      } finally {
        if (request === topicRequest.current) setLoadingTopics(false);
      }
    },
    [cancelSearch, cancelMessages, resetPaging],
  );

  const selectConnection = useCallback(
    (id: string) => {
      setActiveId(id);
      void reloadTopics(id);
    },
    [reloadTopics],
  );

  const reloadConsumerGroups = useCallback(
    async (connectionId: string): Promise<void> => {
      const request = ++consumerRequest.current;
      setLoadingConsumers(true);
      setError(null);
      setConsumerGroups([]);
      setSelectedConsumerGroupId("");
      try {
        const result = await api.fetchKafkaConsumerGroups(
          connectionId,
          undefined,
          false,
        );
        if (request !== consumerRequest.current) return;
        setConsumerGroups(result);
        setSelectedConsumerGroupId(result[0]?.groupId ?? "");
      } catch (reason) {
        if (request !== consumerRequest.current) return;
        setError(errorMessage(reason));
      } finally {
        if (request === consumerRequest.current) setLoadingConsumers(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeId) writeLastActiveId("kafka", activeId);
  }, [activeId]);

  useEffect(() => {
    if (viewMode !== "consumers" || !activeId) return;
    void reloadConsumerGroups(activeId);
    return () => {
      consumerRequest.current += 1;
    };
  }, [activeId, viewMode, reloadConsumerGroups]);

  useEffect(() => {
    void api
      .listKafkaConnections()
      .then((items) => {
        setConnections(items);
        const lastId = readLastActiveId("kafka");
        const initialId =
          items.find((c) => c.id === lastId)?.id ?? items[0]?.id ?? null;
        if (initialId) {
          setActiveId(initialId);
          void reloadTopics(initialId);
        }
      })
      .catch((reason: unknown) => setError(errorMessage(reason)));
  }, [reloadTopics]);

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      } else if ((mod && e.key.toLowerCase() === "r") || e.key === "F5") {
        e.preventDefault();
        if (!activeId) return;
        if (viewMode === "topics") void reloadTopics(activeId);
        else void reloadConsumerGroups(activeId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isActive, activeId, viewMode, reloadConsumerGroups, reloadTopics]);

  async function save(input: KafkaConnectionInput): Promise<void> {
    const saved = await api.saveKafkaConnection(input);
    const next = await api.listKafkaConnections();
    setConnections(next);
    setActiveId(saved.id);
    setEditor(undefined);
    await reloadTopics(saved.id);
  }

  async function remove(connection: StoredKafkaConnection): Promise<void> {
    if (!window.confirm(`Delete Kafka connection "${connection.name}"?`))
      return;
    try {
      await api.deleteKafkaConnection(connection.id);
      const next = await api.listKafkaConnections();
      setConnections(next);
      if (activeId === connection.id) {
        setActiveId(next[0]?.id ?? null);
        if (next[0]) await reloadTopics(next[0].id);
        else {
          cancelMessages();
          topicRequest.current += 1;
          messageRequest.current += 1;
          setTopics([]);
          setSelectedTopic("");
          setMessages([]);
          setTotalMessages(0);
          setSearchResults(null);
          setLoadingTopics(false);
          setLoadingMessages(false);
          resetPaging();
        }
      }
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function handleImportKafka(base64: string): Promise<void> {
    try {
      const decoded = decodeFromBase64(base64) as Record<string, unknown>;
      if (
        !decoded ||
        typeof decoded.name !== "string" ||
        typeof decoded.brokers !== "string"
      ) {
        addToast("Invalid Kafka connection config", "error");
        return;
      }
      const { id, createdAt, updatedAt, ...rest } = decoded;
      await save(rest as unknown as KafkaConnectionInput);
      addToast("Kafka connection imported", "success");
    } catch (e) {
      addToast(`Import failed: ${errorMessage(e)}`, "error");
    }
  }

  async function loadMessages(
    topic = selectedTopic,
    page?: { index: number; cursor: KafkaMessagesCursor | null },
  ): Promise<void> {
    if (!active || !topic) return;
    const partition = topic === selectedTopic ? offsetPartition : 0;
    if (fetchMode === "offset" && !/^\d+$/.test(messageOffset.trim())) {
      setError("Offset must be a non-negative integer");
      return;
    }
    cancelSearch();
    cancelMessages();
    const request = ++messageRequest.current;
    const requestId = `kafka-messages-${active.id}-${request}`;
    activeMessageId.current = requestId;
    const connectionId = active.id;
    setSelectedTopic(topic);
    if (topic !== selectedTopic) setOffsetPartition(0);
    setSearchResults(null);
    setMessages([]);
    setLoadingMessages(true);
    setError(null);
    if (!page) resetPaging();
    try {
      const cursor = page?.cursor ?? null;
      const input =
        fetchMode === "offset"
          ? {
              topic,
              limit,
              mode: "offset" as const,
              partition,
              offset: messageOffset.trim(),
              cursor,
            }
          : { topic, limit, mode: fetchMode, cursor };
      const result = await api.fetchKafkaMessages(
        connectionId,
        input,
        requestId,
      );
      if (request !== messageRequest.current) return;
      setMessages(result.messages);
      setTotalMessages(result.total);
      if (page) {
        pageCursors.current = pageCursors.current.slice(0, page.index + 1);
        pageCursors.current[page.index] = page.cursor;
        pageCursors.current[page.index + 1] = result.nextCursor;
        setPageIndex(page.index);
      } else {
        pageCursors.current = [null, result.nextCursor];
        setPageIndex(0);
      }
      setHasNextPage(result.nextCursor !== null);
    } catch (reason) {
      if (request !== messageRequest.current) return;
      if (errorMessage(reason) !== "Request cancelled") {
        setError(errorMessage(reason));
      }
      setMessages([]);
      setTotalMessages(0);
      setHasNextPage(false);
    } finally {
      if (activeMessageId.current === requestId) activeMessageId.current = null;
      if (request === messageRequest.current) setLoadingMessages(false);
    }
  }

  function goToNextPage(): void {
    if (loadingMessages || liveTail) return;
    const next = pageCursors.current[pageIndex + 1];
    if (!next) return;
    void loadMessages(selectedTopic, { index: pageIndex + 1, cursor: next });
  }

  function goToPreviousPage(): void {
    if (loadingMessages || liveTail || pageIndex === 0) return;
    const cursor = pageCursors.current[pageIndex - 1] ?? null;
    void loadMessages(selectedTopic, { index: pageIndex - 1, cursor });
  }

  function openSubscribedTopic(topic: string): void {
    setViewMode("topics");
    setTopicFilter("");
    void loadMessages(topic);
  }

  async function searchTopic(): Promise<void> {
    if (!active || !selectedTopic || !search.trim() || loadingMessages) return;
    cancelSearch();
    const requestId = `kafka-search-${active.id}-${++searchRequest.current}`;
    activeSearchId.current = requestId;
    setSearching(true);
    setSearchResults([]);
    setSearchScanned(0);
    setSearchCancelled(false);
    setError(null);
    try {
      const result = await api.searchKafkaMessages(
        active.id,
        {
          topic: selectedTopic,
          query: search,
          limit,
          mode: searchMode,
          startTime: searchRange.start,
          endTime: searchRange.end,
        },
        requestId,
        (progress) => {
          if (activeSearchId.current !== requestId) return;
          setSearchResults(progress.messages);
          setSearchScanned(progress.scanned);
        },
      );
      if (activeSearchId.current !== requestId) return;
      setSearchResults(result.messages);
      setSearchScanned(result.scanned);
    } catch (reason) {
      if (activeSearchId.current !== requestId) return;
      if (errorMessage(reason) === "Request cancelled") {
        setSearchCancelled(true);
      } else {
        setSearchResults(null);
        setSearchScanned(0);
        setError(errorMessage(reason));
      }
    } finally {
      if (activeSearchId.current === requestId) {
        activeSearchId.current = null;
        setSearching(false);
      }
    }
  }

  useEffect(
    () => () => {
      if (activeSearchId.current) api.cancelRequest(activeSearchId.current);
      if (activeMessageId.current) api.cancelRequest(activeMessageId.current);
    },
    [],
  );

  // Continuously poll the tail of the selected topic while "Live tail" is on.
  // Each tick fetches the newest messages and appends only ones we have not seen
  // yet, so overlapping windows never produce duplicates.
  useEffect(() => {
    if (!liveTail || !selectedTopic || !activeId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight: string | null = null;
    const seen = new Set<string>();

    const poll = async (): Promise<void> => {
      const requestId = `kafka-live-${activeId}-${++liveRequest.current}`;
      inFlight = requestId;
      try {
        const result = await api.fetchKafkaMessages(
          activeId,
          { topic: selectedTopic, limit: LIVE_TAIL_LIMIT, mode: "end" },
          requestId,
        );
        if (cancelled) return;
        const fresh = result.messages.filter((message) => {
          const key = `${message.topic}-${message.partition}-${message.offset}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        if (fresh.length > 0) {
          setMessages((current) =>
            [...fresh, ...current].slice(0, LIVE_TAIL_MAX_MESSAGES),
          );
        }
        setTotalMessages(result.total);
      } catch (reason) {
        if (cancelled) return;
        if (errorMessage(reason) !== "Request cancelled") {
          setError(errorMessage(reason));
        }
      } finally {
        if (inFlight === requestId) inFlight = null;
      }
    };

    const tick = async (): Promise<void> => {
      if (cancelled) return;
      await poll();
      if (cancelled) return;
      timer = setTimeout(() => void tick(), LIVE_TAIL_INTERVAL_MS);
    };

    cancelSearch();
    cancelMessages();
    setMessages([]);
    setTotalMessages(0);
    setSearchResults(null);
    setSearchScanned(0);
    setError(null);
    void tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (inFlight) api.cancelRequest(inFlight);
    };
  }, [liveTail, selectedTopic, activeId, cancelSearch, cancelMessages]);

  async function createTopic(input: KafkaTopicCreateInput): Promise<boolean> {
    if (!active) return false;
    setError(null);
    const created = await api.createKafkaTopic(active.id, input);
    if (created) {
      await reloadTopics(active.id);
      setSelectedTopic(input.topic);
      addToast(`Topic "${input.topic}" created`, "success");
    }
    return created;
  }

  async function removeTopic(topic: string): Promise<void> {
    if (!active) return;
    if (
      !window.confirm(`Delete topic "${topic}"? This action cannot be undone.`)
    )
      return;
    setError(null);
    try {
      await api.deleteKafkaTopic(active.id, topic);
      addToast(`Topic "${topic}" deleted`, "success");
      if (selectedTopic === topic) {
        setSelectedTopic("");
        setMessages([]);
        setTotalMessages(0);
      }
      await reloadTopics(active.id);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  const openTopicDetail = useCallback(
    async (topic: string): Promise<void> => {
      if (!active) return;
      setDetailTopic(topic);
      setPartitions([]);
      setConsumerGroups([]);
      setLoadingPartitions(true);
      setLoadingConsumerGroups(true);
      setError(null);

      const errors: string[] = [];

      const loadPartitions = async () => {
        try {
          const result = await api.fetchKafkaTopicPartitions(active.id, topic);
          setPartitions(result);
        } catch (reason) {
          errors.push(errorMessage(reason));
        } finally {
          setLoadingPartitions(false);
        }
      };

      const loadConsumerGroups = async () => {
        try {
          const result = await api.fetchKafkaConsumerGroups(
            active.id,
            topic,
            true,
          );
          setConsumerGroups(result);
        } catch (reason) {
          errors.push(errorMessage(reason));
        } finally {
          setLoadingConsumerGroups(false);
        }
      };

      await Promise.allSettled([loadPartitions(), loadConsumerGroups()]);

      if (errors.length > 0) {
        setError(errors.join("; "));
      }
    },
    [active],
  );

  async function produceMessage(
    input: KafkaMessageProduceInput,
  ): Promise<void> {
    if (!active) throw new Error("No Kafka connection selected");
    setError(null);
    await api.produceKafkaMessage(active.id, input);
    void api
      .recordKafkaProduceHistory(
        produceDraftToHistory(produceDraft, {
          connectionId: active.id,
          topic: input.topic,
          kind: "single",
        }),
      )
      .then(() => {
        if (historyOpen) void loadHistory();
      })
      .catch(() => {
        // The event was delivered; history persistence is best-effort.
      });
    addToast(`Event sent to "${input.topic}"`, "success");
  }
  async function produceBatch(input: KafkaBatchProduceInput): Promise<{
    sent: number;
    failed: number;
    errors: string[];
    tookMs: number;
  }> {
    if (!active) throw new Error("No Kafka connection selected");
    setError(null);
    const result = await api.produceKafkaBatch(active.id, input);
    void api
      .recordKafkaProduceHistory(
        produceDraftToHistory(batchDraft, {
          connectionId: active.id,
          topic: input.topic,
          kind: "batch",
          count: batchDraft.count,
          threads: batchDraft.threads,
          batchSize: batchDraft.batchSize,
        }),
      )
      .then(() => {
        if (historyOpen) void loadHistory();
      })
      .catch(() => {
        // The batch was delivered; history persistence is best-effort.
      });
    addToast(
      `Batch sent: ${result.sent.toLocaleString()} messages in ${result.tookMs}ms`,
      "success",
    );
    return result;
  }

  const paletteCommands = useKafkaPaletteCommands({
    connections,
    activeId,
    onSelectConnection: selectConnection,
    viewMode,
    onSetViewMode: setViewMode,
    topics,
    visibleTopics,
    selectedTopic,
    onRefresh: useCallback(() => {
      if (!activeId) return;
      if (viewMode === "topics") void reloadTopics(activeId);
      else void reloadConsumerGroups(activeId);
    }, [activeId, viewMode, reloadTopics, reloadConsumerGroups]),
    onNewConnection: useCallback(() => setEditor(null), [setEditor]),
    onCreateTopic: useCallback(
      () => setCreatingTopic(true),
      [setCreatingTopic],
    ),
    onProduceMessage: useCallback(
      () => openProduceDialog(),
      [openProduceDialog],
    ),
    onOpenTopicDetail: useCallback(() => {
      if (selectedTopic) void openTopicDetail(selectedTopic);
    }, [selectedTopic, openTopicDetail]),
    onCopyAllTopics: useCallback(() => {
      void navigator.clipboard
        .writeText(topics.map((t) => t.name).join("\n"))
        .then(() => addToast("Copied all topic names to clipboard", "success"))
        .catch(() => addToast("Failed to copy topic names", "error"));
    }, [topics]),
    onCopyVisibleTopics: useCallback(() => {
      void navigator.clipboard
        .writeText(visibleTopics.map((t) => t.name).join("\n"))
        .then(() =>
          addToast("Copied visible topic names to clipboard", "success"),
        )
        .catch(() => addToast("Failed to copy topic names", "error"));
    }, [visibleTopics]),
    onBackToPicker: onClose,
    onExportConnections: async () => {
      const path = await api.exportKafkaConnections();
      if (path) addToast(`Connections exported to ${path}`, "success");
    },
    onImportConnections: async () => {
      const result = await api.importKafkaConnections();
      if (result.length > 0)
        addToast(`${result.length} connections imported`, "success");
    },
  });

  return (
    <div className="app">
      <KafkaSidebar
        connections={connections}
        activeId={activeId}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenPalette={() => setPaletteOpen(true)}
        onClose={onClose}
        onOpenTools={() => setToolsOpen(true)}
        onSelectConnection={selectConnection}
        onShareConnection={(connection) => void shareConnection(connection)}
        onEditConnection={setEditor}
        onDeleteConnection={(connection) => void remove(connection)}
        onAddConnection={() => setEditor(null)}
        onImport={() => setImportOpen(true)}
      />

      <main className="workspace kafka-workspace">
        <header className="ws-header">
          <div className="ws-header-title">
            <h1 className="ws-title">{active?.name ?? "Kafka"}</h1>
            <div className="ws-sub">
              {active?.brokers ??
                "Add a connection to browse Kafka topics and messages."}
            </div>
          </div>
          {active && (
            <div className="ws-actions">
              <button className="btn" onClick={openHistory}>
                Produce history
              </button>
              <button
                className="btn"
                onClick={() =>
                  viewMode === "topics"
                    ? void reloadTopics(active.id)
                    : void reloadConsumerGroups(active.id)
                }
                disabled={
                  viewMode === "topics" ? loadingTopics : loadingConsumers
                }
              >
                {viewMode === "topics"
                  ? loadingTopics
                    ? "Loading…"
                    : "Refresh topics"
                  : loadingConsumers
                    ? "Loading…"
                    : "Refresh consumers"}
              </button>
            </div>
          )}
        </header>

        {error && (
          <div className="banner banner-error kafka-error">{error}</div>
        )}

        {!active ? (
          <div className="empty-state kafka-empty">
            <div className="empty-title">No Kafka connection selected</div>
            <div>
              Connect to a broker to browse topics and inspect recent events.
            </div>
            <button className="btn btn-primary" onClick={() => setEditor(null)}>
              + Add Kafka connection
            </button>
          </div>
        ) : (
          <div
            className={`kafka-content${viewMode === "consumers" ? " kafka-consumers-mode" : ""}`}
          >
            <KafkaBrowserPanel
              viewMode={viewMode}
              onSetViewMode={setViewMode}
              topics={topics}
              visibleTopics={visibleTopics}
              loadingTopics={loadingTopics}
              selectedTopic={selectedTopic}
              onLoadMessages={(topic) => void loadMessages(topic)}
              onOpenTopicDetail={(topic) => void openTopicDetail(topic)}
              onDeleteTopic={(topic) => void removeTopic(topic)}
              isTopicBookmarked={topicBookmarks.isBookmarked}
              onToggleTopicBookmark={topicBookmarks.toggleBookmark}
              topicFilter={topicFilter}
              onTopicFilterChange={setTopicFilter}
              consumerFilter={consumerFilter}
              onConsumerFilterChange={setConsumerFilter}
              consumerGroups={consumerGroups}
              visibleConsumerGroups={visibleConsumerGroups}
              loadingConsumers={loadingConsumers}
              selectedConsumerGroupId={selectedConsumerGroupId}
              onSelectConsumerGroup={setSelectedConsumerGroupId}
              onCreateTopic={() => setCreatingTopic(true)}
            />

            {viewMode === "consumers" ? (
              <KafkaConsumerDetails
                loading={loadingConsumers}
                consumerGroup={selectedConsumerGroup}
                consumerGroupsCount={consumerGroups.length}
                subscribedTopics={selectedConsumerTopics}
                onOpenTopic={openSubscribedTopic}
              />
            ) : (
              <section className="kafka-messages">
                <KafkaMessageTools
                  selectedTopic={selectedTopic}
                  loadingMessages={loadingMessages}
                  fetch={{
                    mode: fetchMode,
                    onModeChange: (mode) => {
                      setFetchMode(mode);
                      resetPaging();
                    },
                    partition: offsetPartition,
                    onPartitionChange: (partition) => {
                      setOffsetPartition(partition);
                      resetPaging();
                    },
                    partitionCount:
                      topics.find((item) => item.name === selectedTopic)
                        ?.partitions ?? 0,
                    offset: messageOffset,
                    onOffsetChange: (offset) => {
                      setMessageOffset(offset);
                      resetPaging();
                    },
                    limit,
                    onLimitChange: (nextLimit) => {
                      setLimit(nextLimit);
                      resetPaging();
                    },
                    onLoad: () => void loadMessages(),
                    liveTail,
                    onLiveTailChange: (next) => {
                      setLiveTail(next);
                      resetPaging();
                    },
                    pageIndex,
                    hasPrevPage: pageIndex > 0,
                    hasNextPage,
                    onPrevPage: goToPreviousPage,
                    onNextPage: goToNextPage,
                    paginationDisabled: liveTail || searchResults !== null,
                  }}
                  search={{
                    mode: searchMode,
                    onModeChange: (mode) => {
                      cancelSearch();
                      setSearchMode(mode);
                      setSearchResults(null);
                      setSearchScanned(0);
                      try {
                        localStorage.setItem("kafka-search-mode", mode);
                      } catch {
                        /* ignore */
                      }
                    },
                    value: search,
                    onValueChange: (value) => {
                      cancelSearch();
                      setSearch(value);
                      setSearchResults(null);
                      setSearchScanned(0);
                    },
                    startDate: searchStartDate,
                    onStartDateChange: (value) => {
                      cancelSearch();
                      setSearchStartDate(value);
                      setSearchResults(null);
                      setSearchScanned(0);
                    },
                    endDate: searchEndDate,
                    onEndDateChange: (value) => {
                      cancelSearch();
                      setSearchEndDate(value);
                      setSearchResults(null);
                      setSearchScanned(0);
                    },
                    dateError: searchRange.error,
                    onOpenCelEditor: () => setCelEditorOpen(true),
                    onSearch: () => void searchTopic(),
                    onCancel: cancelSearch,
                    searching,
                    celError: celFilter.error,
                  }}
                  topicActions={{
                    onOpenDetail: () => {
                      if (selectedTopic) void openTopicDetail(selectedTopic);
                    },
                    onProduce: openProduceDialog,
                    onBatchProduce: openBatchProduceDialog,
                  }}
                  decode={{
                    format: decodeFormat,
                    onFormatChange: setDecodeFormat,
                    onOpenThriftProfiles: () => setProfilesOpen(true),
                    onOpenAvroProfiles: () => setAvroProfilesOpen(true),
                    onOpenProtobufProfiles: () => setProtobufProfilesOpen(true),
                    thrift: {
                      profiles,
                      selectedProfileId,
                      onSelectProfile: setSelectedProfileId,
                      structs: profileStructs,
                      selectedStructName,
                      onSelectStruct: setSelectedStructName,
                      loadingStructs: loadingProfileStructs,
                    },
                    avro: {
                      profiles: avroProfiles,
                      selectedProfileId: selectedAvroProfileId,
                      onSelectProfile: setSelectedAvroProfileId,
                    },
                    protobuf: {
                      profiles: protobufProfiles,
                      selectedProfileId: selectedProtobufProfileId,
                      onSelectProfile: setSelectedProtobufProfileId,
                    },
                  }}
                />
                <KafkaMessageList
                  selectedTopic={selectedTopic}
                  liveTail={liveTail}
                  loadingMessages={loadingMessages}
                  searchResults={searchResults}
                  searchCancelled={searchCancelled}
                  searchScanned={searchScanned}
                  searching={searching}
                  totalMessages={totalMessages}
                  visibleMessages={visibleMessages}
                  messages={messages}
                  decoder={decoder}
                  decodeFormat={decodeFormat}
                  loadingProfileStructs={loadingProfileStructs}
                />
              </section>
            )}
          </div>
        )}
      </main>
      {editor !== undefined && (
        <KafkaConnectionForm
          key={editor?.id ?? "new-kafka"}
          connection={editor}
          onClose={() => setEditor(undefined)}
          onSave={save}
        />
      )}
      {creatingTopic && (
        <KafkaTopicCreateDialog
          onClose={() => setCreatingTopic(false)}
          onCreate={createTopic}
        />
      )}
      {producing && selectedTopic && (
        <KafkaProduceDialog
          topic={selectedTopic}
          draft={produceDraft}
          profiles={profiles}
          avroProfiles={avroProfiles}
          protobufProfiles={protobufProfiles}
          onDraftChange={updateProduceDraft}
          onClose={() => setProducing(false)}
          onSend={produceMessage}
        />
      )}
      {batchProducing && selectedTopic && (
        <KafkaBatchSendDialog
          topic={selectedTopic}
          draft={batchDraft}
          profiles={profiles}
          avroProfiles={avroProfiles}
          protobufProfiles={protobufProfiles}
          onDraftChange={updateBatchProduceDraft}
          onClose={() => setBatchProducing(false)}
          onSend={produceBatch}
        />
      )}
      {profilesOpen && (
        <KafkaThriftProfilesDialog
          profiles={profiles}
          onChange={setProfiles}
          onClose={() => setProfilesOpen(false)}
        />
      )}
      {avroProfilesOpen && (
        <KafkaAvroProfilesDialog
          profiles={avroProfiles}
          onChange={setAvroProfiles}
          onClose={() => setAvroProfilesOpen(false)}
        />
      )}
      {protobufProfilesOpen && (
        <KafkaProtobufProfilesDialog
          profiles={protobufProfiles}
          onChange={setProtobufProfiles}
          onClose={() => setProtobufProfilesOpen(false)}
        />
      )}
      {detailTopic && (
        <KafkaTopicDetailDialog
          topic={detailTopic}
          partitions={partitions}
          consumerGroups={consumerGroups}
          loadingPartitions={loadingPartitions}
          loadingConsumerGroups={loadingConsumerGroups}
          onClose={() => setDetailTopic(null)}
          onRefresh={() => void openTopicDetail(detailTopic)}
        />
      )}
      {historyOpen && active && (
        <KafkaProduceHistoryDialog
          connectionName={active.name}
          entries={historyEntries}
          loading={loadingHistory}
          error={historyError}
          onClose={() => setHistoryOpen(false)}
          onRefresh={() => void loadHistory()}
          onRestore={restoreHistoryEntry}
          onDelete={(entry) => void deleteHistoryEntry(entry)}
          onClear={() => void clearHistory()}
        />
      )}
      {importOpen && (
        <ImportDialog
          title="Import Kafka connection"
          onImport={(base64) => void handleImportKafka(base64)}
          onClose={() => setImportOpen(false)}
        />
      )}
      <CommandPalettePanel
        commands={paletteCommands}
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
      />
      <ToolsDialog open={toolsOpen} onClose={() => setToolsOpen(false)} />
      {celEditorOpen && (
        <CelEditorModal
          value={search}
          onChange={(next) => {
            cancelSearch();
            setSearch(next);
            setSearchResults(null);
            setSearchScanned(0);
          }}
          onClose={() => setCelEditorOpen(false)}
          fields={celMessageFields}
          messages={messages}
        />
      )}
    </div>
  );
}
