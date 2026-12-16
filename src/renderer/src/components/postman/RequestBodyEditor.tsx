import type {
  HttpBody,
  HttpBodyLanguage,
  HttpRequestDef,
  PostmanVariableScope,
} from "../../../../shared/postman";
import { addToast } from "../../toasts";
import { JsonEditor } from "../JsonEditor";
import { KeyValueEditor } from "./KeyValueEditor";
import { formatGraphqlQuery } from "./graphqlFormat";
import {
  authoredBody,
  convertBodyFor,
  formatTemplateJson,
  isValidTemplateJson,
  withoutBodySource,
} from "./requestEditorHelpers";

interface Props {
  request: HttpRequestDef;
  variables: PostmanVariableScope;
  onChange: (patch: Partial<HttpRequestDef>) => void;
  onSend: () => void;
  onEditVariable?: (name: string) => void;
}

/** Body tab: raw/urlencoded/form-data/GraphQL editors. */
export function RequestBodyEditor({ request, variables, onChange, onSend, onEditVariable }: Props) {
  const body = request.body;
  const bodyMode = body.mode;
  // The body the user authored; every type switch converts from this original.
  const original = authoredBody(body);
  const derivedFromOriginal = body.mode !== "none" && body.source !== undefined;
  // Editing the current view makes it the authored body: the stale original is
  // dropped so later type switches convert what the user just typed.
  const editBody = (next: HttpBody) =>
    onChange({ body: withoutBodySource(next) });
  const graphqlVariablesError =
    body.mode === "graphql" &&
    body.variables.trim() !== "" &&
    !isValidTemplateJson(body.variables)
      ? "Invalid JSON"
      : null;

  return (
    <div className="postman-body-editor">
      <div className="postman-body-toolbar">
        <select
          className="input postman-body-mode"
          value={bodyMode}
          onChange={(event) => {
            const conversion = convertBodyFor(
              event.target.value as HttpBody["mode"],
              body,
            );
            if (!conversion.ok) {
              // Keep the current body untouched instead of clearing it.
              addToast(conversion.reason, "error");
              return;
            }
            onChange({ body: conversion.body });
          }}
        >
          <option value="none">none</option>
          <option value="raw">raw</option>
          <option value="urlencoded">x-www-form-urlencoded</option>
          <option value="formdata">form-data</option>
          <option value="graphql">GraphQL</option>
        </select>
        {derivedFromOriginal && (
          <>
            <span
              className="postman-body-source-hint"
              title="Switching the body type converts this original body, not the current view"
            >
              {`converted from ${original.mode}`}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              title={`Keep this ${bodyMode} body as the original, so switching types converts from it instead of from the ${original.mode} body`}
              onClick={() => onChange({ body: withoutBodySource(body) })}
            >
              Use as original
            </button>
          </>
        )}
        {body.mode === "raw" && (
          <>
            <select
              className="input postman-body-language"
              value={body.language}
              onChange={(event) =>
                editBody({
                  ...body,
                  language: event.target.value as HttpBodyLanguage,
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
                const formatted = formatTemplateJson(body.content);
                if (formatted !== null) {
                  editBody({ ...body, content: formatted });
                }
              }}
            >
              Format
            </button>
          </>
        )}
        {body.mode === "graphql" && (
          <button
            type="button"
            className="btn btn-sm"
            title="Format the GraphQL query and variables"
            onClick={() => {
              const patch: { query?: string; variables?: string } = {};
              if (body.query.trim() !== "") {
                const query = formatGraphqlQuery(body.query);
                if (query === null) {
                  addToast("The GraphQL query could not be formatted.", "error");
                } else {
                  patch.query = query;
                }
              }
              if (body.variables.trim() !== "") {
                const variables = formatTemplateJson(body.variables);
                if (variables === null) {
                  addToast("The GraphQL variables are not valid JSON.", "error");
                } else {
                  patch.variables = variables;
                }
              }
              if (patch.query !== undefined || patch.variables !== undefined) {
                editBody({ ...body, ...patch });
              }
            }}
          >
            Format
          </button>
        )}
      </div>

      {body.mode === "none" && (
        <div className="postman-tab-empty">This request has no body.</div>
      )}
      {body.mode === "raw" && (
        <JsonEditor
          value={body.content}
          onChange={(content) => {
            editBody({ ...body, content });
          }}
          onRun={onSend}
          minHeight="220px"
          placeholder='{"key": "value"}'
          variableScope={variables}
          onEditVariable={onEditVariable}
        />
      )}
      {body.mode === "urlencoded" && (
        <KeyValueEditor
          items={body.items}
          variables={variables}
          onChange={(items) => editBody({ ...body, items })}
          addLabel="Add field"
          onEditVariable={onEditVariable}
        />
      )}
      {body.mode === "formdata" && (
        <KeyValueEditor
          items={body.items}
          variables={variables}
          onChange={(items) => editBody({ ...body, items })}
          addLabel="Add field"
          onEditVariable={onEditVariable}
        />
      )}
      {body.mode === "graphql" && (
        <div className="postman-graphql">
          <div className="field">
            <span>Query</span>
            <JsonEditor
              value={body.query}
              onChange={(query) => editBody({ ...body, query })}
              onRun={onSend}
              language="graphql"
              minHeight="220px"
              placeholder={"query {\n  field\n}"}
              variableScope={variables}
              onEditVariable={onEditVariable}
            />
          </div>
          <div className="field">
            <div className="postman-graphql-vars-header">
              <span>Variables (JSON)</span>
              {graphqlVariablesError !== null && (
                <span className="postman-graphql-vars-error">
                  {graphqlVariablesError}
                </span>
              )}
            </div>
            <JsonEditor
              value={body.variables}
              onChange={(bodyVariables) =>
                editBody({ ...body, variables: bodyVariables })
              }
              onRun={onSend}
              language="json"
              minHeight="120px"
              placeholder="{}"
              variableScope={variables}
              onEditVariable={onEditVariable}
            />
          </div>
        </div>
      )}
    </div>
  );
}
