import { useCallback, useEffect, useRef, useState } from "react";
import type { HttpKeyValue } from "../../../../shared/postman";
import { api, errorMessage } from "../../api";
import { KeyValueEditor } from "./KeyValueEditor";

interface Props {
  open: boolean;
  onClose: () => void;
}

type WsStatus = "idle" | "connecting" | "open" | "closed";

interface WsMessage {
  id: string;
  direction: "sent" | "received" | "system" | "error";
  text: string;
  binary: boolean;
  time: number;
}

function newMessageId(): string {
  return `wsmsg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function formatPayload(text: string, pretty: boolean): string {
  if (!pretty) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function WebSocketDialog({ open, onClose }: Props) {
  const idRef = useRef(
    `ws_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
  );
  const openedRef = useRef(false);
  const logRef = useRef<HTMLDivElement | null>(null);

  const [url, setUrl] = useState("wss://echo.websocket.events");
  const [headers, setHeaders] = useState<HttpKeyValue[]>([]);
  const [verifyTls, setVerifyTls] = useState(true);
  const [status, setStatus] = useState<WsStatus>("idle");
  const [messages, setMessages] = useState<WsMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pretty, setPretty] = useState(true);

  const pushMessage = useCallback(
    (
      direction: WsMessage["direction"],
      text: string,
      binary = false,
    ): void => {
      setMessages((prev) => [
        ...prev,
        { id: newMessageId(), direction, text, binary, time: Date.now() },
      ]);
    },
    [],
  );

  // Reset per-session state whenever the dialog is opened.
  useEffect(() => {
    if (!open) return;
    openedRef.current = false;
    setStatus("idle");
    setMessages([]);
    setError(null);
    setDraft("");
  }, [open]);

  // Subscribe to the main-process event stream for this connection id and make
  // sure the socket is torn down when the dialog closes or unmounts.
  useEffect(() => {
    if (!open) return;
    const unsubscribe = api.onWebSocketEvent(idRef.current, (event) => {
      if (event.type === "open") {
        openedRef.current = true;
        setStatus("open");
      } else if (event.type === "message") {
        pushMessage("received", event.data, event.binary);
      } else if (event.type === "error") {
        setError(event.message);
        if (!openedRef.current) setStatus("idle");
      } else if (event.type === "close") {
        if (openedRef.current) {
          setStatus("closed");
          const suffix = event.reason ? `: ${event.reason}` : "";
          pushMessage("system", `Connection closed (${event.code}${suffix})`);
        } else {
          setStatus("idle");
        }
      }
    });
    return () => {
      unsubscribe();
      void api.closeWebSocket(idRef.current);
    };
  }, [open, pushMessage]);

  // Keep the newest message in view.
  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  async function connect(): Promise<void> {
    const target = url.trim();
    if (target === "") {
      setError("Enter a ws:// or wss:// URL");
      return;
    }
    setError(null);
    setStatus("connecting");
    openedRef.current = false;
    try {
      await api.connectWebSocket({
        id: idRef.current,
        url: target,
        headers,
        verifyTls,
      });
      setStatus("open");
    } catch (connectError) {
      setStatus("idle");
      setError(errorMessage(connectError));
    }
  }

  async function disconnect(): Promise<void> {
    await api.closeWebSocket(idRef.current);
    openedRef.current = false;
    setStatus("closed");
    pushMessage("system", "Disconnected");
  }

  async function send(): Promise<void> {
    if (status !== "open" || draft === "") return;
    try {
      await api.sendWebSocket(idRef.current, draft);
      pushMessage("sent", draft);
      setDraft("");
    } catch (sendError) {
      setError(errorMessage(sendError));
    }
  }

  if (!open) return null;

  const connected = status === "open";
  const busy = status === "connecting";

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-ws-modal">
        <header className="postman-ws-header">
          <h2>WebSocket client</h2>
          <span className={`postman-ws-status postman-ws-status-${status}`}>
            {status}
          </span>
        </header>

        <div className="postman-ws-connect">
          <input
            className="input mono postman-ws-url"
            value={url}
            spellCheck={false}
            placeholder="wss://example.com/socket"
            disabled={connected || busy}
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !connected && !busy) void connect();
            }}
          />
          {connected || busy ? (
            <button
              type="button"
              className="btn"
              onClick={() => void disconnect()}
            >
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void connect()}
            >
              Connect
            </button>
          )}
        </div>

        <div className="postman-ws-options">
          <label className="checkbox postman-option">
            <input
              type="checkbox"
              checked={!verifyTls}
              disabled={connected || busy}
              onChange={(event) => setVerifyTls(!event.target.checked)}
            />
            Disable TLS verification
          </label>
          <label className="checkbox postman-option">
            <input
              type="checkbox"
              checked={pretty}
              onChange={(event) => setPretty(event.target.checked)}
            />
            Pretty-print JSON
          </label>
        </div>

        <details className="postman-ws-headers">
          <summary>Headers ({headers.filter((h) => h.enabled && h.key.trim()).length})</summary>
          <KeyValueEditor
            items={headers}
            onChange={setHeaders}
            keyPlaceholder="Header"
            valuePlaceholder="Value"
            addLabel="Add header"
          />
        </details>

        {error && <div className="banner banner-error">{error}</div>}

        <div className="postman-ws-log mono" ref={logRef}>
          {messages.length === 0 ? (
            <div className="postman-ws-empty">
              {connected
                ? "Connected. Messages you send and receive appear here."
                : "Not connected."}
            </div>
          ) : (
            messages.map((message) => (
              <div
                key={message.id}
                className={`postman-ws-message postman-ws-${message.direction}`}
              >
                <div className="postman-ws-message-meta">
                  <span className="postman-ws-direction">{message.direction}</span>
                  <span>{new Date(message.time).toLocaleTimeString()}</span>
                  {message.binary && <span className="postman-ws-badge">base64</span>}
                </div>
                <pre className="postman-ws-payload">
                  {formatPayload(message.text, pretty)}
                </pre>
              </div>
            ))
          )}
        </div>

        <div className="postman-ws-send">
          <textarea
            className="input mono postman-ws-draft"
            rows={3}
            value={draft}
            spellCheck={false}
            placeholder={connected ? "Message to send" : "Connect to send messages"}
            disabled={!connected}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary postman-ws-send-btn"
            disabled={!connected || draft === ""}
            onClick={() => void send()}
          >
            Send
          </button>
        </div>

        <div className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => setMessages([])}>
            Clear log
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
