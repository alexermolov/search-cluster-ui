import type {
  AvroProfile,
  KafkaProduceHistoryEntry,
  KafkaProduceHistoryInput,
  KafkaProduceKind,
  ProtobufProfile,
  ThriftProfile,
} from "../../../../shared/types";
import {
  headersToRecord,
  recordToHeaders,
  type KafkaHeader,
} from "./KafkaHeadersEditor";

export type ProduceFormat =
  | "raw"
  | "json"
  | "base64"
  | "hex"
  | "thrift"
  | "avro"
  | "protobuf";

export interface ProduceDraftShape {
  format: ProduceFormat;
  value: string;
  thriftProfileId: string;
  avroProfileId: string;
  protobufProfileId: string;
}

/** Draft fields needed to record or restore a produce request. */
export interface ProduceDraftSnapshot extends ProduceDraftShape {
  key: string;
  headers: KafkaHeader[];
}

/** Builds the registry payload for a draft sent to one topic. */
export function produceDraftToHistory(
  draft: ProduceDraftSnapshot,
  {
    connectionId,
    topic,
    kind,
    count,
    threads,
    batchSize,
  }: {
    connectionId: string;
    topic: string;
    kind: KafkaProduceKind;
    count?: number;
    threads?: number;
    batchSize?: number;
  },
): KafkaProduceHistoryInput {
  return {
    connectionId,
    topic,
    kind,
    key: draft.key || null,
    value: draft.value,
    format: draft.format,
    headers: headersToRecord(draft.headers) ?? {},
    thriftProfileId: draft.thriftProfileId,
    avroProfileId: draft.avroProfileId,
    protobufProfileId: draft.protobufProfileId,
    ...(count !== undefined ? { count } : {}),
    ...(threads !== undefined ? { threads } : {}),
    ...(batchSize !== undefined ? { batchSize } : {}),
  };
}

/** Restores a registry entry into a produce draft. */
export function historyToProduceDraft(
  entry: KafkaProduceHistoryEntry,
): ProduceDraftSnapshot {
  return {
    key: entry.key ?? "",
    format: entry.format,
    value: entry.value,
    thriftProfileId: entry.thriftProfileId ?? "",
    avroProfileId: entry.avroProfileId ?? "",
    protobufProfileId: entry.protobufProfileId ?? "",
    headers: recordToHeaders(entry.headers),
  };
}

export interface ProducePayload {
  thrift?: {
    idl: string;
    structName: string;
    protocol?: "binary" | "compact";
  };
  avro?: { schema: string };
  protobuf?: { proto: string; messageName: string };
}

export function isJsonLikeFormat(format: ProduceFormat): boolean {
  return (
    format === "json" ||
    format === "thrift" ||
    format === "avro" ||
    format === "protobuf"
  );
}

export function isBinaryLikeFormat(format: ProduceFormat): boolean {
  return format === "base64" || format === "hex";
}

/**
 * Computes the draft patch when the format changes. The value is cleared when
 * switching between JSON-like and binary-like formats, since the existing
 * payload would be invalid in the new format.
 */
export function formatChangePatch(
  from: ProduceFormat,
  to: ProduceFormat,
): { format: ProduceFormat; value?: "" } {
  if (
    (isJsonLikeFormat(from) && isBinaryLikeFormat(to)) ||
    (isBinaryLikeFormat(from) && isJsonLikeFormat(to))
  ) {
    return { format: to, value: "" };
  }
  return { format: to };
}

/** Returns a validation error for the current value, or `null` when valid. */
export function validateProduceValue(draft: ProduceDraftShape): string | null {
  if (isJsonLikeFormat(draft.format)) {
    try {
      JSON.parse(draft.value);
    } catch {
      return "Message value must be valid JSON";
    }
  }
  if (draft.format === "base64") {
    const b = draft.value.trim();
    if (!b) return "Message value is required";
    try {
      atob(b.replace(/\s/g, ""));
    } catch {
      return "Message value must be valid Base64";
    }
  }
  if (draft.format === "hex") {
    if (!draft.value.trim()) return "Message value is required";
    const hex = draft.value.trim().replace(/\s+/g, "");
    if (hex.length % 2 !== 0) {
      return "Hex value must have an even number of digits";
    }
    if (!/^[0-9a-fA-F]+$/.test(hex)) {
      return "Message value must be valid hex";
    }
  }
  return null;
}

/**
 * Resolves the selected profile into the serialization payload for the current
 * format. Returns an error message when the format requires a profile that is
 * missing.
 */
export function resolveProducePayload(
  draft: ProduceDraftShape,
  {
    profiles,
    avroProfiles,
    protobufProfiles,
  }: {
    profiles: ThriftProfile[];
    avroProfiles: AvroProfile[];
    protobufProfiles: ProtobufProfile[];
  },
): { error: string | null; payload: ProducePayload } {
  const payload: ProducePayload = {};
  if (draft.format === "thrift") {
    if (!draft.thriftProfileId) {
      return { error: "Please select a Thrift profile", payload };
    }
    const profile = profiles.find((p) => p.id === draft.thriftProfileId);
    if (!profile) {
      return { error: "Selected Thrift profile not found", payload };
    }
    payload.thrift = {
      idl: profile.idl,
      structName: profile.structName,
      protocol: profile.protocol,
    };
  }
  if (draft.format === "avro") {
    if (!draft.avroProfileId) {
      return { error: "Please select an Avro profile", payload };
    }
    const profile = avroProfiles.find((p) => p.id === draft.avroProfileId);
    if (!profile) {
      return { error: "Selected Avro profile not found", payload };
    }
    payload.avro = { schema: profile.schema };
  }
  if (draft.format === "protobuf") {
    if (!draft.protobufProfileId) {
      return { error: "Please select a Protobuf profile", payload };
    }
    const profile = protobufProfiles.find(
      (p) => p.id === draft.protobufProfileId,
    );
    if (!profile) {
      return { error: "Selected Protobuf profile not found", payload };
    }
    payload.protobuf = {
      proto: profile.proto,
      messageName: profile.messageName,
    };
  }
  return { error: null, payload };
}
