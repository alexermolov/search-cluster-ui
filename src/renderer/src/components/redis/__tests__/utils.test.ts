import { describe, expect, it } from "vitest";
import type { RedisKeyEntry, StoredRedisConnection } from "../../../../../shared/types";
import { REDIS_MAX_LOADED_KEYS } from "../constants";
import {
  breakdownTtl,
  connectionAddress,
  formatTtl,
  formatTtlHuman,
  formatUptime,
  mergeKeyPages,
  serverLabel,
} from "../utils";

function entry(key: string, ttlMs = -1): RedisKeyEntry {
  return { key, type: "string", ttlMs };
}

function connection(
  overrides: Partial<StoredRedisConnection>,
): StoredRedisConnection {
  return {
    id: "conn-1",
    name: "Local",
    topology: "standalone",
    host: "localhost",
    port: 6379,
    db: 0,
    nodes: "localhost:6379",
    masterName: "mymaster",
    username: "",
    password: "",
    sentinelUsername: "",
    sentinelPassword: "",
    tls: { enabled: false, rejectUnauthorized: true, ca: "", cert: "", key: "" },
    timeoutMs: 10_000,
    separator: ":",
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe("mergeKeyPages", () => {
  it("sorts and merges two disjoint pages", () => {
    const merged = mergeKeyPages([entry("b"), entry("d")], [entry("a"), entry("c")]);
    expect(merged.map((e) => e.key)).toEqual(["a", "b", "c", "d"]);
  });

  it("lets the incoming page win when keys collide", () => {
    const merged = mergeKeyPages(
      [entry("a", -1), entry("b", -1)],
      [entry("a", 5000)],
    );
    expect(merged).toEqual([entry("a", 5000), entry("b", -1)]);
  });

  it("de-duplicates the incoming page keeping the last occurrence", () => {
    const merged = mergeKeyPages([], [entry("x", 1), entry("x", 2)]);
    expect(merged).toEqual([entry("x", 2)]);
  });

  it("caps the merged result at REDIS_MAX_LOADED_KEYS", () => {
    const next = Array.from({ length: REDIS_MAX_LOADED_KEYS + 100 }, (_, i) =>
      entry(`k${String(i).padStart(5, "0")}`),
    );
    expect(mergeKeyPages([], next)).toHaveLength(REDIS_MAX_LOADED_KEYS);
  });

  it("does not mutate the inputs", () => {
    const previous = [entry("b")];
    const next = [entry("a")];
    mergeKeyPages(previous, next);
    expect(previous).toEqual([entry("b")]);
    expect(next).toEqual([entry("a")]);
  });
});

describe("formatUptime", () => {
  it("renders an em dash for null", () => {
    expect(formatUptime(null)).toBe("—");
  });

  it("formats minutes only", () => {
    expect(formatUptime(0)).toBe("0m");
    expect(formatUptime(59)).toBe("0m");
    expect(formatUptime(60)).toBe("1m");
  });

  it("formats hours and minutes", () => {
    expect(formatUptime(3600)).toBe("1h 0m");
    expect(formatUptime(3661)).toBe("1h 1m");
  });

  it("formats days, hours and minutes", () => {
    expect(formatUptime(86400)).toBe("1d 0h 0m");
    expect(formatUptime(90061)).toBe("1d 1h 1m");
  });
});

describe("breakdownTtl", () => {
  it("returns all zeroes for non-positive values", () => {
    expect(breakdownTtl(0)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
    expect(breakdownTtl(-1000)).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    });
  });

  it("splits milliseconds into whole parts", () => {
    expect(breakdownTtl(1000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
    expect(breakdownTtl(90_061_000)).toEqual({
      days: 1,
      hours: 1,
      minutes: 1,
      seconds: 1,
    });
  });

  it("floors fractional seconds", () => {
    expect(breakdownTtl(1999)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
  });
});

describe("formatTtl", () => {
  it("handles the special sentinel values", () => {
    expect(formatTtl(-1)).toBe("Persistent");
    expect(formatTtl(-2)).toBe("Expired");
  });

  it("picks a unit based on magnitude", () => {
    expect(formatTtl(0)).toBe("0 ms");
    expect(formatTtl(999)).toBe("999 ms");
    expect(formatTtl(1500)).toBe("1.5 s");
    expect(formatTtl(60_000)).toBe("1 m");
    expect(formatTtl(3_600_000)).toBe("1 h");
    expect(formatTtl(86_400_000)).toBe("1 d");
  });
});

describe("formatTtlHuman", () => {
  it("handles the special sentinel values", () => {
    expect(formatTtlHuman(-1)).toBe("Never expires");
    expect(formatTtlHuman(-2)).toBe("Key has expired");
  });

  it("renders milliseconds below one second", () => {
    expect(formatTtlHuman(0)).toBe("0 ms");
    expect(formatTtlHuman(500)).toBe("500 ms");
  });

  it("renders singular and plural parts", () => {
    expect(formatTtlHuman(1000)).toBe("1 second");
    expect(formatTtlHuman(2000)).toBe("2 seconds");
    expect(formatTtlHuman(60_000)).toBe("1 minute");
    expect(formatTtlHuman(3_600_000)).toBe("1 hour");
    expect(formatTtlHuman(172_800_000)).toBe("2 days");
    expect(formatTtlHuman(90_061_000)).toBe(
      "1 day 1 hour 1 minute 1 second",
    );
  });
});

describe("connectionAddress", () => {
  it("formats standalone connections", () => {
    expect(connectionAddress(connection({ host: "redis", port: 6380, db: 3 }))).toBe(
      "redis:6380 · DB 3",
    );
  });

  it("formats sentinel connections", () => {
    expect(
      connectionAddress(
        connection({
          topology: "sentinel",
          nodes: "s1:26379,s2:26379",
          masterName: "mymaster",
          db: 2,
        }),
      ),
    ).toBe("sentinel · s1:26379,s2:26379 · mymaster · DB 2");
  });

  it("formats cluster connections", () => {
    expect(
      connectionAddress(
        connection({ topology: "cluster", nodes: "n1:6379,n2:6379" }),
      ),
    ).toBe("cluster · n1:6379,n2:6379");
  });
});

describe("serverLabel", () => {
  it("falls back to an em dash", () => {
    expect(serverLabel(null)).toBe("—");
    expect(serverLabel("1.2M")).toBe("1.2M");
  });
});
