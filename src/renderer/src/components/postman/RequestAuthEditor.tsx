import type {
  HttpAuth,
  HttpRequestDef,
  PostmanVariableScope,
} from "../../../../shared/postman";
import { VariableInput } from "./VariableInput";
import { defaultAuthFor, describeAuth } from "./requestEditorHelpers";

interface Props {
  auth: HttpAuth;
  authMode: HttpAuth["mode"];
  inheritedAuth: HttpAuth;
  variables: PostmanVariableScope;
  onChange: (patch: Partial<HttpRequestDef>) => void;
  onEditVariable?: (name: string) => void;
}

/** Auth tab: bearer/basic/API-key configuration with inheritance hint. */
export function RequestAuthEditor({
  auth,
  authMode,
  inheritedAuth,
  variables,
  onChange,
  onEditVariable,
}: Props) {
  return (
    <div className="postman-auth-editor">
      <label className="postman-inline-field">
        <span>Type</span>
        <select
          className="input"
          value={authMode}
          onChange={(event) =>
            onChange({
              auth: defaultAuthFor(event.target.value as HttpAuth["mode"], auth),
            })
          }
        >
          <option value="inherit">Inherit from collection/folder</option>
          <option value="none">No auth</option>
          <option value="bearer">Bearer token</option>
          <option value="basic">Basic auth</option>
          <option value="apikey">API key</option>
        </select>
      </label>

      {auth.mode === "bearer" && (
        <label className="postman-inline-field">
          <span>Token</span>
          <VariableInput
            className="input mono"
            value={auth.token}
            variables={variables}
            onChange={(token) =>
              onChange({
                auth: { mode: "bearer", token },
              })
            }
            onEditVariable={onEditVariable}
          />
        </label>
      )}

      {auth.mode === "basic" && (
        <div className="postman-auth-row">
          <label className="postman-inline-field">
            <span>Username</span>
            <VariableInput
              className="input"
              value={auth.username}
              variables={variables}
              onChange={(username) =>
                onChange({
                  auth: {
                    ...auth,
                    mode: "basic",
                    username,
                  },
                })
              }
              onEditVariable={onEditVariable}
            />
          </label>
          <label className="postman-inline-field">
            <span>Password</span>
            <VariableInput
              className="input"
              type="password"
              value={auth.password}
              variables={variables}
              onChange={(password) =>
                onChange({
                  auth: {
                    ...auth,
                    mode: "basic",
                    password,
                  },
                })
              }
              onEditVariable={onEditVariable}
            />
          </label>
        </div>
      )}

      {auth.mode === "apikey" && (
        <div className="postman-auth-row">
          <label className="postman-inline-field">
            <span>Key</span>
            <VariableInput
              className="input mono"
              value={auth.key}
              variables={variables}
              onChange={(key) =>
                onChange({
                  auth: {
                    ...auth,
                    mode: "apikey",
                    key,
                  },
                })
              }
              onEditVariable={onEditVariable}
            />
          </label>
          <label className="postman-inline-field">
            <span>Value</span>
            <VariableInput
              className="input mono"
              value={auth.value}
              variables={variables}
              onChange={(value) =>
                onChange({
                  auth: {
                    ...auth,
                    mode: "apikey",
                    value,
                  },
                })
              }
            />
          </label>
          <label className="postman-inline-field postman-auth-in">
            <span>Add to</span>
            <select
              className="input"
              value={auth.in}
              onChange={(event) =>
                onChange({
                  auth: {
                    ...auth,
                    mode: "apikey",
                    in: event.target.value === "query" ? "query" : "header",
                  },
                })
              }
            >
              <option value="header">Header</option>
              <option value="query">Query</option>
            </select>
          </label>
        </div>
      )}

      {auth.mode === "none" && (
        <div className="postman-tab-empty">
          This request is sent without authentication.
        </div>
      )}
      {auth.mode === "inherit" && (
        <div className="postman-tab-empty">
          Uses authentication settings from the nearest folder or collection
          {inheritedAuth.mode === "none" || inheritedAuth.mode === "inherit"
            ? " — currently none configured."
            : ` — currently ${describeAuth(inheritedAuth)}.`}
        </div>
      )}
    </div>
  );
}
