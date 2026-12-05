import { useState, useEffect } from "react";
import type { AvroProfile } from "../../../../shared/types";
import { api, errorMessage } from "../../api";
import { KafkaProfilesDialogShell } from "./KafkaProfilesDialogShell";
import { generateId } from "./profileUtils";

interface Props {
  profiles: AvroProfile[];
  onChange: (profiles: AvroProfile[]) => void;
  onClose: () => void;
}

export function KafkaAvroProfilesDialog({
  profiles,
  onChange,
  onClose,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [schema, setSchema] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const editingProfile = editingId
    ? profiles.find((p) => p.id === editingId) ?? null
    : null;

  useEffect(() => {
    if (editingProfile) {
      setName(editingProfile.name);
      setSchema(editingProfile.schema);
      setParseError(null);
    } else if (editingId === "") {
      setName("");
      setSchema("");
      setParseError(null);
    }
  }, [editingId, editingProfile]);

  async function tryParse(value: string) {
    if (!value.trim()) {
      setParseError(null);
      return;
    }
    setParsing(true);
    setParseError(null);
    try {
      await api.parseAvroSchema(value);
      setParseError(null);
    } catch (e: unknown) {
      setParseError(errorMessage(e));
    } finally {
      setParsing(false);
    }
  }

  function save() {
    if (!name.trim() || !schema.trim()) return;
    const updated: AvroProfile = {
      id: editingProfile?.id ?? generateId(),
      name: name.trim(),
      schema: schema.trim(),
    };
    if (editingProfile) {
      onChange(profiles.map((p) => (p.id === editingProfile.id ? updated : p)));
    } else {
      onChange([...profiles, updated]);
    }
    setEditingId(null);
  }

  function remove(id: string) {
    onChange(profiles.filter((p) => p.id !== id));
    if (editingId === id) setEditingId(null);
  }

  return (
    <KafkaProfilesDialogShell
      title="Avro profiles"
      profiles={profiles}
      getId={(profile) => profile.id}
      getSubtitle={() => "Avro schema"}
      editingId={editingId}
      onEdit={setEditingId}
      onDelete={remove}
      onNew={() => setEditingId("")}
      onClose={onClose}
      name={name}
      onNameChange={setName}
      canSave={!!name.trim() && !!schema.trim() && !parseError}
      onSave={save}
      onCancel={() => setEditingId(null)}
    >
      <label className="field">
        <span>Avro schema (JSON)</span>
        <textarea
          className="input mono"
          value={schema}
          onChange={(event) => setSchema(event.target.value)}
          onBlur={() => void tryParse(schema)}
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
        onClick={() => void tryParse(schema)}
        disabled={parsing || !schema.trim()}
      >
        {parsing ? "Validating…" : "Validate schema"}
      </button>
      {parseError && (
        <div className="banner banner-error" style={{ marginTop: 4 }}>
          {parseError}
        </div>
      )}
    </KafkaProfilesDialogShell>
  );
}
