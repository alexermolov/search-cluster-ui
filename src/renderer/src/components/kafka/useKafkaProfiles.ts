import { useEffect, useMemo, useState } from "react";
import type { AvroProfile, ProtobufProfile, ThriftProfile } from "../../../../shared/types";
import { api } from "../../api";
import type { DecodeConfig, DecodeFormat } from "./KafkaMessageAccordion";
import { useLocalStorageState } from "../../useLocalStorageState";

const IDENTITY = (value: string): string => value;

function parseDecodeFormat(raw: string): DecodeFormat {
  return raw === "avro" || raw === "protobuf" ? raw : "thrift";
}

/**
 * Owns the three decode profile collections (Thrift/Avro/Protobuf) together with
 * their persisted selection state, and derives the active `DecodeConfig`.
 */
export function useKafkaProfiles() {
  const [profiles, setProfiles] = useLocalStorageState<ThriftProfile[]>(
    "kafka-thrift-profiles",
    [],
  );
  const [avroProfiles, setAvroProfiles] = useLocalStorageState<AvroProfile[]>(
    "kafka-avro-profiles",
    [],
  );
  const [protobufProfiles, setProtobufProfiles] =
    useLocalStorageState<ProtobufProfile[]>("kafka-protobuf-profiles", []);

  const [selectedProfileId, setSelectedProfileId] = useLocalStorageState<string>(
    "kafka-thrift-selected-profile-id",
    "",
    { parse: IDENTITY, serialize: IDENTITY },
  );
  const [selectedStructName, setSelectedStructName] =
    useLocalStorageState<string>("kafka-thrift-selected-struct", "", {
      parse: IDENTITY,
      serialize: IDENTITY,
    });
  const [decodeFormat, setDecodeFormat] = useLocalStorageState<DecodeFormat>(
    "kafka-decode-format",
    "thrift",
    { parse: parseDecodeFormat, serialize: IDENTITY },
  );
  const [selectedAvroProfileId, setSelectedAvroProfileId] =
    useLocalStorageState<string>("kafka-avro-selected-profile-id", "", {
      parse: IDENTITY,
      serialize: IDENTITY,
    });
  const [selectedProtobufProfileId, setSelectedProtobufProfileId] =
    useLocalStorageState<string>("kafka-protobuf-selected-profile-id", "", {
      parse: IDENTITY,
      serialize: IDENTITY,
    });

  const [profileStructs, setProfileStructs] = useState<string[]>([]);
  const [loadingProfileStructs, setLoadingProfileStructs] = useState(false);

  useEffect(() => {
    if (!selectedProfileId) {
      setProfileStructs([]);
      return;
    }
    const profile = profiles.find((p) => p.id === selectedProfileId);
    if (!profile) {
      setProfileStructs([]);
      return;
    }
    setLoadingProfileStructs(true);
    api
      .parseThriftIDL(profile.idl)
      .then((names) => {
        setProfileStructs(names);
        setSelectedStructName((prev) => {
          if (names.includes(prev)) return prev;
          return profile.structName && names.includes(profile.structName)
            ? profile.structName
            : names.length === 1
              ? names[0]
              : "";
        });
      })
      .catch(() => {
        setProfileStructs([]);
      })
      .finally(() => setLoadingProfileStructs(false));
  }, [selectedProfileId, profiles, setSelectedStructName]);

  const decoder = useMemo<DecodeConfig | null>(() => {
    if (decodeFormat === "thrift") {
      const profile = profiles.find((p) => p.id === selectedProfileId);
      if (!profile || !selectedStructName) return null;
      return {
        format: "thrift",
        idl: profile.idl,
        structName: selectedStructName,
        protocol: profile.protocol ?? "binary",
      };
    }
    if (decodeFormat === "avro") {
      const profile = avroProfiles.find((p) => p.id === selectedAvroProfileId);
      if (!profile) return null;
      return { format: "avro", schema: profile.schema };
    }
    const profile = protobufProfiles.find(
      (p) => p.id === selectedProtobufProfileId,
    );
    if (!profile || !profile.messageName) return null;
    return {
      format: "protobuf",
      proto: profile.proto,
      messageName: profile.messageName,
    };
  }, [
    decodeFormat,
    profiles,
    selectedProfileId,
    selectedStructName,
    avroProfiles,
    selectedAvroProfileId,
    protobufProfiles,
    selectedProtobufProfileId,
  ]);

  return {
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
  };
}
