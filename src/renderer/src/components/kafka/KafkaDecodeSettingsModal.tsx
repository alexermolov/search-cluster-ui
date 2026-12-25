import { useState, useEffect, useCallback } from "react";
import type {
  AvroProfile,
  ProtobufProfile,
  ThriftProfile,
} from "../../../../shared/types";
import { api, errorMessage } from "../../api";
import type { DecodeFormat } from "./KafkaMessageAccordion";
import { generateId } from "./profileUtils";

const DECODE_FORMAT_LABELS: Record<DecodeFormat, string> = {
  thrift: "Thrift",
  avro: "Avro",
  protobuf: "Protobuf",
};

interface Props {
  format: DecodeFormat;
  onFormatChange: (format: DecodeFormat) => void;

  thriftProfiles: ThriftProfile[];
  onThriftProfilesChange: (profiles: ThriftProfile[]) => void;
  selectedThriftProfileId: string;
  onSelectThriftProfile: (id: string) => void;
  selectedStructName: string;
  onSelectStruct: (name: string) => void;
  loadingStructs: boolean;
  structNames: string[];

  avroProfiles: AvroProfile[];
  onAvroProfilesChange: (profiles: AvroProfile[]) => void;
  selectedAvroProfileId: string;
  onSelectAvroProfile: (id: string) => void;

  protobufProfiles: ProtobufProfile[];
  onProtobufProfilesChange: (profiles: ProtobufProfile[]) => void;
  selectedProtobufProfileId: string;
  onSelectProtobufProfile: (id: string) => void;

  onClose: () => void;
}

