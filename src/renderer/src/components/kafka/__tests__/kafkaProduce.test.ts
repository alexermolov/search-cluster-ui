import { describe, expect, it } from "vitest";
import type {
  AvroProfile,
  KafkaProduceHistoryEntry,
  ProtobufProfile,
  ThriftProfile,
} from "../../../../../shared/types";
import {
  formatChangePatch,
  historyToProduceDraft,
  isBinaryLikeFormat,
  isJsonLikeFormat,
  produceDraftToHistory,
  resolveProducePayload,
  validateProduceValue,
  type ProduceDraftShape,
  type ProduceDraftSnapshot,
} from "../kafkaProduce";

function draft(overrides: Partial<ProduceDraftShape> = {}): ProduceDraftShape {
  return {
    format: "json",
    value: "{}",
    thriftProfileId: "",
    avroProfileId: "",
    protobufProfileId: "",
    ...overrides,
  };
}

const thriftProfile: ThriftProfile = {
  id: "t1",
  name: "User",
  idl: "struct User {}",
  structName: "User",
  protocol: "compact",
};
const avroProfile: AvroProfile = {
  id: "a1",
  name: "User",
  schema: '{"type":"record","name":"User"}',
};
const protobufProfile: ProtobufProfile = {
  id: "p1",
  name: "User",
  proto: "message User {}",
  messageName: "User",
};

describe("isJsonLikeFormat", () => {
  it("covers json and the schema-driven formats", () => {
    expect(isJsonLikeFormat("json")).toBe(true);
    expect(isJsonLikeFormat("thrift")).toBe(true);
    expect(isJsonLikeFormat("avro")).toBe(true);
    expect(isJsonLikeFormat("protobuf")).toBe(true);
  });

  it("is false for raw and binary formats", () => {
    expect(isJsonLikeFormat("raw")).toBe(false);
    expect(isJsonLikeFormat("base64")).toBe(false);
    expect(isJsonLikeFormat("hex")).toBe(false);
  });
});

describe("isBinaryLikeFormat", () => {
  it("is true only for base64 and hex", () => {
    expect(isBinaryLikeFormat("base64")).toBe(true);
    expect(isBinaryLikeFormat("hex")).toBe(true);
    expect(isBinaryLikeFormat("json")).toBe(false);
    expect(isBinaryLikeFormat("raw")).toBe(false);
  });
});

describe("formatChangePatch", () => {
  it("clears the value when switching between JSON-like and binary formats", () => {
    expect(formatChangePatch("json", "base64")).toEqual({
      format: "base64",
      value: "",
    });
    expect(formatChangePatch("hex", "avro")).toEqual({
      format: "avro",
      value: "",
    });
  });

  it("keeps the value when the value representation stays compatible", () => {
    expect(formatChangePatch("json", "thrift")).toEqual({ format: "thrift" });
    expect(formatChangePatch("base64", "hex")).toEqual({ format: "hex" });
    expect(formatChangePatch("json", "raw")).toEqual({ format: "raw" });
    expect(formatChangePatch("raw", "json")).toEqual({ format: "json" });
  });
});

describe("validateProduceValue", () => {
  it("accepts any value for the raw format", () => {
    expect(validateProduceValue(draft({ format: "raw", value: "" }))).toBeNull();
    expect(
      validateProduceValue(draft({ format: "raw", value: "not json" })),
    ).toBeNull();
  });

  it("requires valid JSON for JSON-like formats", () => {
    expect(
      validateProduceValue(draft({ format: "json", value: "{ bad" })),
    ).toBe("Message value must be valid JSON");
    expect(
      validateProduceValue(draft({ format: "thrift", value: "" })),
    ).toBe("Message value must be valid JSON");
    expect(
      validateProduceValue(draft({ format: "avro", value: '{"a":1}' })),
    ).toBeNull();
  });

  it("validates base64 input", () => {
    expect(
      validateProduceValue(draft({ format: "base64", value: "   " })),
    ).toBe("Message value is required");
    expect(
      validateProduceValue(draft({ format: "base64", value: "aGVsbG8=" })),
    ).toBeNull();
    expect(
      validateProduceValue(draft({ format: "base64", value: "!!!!" })),
    ).toBe("Message value must be valid Base64");
  });

  it("validates hex input", () => {
    expect(validateProduceValue(draft({ format: "hex", value: "" }))).toBe(
      "Message value is required",
    );
    expect(validateProduceValue(draft({ format: "hex", value: "abc" }))).toBe(
      "Hex value must have an even number of digits",
    );
    expect(validateProduceValue(draft({ format: "hex", value: "zz" }))).toBe(
      "Message value must be valid hex",
    );
    expect(
      validateProduceValue(draft({ format: "hex", value: "68 65 6c" })),
    ).toBeNull();
  });
});

