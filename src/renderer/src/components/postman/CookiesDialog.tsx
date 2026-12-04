import { useEffect, useState } from "react";
import type { PostmanCookie } from "./postmanStorage";

interface Props {
  open: boolean;
  cookies: PostmanCookie[];
  onChange: (cookies: PostmanCookie[]) => void;
  onClose: () => void;
}

export function CookiesDialog({
  open,
  cookies,
  onChange,
  onClose,
}: Props) {
  const [domain, setDomain] = useState("");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function addCookie(): void {
    const normalizedDomain = domain.trim().replace(/^\./, "");
    if (!normalizedDomain || !name.trim()) return;
    onChange([
      ...cookies,
      {
        id: `cookie_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        domain: normalizedDomain,
        path: "/",
        name: name.trim(),
        value,
        secure: false,
        httpOnly: false,
        expiresAt: null,
      },
    ]);
    setDomain("");
    setName("");
    setValue("");
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-variables-modal">
        <h2>Cookies</h2>
        <p className="muted postman-dialog-hint">
          Cookies are sent automatically for matching domains and paths.
        </p>
        <div className="postman-cookie-add">
          <input
            className="input mono"
            value={domain}
            placeholder="example.com"
            onChange={(event) => setDomain(event.target.value)}
          />
          <input
            className="input mono"
            value={name}
            placeholder="Cookie name"
            onChange={(event) => setName(event.target.value)}
          />
          <input
            className="input mono"
            value={value}
            placeholder="Value"
            onChange={(event) => setValue(event.target.value)}
          />
          <button type="button" className="btn" onClick={addCookie}>
            Add
          </button>
        </div>
        <div className="postman-variables-scroll">
          {cookies.length === 0 ? (
            <div className="postman-tab-empty">No cookies saved.</div>
          ) : (
            <table className="table postman-header-table">
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>Path</th>
                  <th>Name</th>
                  <th>Value</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {cookies.map((cookie) => (
                  <tr key={cookie.id}>
                    <td className="mono">{cookie.domain}</td>
                    <td className="mono">{cookie.path}</td>
                    <td className="mono">{cookie.name}</td>
                    <td className="mono">{cookie.value}</td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="Delete cookie"
                        onClick={() =>
                          onChange(
                            cookies.filter((entry) => entry.id !== cookie.id),
                          )
                        }
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="modal-footer">
          <span className="spacer" />
          {cookies.length > 0 && (
            <button
              type="button"
              className="btn danger"
              onClick={() => onChange([])}
            >
              Clear all
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