export function KafkaDecodeSettingsModal({
  format,
  onFormatChange,
  thriftProfiles,
  onThriftProfilesChange,
  selectedThriftProfileId,
  onSelectThriftProfile,
  selectedStructName,
  onSelectStruct,
  loadingStructs,
  structNames,
  avroProfiles,
  onAvroProfilesChange,
  selectedAvroProfileId,
  onSelectAvroProfile,
  protobufProfiles,
  onProtobufProfilesChange,
  selectedProtobufProfileId,
  onSelectProtobufProfile,
  onClose,
}: Props) {
  const [editingFormat, setEditingFormat] = useState<DecodeFormat | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Thrift editing state
  const [thriftName, setThriftName] = useState("");
  const [thriftIdl, setThriftIdl] = useState("");
  const [thriftStructs, setThriftStructs] = useState<string[]>([]);
  const [thriftStructName, setThriftStructName] = useState("");
  const [thriftProtocol, setThriftProtocol] = useState<"binary" | "compact">(
    "binary",
  );
  const [thriftParsing, setThriftParsing] = useState(false);
  const [thriftParseError, setThriftParseError] = useState<string | null>(null);

  // Avro editing state
  const [avroName, setAvroName] = useState("");
  const [avroSchema, setAvroSchema] = useState("");
  const [avroParsing, setAvroParsing] = useState(false);
  const [avroParseError, setAvroParseError] = useState<string | null>(null);

  // Protobuf editing state
  const [protobufName, setProtobufName] = useState("");
  const [protobufProto, setProtobufProto] = useState("");
  const [protobufMessages, setProtobufMessages] = useState<string[]>([]);
  const [protobufMessageName, setProtobufMessageName] = useState("");
  const [protobufParsing, setProtobufParsing] = useState(false);
  const [protobufParseError, setProtobufParseError] = useState<string | null>(
    null,
  );

  const parseThriftIdl = useCallback(
    async (value: string, preferredStruct?: string) => {
      if (!value.trim()) {
        setThriftStructs([]);
        setThriftParseError(null);
        return;
      }
      setThriftParsing(true);
      setThriftParseError(null);
      try {
        const names = await api.parseThriftIDL(value);
        setThriftStructs(names);
        setThriftStructName((prev) => {
          if (names.includes(prev)) return prev;
          return preferredStruct && names.includes(preferredStruct)
            ? preferredStruct
            : names.length === 1
              ? names[0]
              : "";
        });
      } catch (e: unknown) {
        setThriftStructs([]);
        setThriftParseError(errorMessage(e));
      } finally {
        setThriftParsing(false);
      }
    },
    [],
  );

  const parseAvroSchema = useCallback(async (value: string) => {
    if (!value.trim()) {
      setAvroParseError(null);
      return;
    }
    setAvroParsing(true);
    setAvroParseError(null);
    try {
      await api.parseAvroSchema(value);
      setAvroParseError(null);
    } catch (e: unknown) {
      setAvroParseError(errorMessage(e));
    } finally {
      setAvroParsing(false);
    }
  }, []);

  const parseProtobufProto = useCallback(
    async (value: string, preferredMessage?: string) => {
      if (!value.trim()) {
        setProtobufMessages([]);
        setProtobufParseError(null);
        return;
      }
      setProtobufParsing(true);
      setProtobufParseError(null);
      try {
        const names = await api.parseProtobufProto(value);
        setProtobufMessages(names);
        setProtobufMessageName((prev) => {
          if (names.includes(prev)) return prev;
          return preferredMessage && names.includes(preferredMessage)
            ? preferredMessage
            : names.length === 1
              ? names[0]
              : "";
        });
      } catch (e: unknown) {
        setProtobufMessages([]);
        setProtobufParseError(errorMessage(e));
      } finally {
        setProtobufParsing(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (editingFormat === "thrift") {
      const profile = editingId
        ? (thriftProfiles.find((p) => p.id === editingId) ?? null)
        : null;
      setThriftName(profile?.name ?? "");
      setThriftIdl(profile?.idl ?? "");
      setThriftStructName(profile?.structName ?? "");
      setThriftProtocol(profile?.protocol ?? "binary");
      setThriftStructs([]);
      setThriftParseError(null);
      if (profile) {
        void parseThriftIdl(profile.idl, profile.structName);
      }
    } else if (editingFormat === "avro") {
      const profile = editingId
        ? (avroProfiles.find((p) => p.id === editingId) ?? null)
        : null;
      setAvroName(profile?.name ?? "");
      setAvroSchema(profile?.schema ?? "");
      setAvroParseError(null);
    } else if (editingFormat === "protobuf") {
      const profile = editingId
        ? (protobufProfiles.find((p) => p.id === editingId) ?? null)
        : null;
      setProtobufName(profile?.name ?? "");
      setProtobufProto(profile?.proto ?? "");
      setProtobufMessageName(profile?.messageName ?? "");
      setProtobufMessages([]);
      setProtobufParseError(null);
      if (profile) {
        void parseProtobufProto(profile.proto, profile.messageName);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingFormat, editingId, thriftProfiles, avroProfiles, protobufProfiles]);

  function startNew() {
    setEditingFormat(format);
    setEditingId(null);
  }

  function startEdit(id: string) {
    setEditingFormat(format);
    setEditingId(id);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditingFormat(null);
  }

  function handleFormatChange(next: DecodeFormat) {
    onFormatChange(next);
    setEditingId(null);
    setEditingFormat(null);
  }

  function saveThrift() {
    if (!thriftName.trim() || !thriftIdl.trim() || !thriftStructName) return;
    const updated: ThriftProfile = {
      id: editingId || generateId(),
      name: thriftName.trim(),
      idl: thriftIdl.trim(),
      structName: thriftStructName,
      protocol: thriftProtocol,
    };
    if (editingId && thriftProfiles.find((p) => p.id === editingId)) {
      onThriftProfilesChange(
        thriftProfiles.map((p) => (p.id === editingId ? updated : p)),
      );
    } else {
      onThriftProfilesChange([...thriftProfiles, updated]);
    }
    cancelEdit();
  }

  function saveAvro() {
    if (!avroName.trim() || !avroSchema.trim()) return;
    const updated: AvroProfile = {
      id: editingId || generateId(),
      name: avroName.trim(),
      schema: avroSchema.trim(),
    };
    if (editingId && avroProfiles.find((p) => p.id === editingId)) {
      onAvroProfilesChange(
        avroProfiles.map((p) => (p.id === editingId ? updated : p)),
      );
    } else {
      onAvroProfilesChange([...avroProfiles, updated]);
    }
    cancelEdit();
  }

  function saveProtobuf() {
    if (!protobufName.trim() || !protobufProto.trim() || !protobufMessageName)
      return;
    const updated: ProtobufProfile = {
      id: editingId || generateId(),
      name: protobufName.trim(),
      proto: protobufProto.trim(),
      messageName: protobufMessageName,
    };
    if (editingId && protobufProfiles.find((p) => p.id === editingId)) {
      onProtobufProfilesChange(
        protobufProfiles.map((p) => (p.id === editingId ? updated : p)),
      );
    } else {
      onProtobufProfilesChange([...protobufProfiles, updated]);
    }
    cancelEdit();
  }

  function handleSave() {
    if (editingFormat === "thrift") saveThrift();
    else if (editingFormat === "avro") saveAvro();
    else if (editingFormat === "protobuf") saveProtobuf();
  }

  function canSave(): boolean {
    if (editingFormat === "thrift")
      return (
        !!thriftName.trim() &&
        !!thriftIdl.trim() &&
        !!thriftStructName &&
        !thriftParseError
      );
    if (editingFormat === "avro")
      return !!avroName.trim() && !!avroSchema.trim() && !avroParseError;
    if (editingFormat === "protobuf")
      return (
        !!protobufName.trim() &&
        !!protobufProto.trim() &&
        !!protobufMessageName &&
        !protobufParseError
      );
    return false;
  }

  function removeProfile(id: string) {
    if (format === "thrift") {
      onThriftProfilesChange(thriftProfiles.filter((p) => p.id !== id));
      if (selectedThriftProfileId === id) onSelectThriftProfile("");
    } else if (format === "avro") {
      onAvroProfilesChange(avroProfiles.filter((p) => p.id !== id));
      if (selectedAvroProfileId === id) onSelectAvroProfile("");
    } else if (format === "protobuf") {
      onProtobufProfilesChange(protobufProfiles.filter((p) => p.id !== id));
      if (selectedProtobufProfileId === id) onSelectProtobufProfile("");
    }
    if (editingId === id) cancelEdit();
  }

  const activeProfiles =
    format === "thrift"
      ? thriftProfiles
      : format === "avro"
        ? avroProfiles
        : protobufProfiles;

  const profileEmptyText =
    format === "thrift"
      ? 'No profiles yet. Click "New profile" to create one.'
      : format === "avro"
        ? 'No schemas yet. Click "New schema" to create one.'
        : 'No contracts yet. Click "New contract" to create one.';

  const newButtonLabel =
    format === "avro" ? "New schema" : format === "protobuf" ? "New contract" : "New profile";

  const activeProfileId =
    format === "thrift"
      ? selectedThriftProfileId
      : format === "avro"
        ? selectedAvroProfileId
        : selectedProtobufProfileId;

  const profileSelectPlaceholder =
    format === "thrift"
      ? thriftProfiles.length
        ? "Select profile…"
        : "No profiles"
      : format === "avro"
        ? avroProfiles.length
          ? "Select schema…"
          : "No schemas"
        : protobufProfiles.length
          ? "Select message…"
          : "No contracts";

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal kafka-profiles-modal">
        <h2>Decode settings</h2>

        {editingFormat === null ? (
          <>
            <label className="field">
              <span>Encoding format</span>
              <select
                className="input"
                value={format}
                onChange={(e) =>
                  handleFormatChange(e.target.value as DecodeFormat)
                }
              >
                <option value="thrift">Thrift</option>
                <option value="avro">Avro</option>
                <option value="protobuf">Protobuf</option>
              </select>
            </label>

            <label className="field">
              <span>Active {DECODE_FORMAT_LABELS[format].toLowerCase()} profile</span>
              <select
                className="input"
                value={activeProfileId}
                onChange={(e) => {
                  const id = e.target.value;
                  if (format === "thrift") onSelectThriftProfile(id);
                  else if (format === "avro") onSelectAvroProfile(id);
                  else onSelectProtobufProfile(id);
                }}
                disabled={!activeProfiles.length}
              >
                <option value="">{profileSelectPlaceholder}</option>
                {activeProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            {format === "thrift" && selectedThriftProfileId && (
              <label className="field">
                <span>Struct</span>
                <select
                  className="input"
                  value={selectedStructName}
                  onChange={(e) => onSelectStruct(e.target.value)}
                  disabled={loadingStructs || !structNames.length}
                >
                  <option value="">
                    {loadingStructs ? "Parsing…" : "Select struct…"}
                  </option>
                  {structNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <hr
              style={{
                margin: "16px 0",
                border: "none",
                borderTop: "1px solid var(--border-soft)",
              }}
            />

            {activeProfiles.length === 0 && (
              <div className="muted" style={{ padding: "8px 0" }}>
                {profileEmptyText}
              </div>
            )}

            {activeProfiles.length > 0 && (
              <div className="kafka-profiles-list">
                {activeProfiles.map((profile) => (
                  <div key={profile.id} className="kafka-profile-row">
                    <div className="kafka-profile-info">
                      <strong>{profile.name}</strong>
                      <span className="muted">
                        {format === "thrift"
                          ? `${(profile as ThriftProfile).structName ?? ""} · ${(profile as ThriftProfile).protocol ?? "binary"}`
                          : format === "protobuf"
                            ? (profile as ProtobufProfile).messageName
                            : DECODE_FORMAT_LABELS[format]}
                      </span>
                    </div>
                    <div className="kafka-profile-actions">
                      <button
                        className="btn"
                        onClick={() => startEdit(profile.id)}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-danger"
                        onClick={() => removeProfile(profile.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="modal-footer">
              <button className="btn" onClick={startNew}>
                {newButtonLabel}
              </button>
              <button className="btn btn-primary" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <div className="kafka-profile-form">
            <label className="field">
              <span>Name</span>
              <input
                className="input"
                value={
                  editingFormat === "thrift"
                    ? thriftName
                    : editingFormat === "avro"
                      ? avroName
                      : protobufName
                }
                onChange={(e) => {
                  if (editingFormat === "thrift") setThriftName(e.target.value);
                  else if (editingFormat === "avro")
                    setAvroName(e.target.value);
                  else setProtobufName(e.target.value);
                }}
                placeholder="Profile name"
              />
            </label>

            {editingFormat === "thrift" && (
              <>
                <label className="field">
                  <span>Thrift IDL contract</span>
                  <textarea
                    className="input mono"
                    value={thriftIdl}
                    onChange={(e) => setThriftIdl(e.target.value)}
                    onBlur={() =>
                      void parseThriftIdl(thriftIdl, thriftStructName)
                    }
                    rows={8}
                    placeholder={`struct User {\n  1: required i32 id,\n  2: required string name\n}`}
                    style={{
                      minHeight: "140px",
                      fontFamily: "monospace",
                      fontSize: "12px",
                    }}
                  />
                </label>
                <button
                  className="btn"
                  onClick={() =>
                    void parseThriftIdl(thriftIdl, thriftStructName)
                  }
                  disabled={thriftParsing || !thriftIdl.trim()}
                >
                  {thriftParsing ? "Parsing…" : "Parse structs"}
                </button>
                {thriftParseError && (
                  <div className="banner banner-error" style={{ marginTop: 4 }}>
                    {thriftParseError}
                  </div>
                )}
                {thriftStructs.length > 0 && (
                  <label className="field">
                    <span>Struct / Exception / Union</span>
                    <select
                      className="input"
                      value={thriftStructName}
                      onChange={(e) => setThriftStructName(e.target.value)}
                    >
                      <option value="">— Select —</option>
                      {thriftStructs.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="field">
                  <span>Protocol</span>
                  <select
                    className="input"
                    value={thriftProtocol}
                    onChange={(e) =>
                      setThriftProtocol(
                        e.target.value as "binary" | "compact",
                      )
                    }
                  >
                    <option value="binary">TBinaryProtocol</option>
                    <option value="compact">TCompactProtocol</option>
                  </select>
                </label>
              </>
            )}

            {editingFormat === "avro" && (
              <>
                <label className="field">
                  <span>Avro schema (JSON)</span>
                  <textarea
                    className="input mono"
                    value={avroSchema}
                    onChange={(e) => setAvroSchema(e.target.value)}
                    onBlur={() => void parseAvroSchema(avroSchema)}
                    rows={8}
                    placeholder={`{\n  "type": "record",\n  "name": "User",\n  "fields": [\n    { "name": "id", "type": "long" },\n    { "name": "name", "type": "string" }\n  ]\n}`}
                    style={{
                      minHeight: "140px",
                      fontFamily: "monospace",
                      fontSize: "12px",
                    }}
                  />
                </label>
                <button
                  className="btn"
                  onClick={() => void parseAvroSchema(avroSchema)}
                  disabled={avroParsing || !avroSchema.trim()}
                >
                  {avroParsing ? "Validating…" : "Validate schema"}
                </button>
                {avroParseError && (
                  <div className="banner banner-error" style={{ marginTop: 4 }}>
                    {avroParseError}
                  </div>
                )}
              </>
            )}

            {editingFormat === "protobuf" && (
              <>
                <label className="field">
                  <span>Protobuf contract</span>
                  <textarea
                    className="input mono"
                    value={protobufProto}
                    onChange={(e) => setProtobufProto(e.target.value)}
                    onBlur={() =>
                      void parseProtobufProto(protobufProto, protobufMessageName)
                    }
                    rows={8}
                    placeholder={`syntax = "proto3";\nmessage User {\n  int32 id = 1;\n  string name = 2;\n}`}
                    style={{
                      minHeight: "140px",
                      fontFamily: "monospace",
                      fontSize: "12px",
                    }}
                  />
                </label>
                <button
                  className="btn"
                  onClick={() =>
                    void parseProtobufProto(protobufProto, protobufMessageName)
                  }
                  disabled={protobufParsing || !protobufProto.trim()}
                >
                  {protobufParsing ? "Parsing…" : "Parse messages"}
                </button>
                {protobufParseError && (
                  <div className="banner banner-error" style={{ marginTop: 4 }}>
                    {protobufParseError}
                  </div>
                )}
                {protobufMessages.length > 0 && (
                  <label className="field">
                    <span>Message</span>
                    <select
                      className="input"
                      value={protobufMessageName}
                      onChange={(e) => setProtobufMessageName(e.target.value)}
                    >
                      <option value="">— Select —</option>
                      {protobufMessages.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}

            <div className="modal-footer">
              <button className="btn" onClick={cancelEdit}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleSave}
                disabled={!canSave()}
              >
                Save
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
