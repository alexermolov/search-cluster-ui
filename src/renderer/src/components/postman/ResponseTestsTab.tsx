import type { ScriptTestResult } from "./requestScripts";

interface Props {
  tests: ScriptTestResult[];
}

/** Response "test results" tab populated by `pm.test` calls. */
export function ResponseTestsTab({ tests }: Props) {
  return (
    <div className="postman-response-scroll">
      {tests.length === 0 ? (
        <div className="postman-tab-empty">
          This request has no post-response tests. Add a `pm.test(...)` call in
          the Post-response script to see results here.
        </div>
      ) : (
        <ul className="postman-tests">
          {tests.map((test, index) => (
            <li
              key={`${test.name}-${index}`}
              className={`postman-test${test.passed ? " postman-test-passed" : " postman-test-failed"}`}
            >
              <span className="postman-test-icon" aria-hidden="true">
                {test.passed ? "✓" : "✕"}
              </span>
              <div className="postman-test-body">
                <span className="postman-test-name">{test.name}</span>
                {!test.passed && (
                  <span className="postman-test-message">
                    {test.message ?? "failed"}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
