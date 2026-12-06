import type {
  RedisKeyEntry,
  StoredRedisConnection,
} from "../../../../shared/types";
import { REDIS_MAX_LOADED_KEYS } from "./constants";

const keyCollator = new Intl.Collator();

function compareKeys(a: string, b: string): number {
  return keyCollator.compare(a, b);
}

export function mergeKeyPages(
  previous: RedisKeyEntry[],
  next: RedisKeyEntry[],
): RedisKeyEntry[] {
  const fresh = [
    ...new Map(next.map((entry) => [entry.key, entry])).values(),
  ].sort((a, b) => compareKeys(a.key, b.key));
  const merged: RedisKeyEntry[] = [];
  let oldIndex = 0;
  let newIndex = 0;
  while (oldIndex < previous.length && newIndex < fresh.length) {
    const oldEntry = previous[oldIndex];
    const newEntry = fresh[newIndex];
    const order = compareKeys(oldEntry.key, newEntry.key);
    if (order < 0) {
      merged.push(oldEntry);
      oldIndex += 1;
    } else if (order > 0) {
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

export interface TtlBreakdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/** Split a millisecond duration into whole day/hour/minute/second parts. */
export function breakdownTtl(ttlMs: number): TtlBreakdown {
  const totalSeconds = Math.floor(Math.max(0, ttlMs) / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const totalHours = Math.floor(totalMinutes / 60);
  return {
    days: Math.floor(totalHours / 24),
    hours: totalHours % 24,
    minutes: totalMinutes % 60,
    seconds: totalSeconds % 60,
  };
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

  const { days, hours, minutes, seconds } = breakdownTtl(ttlMs);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} day${days === 1 ? "" : "s"}`);
  if (hours > 0) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (minutes > 0) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  if (seconds > 0) parts.push(`${seconds} second${seconds === 1 ? "" : "s"}`);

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
