import type { ProduceFormat } from "./kafkaProduce";

const FORMAT_OPTIONS: { value: ProduceFormat; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "raw", label: "Raw string" },
  { value: "base64", label: "Base64" },
  { value: "hex", label: "Hex" },
  { value: "thrift", label: "Thrift" },
  { value: "avro", label: "Avro" },
  { value: "protobuf", label: "Protobuf" },
];

export function KafkaFormatSelect({
  value,
  onChange,
}: {
  value: ProduceFormat;
  onChange: (format: ProduceFormat) => void;
}) {
  return (
    <select
      className="input"
      value={value}
      onChange={(event) => onChange(event.target.value as ProduceFormat)}
    >
      {FORMAT_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
