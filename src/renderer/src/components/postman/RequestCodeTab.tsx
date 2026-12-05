import { CODE_LANGUAGES, type CodeLanguage } from "../../../../shared/codegen";

interface Props {
  code: string;
  codeLanguage: CodeLanguage;
  onCodeLanguageChange: (language: CodeLanguage) => void;
  onCopyCode: (language: CodeLanguage) => void;
  onSaveCode: (language: CodeLanguage) => void;
}

/** Code tab: generated snippets for the current request. */
export function RequestCodeTab({
  code,
  codeLanguage,
  onCodeLanguageChange,
  onCopyCode,
  onSaveCode,
}: Props) {
  return (
    <div className="postman-curl-editor">
      <div className="postman-body-toolbar">
        <select
          className="input postman-code-language"
          aria-label="Code language"
          value={codeLanguage}
          onChange={(event) =>
            onCodeLanguageChange(event.target.value as CodeLanguage)
          }
        >
          {CODE_LANGUAGES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="muted">Generated from the current request</span>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onCopyCode(codeLanguage)}
        >
          Copy
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onSaveCode(codeLanguage)}
        >
          Save to file…
        </button>
      </div>
      <textarea
        className="input mono postman-curl-output"
        readOnly
        spellCheck={false}
        value={code}
      />
    </div>
  );
}
