import type { HttpResponseData } from "../../../../shared/postman";

interface Props {
  response: HttpResponseData;
}

interface TimingRow {
  label: string;
  ms: number;
}

/** Response "timing" tab: phase breakdown for the final hop. */
export function ResponseTimingTab({ response }: Props) {
  const timings = response.timings;
  const timingRows: TimingRow[] = timings
    ? [
        { label: "DNS Lookup", ms: timings.dnsMs },
        { label: "TCP Handshake", ms: timings.tcpMs },
        { label: "TLS Handshake", ms: timings.tlsMs },
        { label: "Waiting (TTFB)", ms: timings.waitingMs },
        { label: "Content Download", ms: timings.downloadMs },
      ]
    : [];

  return (
    <div className="postman-response-scroll">
      <div className="postman-timing">
        <div className="postman-timing-total">
          <span>Total time</span>
          <strong>{response.durationMs} ms</strong>
        </div>
        {timingRows.length === 0 ? (
          <div className="postman-tab-empty">
            Detailed timings are not available for this response.
          </div>
        ) : (
          <>
            <div className="muted postman-timing-note">
              Phase breakdown for the final hop
              {response.redirects > 0
                ? ` (after ${response.redirects} redirect${response.redirects === 1 ? "" : "s"})`
                : ""}
              . Total includes every hop.
            </div>
            <table className="table postman-timing-table">
              <tbody>
                {timingRows.map((row) => (
                  <tr key={row.label}>
                    <td className="postman-timing-label">{row.label}</td>
                    <td className="postman-timing-bar-cell">
                      <span
                        className="postman-timing-bar"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(
                              2,
                              (row.ms / Math.max(1, response.durationMs)) * 100,
                            ),
                          )}%`,
                        }}
                      />
                    </td>
                    <td className="postman-timing-ms mono">
                      {Math.round(row.ms)} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