describe("resolveProducePayload", () => {
  const catalog = {
    profiles: [thriftProfile],
    avroProfiles: [avroProfile],
    protobufProfiles: [protobufProfile],
  };

  it("returns an empty payload for formats without a schema", () => {
    expect(resolveProducePayload(draft({ format: "json" }), catalog)).toEqual({
      error: null,
      payload: {},
    });
  });

  it("resolves a Thrift profile", () => {
    const result = resolveProducePayload(
      draft({ format: "thrift", thriftProfileId: "t1" }),
      catalog,
    );
    expect(result.error).toBeNull();
    expect(result.payload.thrift).toEqual({
      idl: "struct User {}",
      structName: "User",
      protocol: "compact",
    });
  });

  it("reports missing / unknown Thrift profiles", () => {
    expect(
      resolveProducePayload(draft({ format: "thrift" }), catalog).error,
    ).toBe("Please select a Thrift profile");
    expect(
      resolveProducePayload(
        draft({ format: "thrift", thriftProfileId: "missing" }),
        catalog,
      ).error,
    ).toBe("Selected Thrift profile not found");
  });

  it("resolves an Avro profile", () => {
    const result = resolveProducePayload(
      draft({ format: "avro", avroProfileId: "a1" }),
      catalog,
    );
    expect(result.payload.avro).toEqual({ schema: avroProfile.schema });
  });

  it("reports missing / unknown Avro profiles", () => {
    expect(
      resolveProducePayload(draft({ format: "avro" }), catalog).error,
    ).toBe("Please select an Avro profile");
    expect(
      resolveProducePayload(
        draft({ format: "avro", avroProfileId: "nope" }),
        catalog,
      ).error,
    ).toBe("Selected Avro profile not found");
  });

  it("resolves a Protobuf profile", () => {
    const result = resolveProducePayload(
      draft({ format: "protobuf", protobufProfileId: "p1" }),
      catalog,
    );
    expect(result.payload.protobuf).toEqual({
      proto: "message User {}",
      messageName: "User",
    });
  });

  it("reports missing / unknown Protobuf profiles", () => {
    expect(
      resolveProducePayload(draft({ format: "protobuf" }), catalog).error,
    ).toBe("Please select a Protobuf profile");
    expect(
      resolveProducePayload(
        draft({ format: "protobuf", protobufProfileId: "nope" }),
        catalog,
      ).error,
    ).toBe("Selected Protobuf profile not found");
  });
});

function snapshot(
  overrides: Partial<ProduceDraftSnapshot> = {},
): ProduceDraftSnapshot {
  return {
    key: "k1",
    format: "json",
    value: '{"a":1}',
    thriftProfileId: "",
    avroProfileId: "",
    protobufProfileId: "",
    headers: [{ key: "trace", value: "abc" }],
    ...overrides,
  };
}

describe("produceDraftToHistory", () => {
  it("captures the draft and send metadata for the registry", () => {
    const entry = produceDraftToHistory(snapshot(), {
      connectionId: "conn-1",
      topic: "orders",
      kind: "single",
    });
    expect(entry).toEqual({
      connectionId: "conn-1",
      topic: "orders",
      kind: "single",
      key: "k1",
      value: '{"a":1}',
      format: "json",
      headers: { trace: "abc" },
      thriftProfileId: "",
      avroProfileId: "",
      protobufProfileId: "",
    });
  });

  it("normalizes an empty key and empty headers", () => {
    const entry = produceDraftToHistory(
      snapshot({ key: "", headers: [{ key: "  ", value: "x" }] }),
      { connectionId: "conn-1", topic: "orders", kind: "single" },
    );
    expect(entry.key).toBeNull();
    expect(entry.headers).toEqual({});
  });

  it("includes batch settings for batch requests", () => {
    const entry = produceDraftToHistory(snapshot(), {
      connectionId: "conn-1",
      topic: "orders",
      kind: "batch",
      count: 1000,
      threads: 4,
      batchSize: 250,
    });
    expect(entry).toMatchObject({
      kind: "batch",
      count: 1000,
      threads: 4,
      batchSize: 250,
    });
  });
});

describe("historyToProduceDraft", () => {
  const entry: KafkaProduceHistoryEntry = {
    connectionId: "conn-1",
    topic: "orders",
    kind: "single",
    key: "k1",
    value: '{"a":1}',
    format: "avro",
    headers: { trace: "abc", region: "eu" },
    thriftProfileId: "",
    avroProfileId: "a1",
    protobufProfileId: "",
    sentCount: 3,
    updatedAt: 1,
  };

  it("restores key, format, value, profiles and headers", () => {
    expect(historyToProduceDraft(entry)).toEqual({
      key: "k1",
      format: "avro",
      value: '{"a":1}',
      thriftProfileId: "",
      avroProfileId: "a1",
      protobufProfileId: "",
      headers: [
        { key: "trace", value: "abc" },
        { key: "region", value: "eu" },
      ],
    });
  });

  it("falls back to an empty key and no headers", () => {
    const restored = historyToProduceDraft({
      ...entry,
      key: null,
      headers: {},
    });
    expect(restored.key).toBe("");
    expect(restored.headers).toEqual([]);
  });
});
