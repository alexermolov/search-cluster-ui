import type {
  HttpBody,
  HttpBodyLanguage,
  HttpRequestDef,
  PostmanVariableScope,
} from "../../../../shared/postman";
import { JsonEditor } from "../JsonEditor";
import { KeyValueEditor } from "./KeyValueEditor";
import { VariableInput } from "./VariableInput";
import { defaultBodyFor } from "./requestEditorHelpers";

interface Props {
  request: HttpRequestDef;
  variables: PostmanVariableScope;
  onChange: (patch: Partial<HttpRequestDef>) => void;
  onSend: () => void;
}

/** Body tab: raw/urlencoded/form-data/GraphQL editors. */
export function RequestBodyEditor({ request, variables, onChange, onSend }: Props) {
  const body = request.body;
  const bodyMode = body.mode;

  return (
    <div className="postman-body-editor">
      <div className="postman-body-toolbar">
        <select
          className="input postman-body-mode"
          value={bodyMode}
          onChange={(event) =>
            onChange({
              body: defaultBodyFor(
                event.target.value as HttpBody["mode"],
                request.body,
              ),
            })
          }
        >
          <option value="none">none</option>
          <option value="raw">raw</option>
          <option value="urlencoded">x-www-form-urlencoded</option>
          <option value="formdata">form-data</option>
          <option value="graphql">GraphQL</option>
        </select>
        {body.mode === "raw" && (
          <>
            <select
              className="input postman-body-language"
              value={body.language}
              onChange={(event) =>
                onChange({
                  body: {
                    mode: "raw",
                    language: event.target.value as HttpBodyLanguage,
                    content: body.content,
                  },
                })
              }
            >
              <option value="json">JSON</option>
              <option value="text">Text</option>
              <option value="xml">XML</option>
              <option value="html">HTML</option>
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                try {
                  const formatted = JSON.stringify(
                    JSON.parse(body.content),
                    null,
                    2,
                  );
                  onChange({
                    body: { ...body, content: formatted },
                  });
                } catch {
                  // Not JSON — leave the body untouched.
                }
              }}
            >
              Format
            </button>
          </>
        )}
      </div>

      {body.mode === "none" && (
        <div className="postman-tab-empty">This request has no body.</div>
      )}
      {body.mode === "raw" && (
        <JsonEditor
          value={body.content}
          onChange={(content) => {
            onChange({ body: { ...body, content } });
          }}
          onRun={onSend}
          minHeight="220px"
          placeholder='{"key": "value"}'
          variableScope={variables}
        />
      )}
      {body.mode === "urlencoded" && (
        <KeyValueEditor
          items={body.items}
          variables={variables}
          onChange={(items) => onChange({ body: { mode: "urlencoded", items } })}
          addLabel="Add field"
        />
      )}
      {body.mode === "formdata" && (
        <KeyValueEditor
          items={body.items}
          variables={variables}
          onChange={(items) => onChange({ body: { mode: "formdata", items } })}
          addLabel="Add field"
        />
      )}
      {body.mode === "graphql" && (
        <div className="postman-graphql">
          <label className="field">
            <span>Query</span>
            <VariableInput
              as="textarea"
              className="input mono"
              rows={8}
              value={body.query}
              variables={variables}
              spellCheck={false}
              onChange={(query) =>
                onChange({
                  body: {
                    ...body,
                    mode: "graphql",
                    query,
                  },
                })
              }
            />
          </label>
          <label className="field">
            <span>Variables (JSON)</span>
            <VariableInput
              as="textarea"
              className="input mono"
              rows={4}
              value={body.variables}
              variables={variables}
              spellCheck={false}
              onChange={(bodyVariables) =>
                onChange({
                  body: {
                    ...body,
                    mode: "graphql",
                    variables: bodyVariables,
                  },
                })
              }
            />
          </label>
        </div>
      )}
    </div>
  );
}
