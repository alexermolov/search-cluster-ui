import type {
  RedisKeyEntry,
  StoredRedisConnection,
} from "../../../../shared/types";
import { REDIS_MAX_LOADED_KEYS } from "./constants";

export function mergeKeyPages(
  previous: RedisKeyEntry[],
  next: RedisKeyEntry[],
): RedisKeyEntry[] {
  const fresh = [
    ...new Map(next.map((entry) => [entry.key, entry])).values(),
  ].sort((a, b) => a.key.localeCompare(b.key));
  const merged: RedisKeyEntry[] = [];
  let oldIndex = 0;
  let newIndex = 0;
  while (oldIndex < previous.length && newIndex < fresh.length) {
    const oldEntry = previous[oldIndex];
    const newEntry = fresh[newIndex];
    if (oldEntry.key.localeCompare(newEntry.key) < 0) {
      merged.push(oldEntry);
      oldIndex += 1;
    } else if (oldEntry.key.localeCompare(newEntry.key) > 0) {
      merged.push(newEntry);
      newIndex += 1;
    } else {
      merged.push(newEntry);
      oldIndex += 1;
      newIndex += 1;
    }
  }
  merged.push(...previous.slice(oldIndex), ...fresh.slice(newIndex));
  return merged.slice(0, REDIS_MAX_LOADED_KEYS);
}

export function formatUptime(seconds: number | null): string {
  if (seconds === null) return "—";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function formatTtl(ttlMs: number): string {
  if (ttlMs === -1) return "Persistent";
  if (ttlMs === -2) return "Expired";
  if (ttlMs < 1000) return `${ttlMs} ms`;
  if (ttlMs < 60_000) return `${(ttlMs / 1000).toFixed(1)} s`;
  if (ttlMs < 3_600_000) return `${Math.floor(ttlMs / 60_000)} m`;
  if (ttlMs < 86_400_000) return `${Math.floor(ttlMs / 3_600_000)} h`;
  return `${Math.floor(ttlMs / 86_400_000)} d`;
}

export function formatTtlHuman(ttlMs: number): string {
  if (ttlMs === -1) return "Never expires";
  if (ttlMs === -2) return "Key has expired";
  if (ttlMs < 1000) return `${ttlMs} ms`;

  const seconds = Math.floor(ttlMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} day${days === 1 ? "" : "s"}`);
  if (hours % 24 > 0) parts.push(`${hours % 24} hour${hours % 24 === 1 ? "" : "s"}`);
  if (minutes % 60 > 0) parts.push(`${minutes % 60} minute${minutes % 60 === 1 ? "" : "s"}`);
  if (seconds % 60 > 0) parts.push(`${seconds % 60} second${seconds % 60 === 1 ? "" : "s"}`);

  return parts.join(" ") || "0 seconds";
}

export function connectionAddress(connection: StoredRedisConnection): string {
  if (connection.topology === "standalone")
    return `${connection.host}:${connection.port} · DB ${connection.db}`;
  if (connection.topology === "sentinel")
    return `sentinel · ${connection.nodes} · ${connection.masterName} · DB ${connection.db}`;
  return `${connection.topology} · ${connection.nodes}`;
}

export function serverLabel(value: string | null): string {
  return value ?? "—";
}
