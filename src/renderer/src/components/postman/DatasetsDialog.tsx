import { useEffect, useState } from "react";
import type { PostmanDataset } from "../../../../shared/postmanDatasets";
import {
  createPostmanDataset,
  datasetFromText,
  datasetToCsv,
  datasetToJson,
} from "../../../../shared/postmanDatasets";
import { api, errorMessage } from "../../api";
import { addToast } from "../../toasts";

interface Props {
  open: boolean;
  datasets: PostmanDataset[];
  onChange: (datasets: PostmanDataset[]) => void;
  onClose: () => void;
}

/** How many rows of the paste box are shown before it scrolls. */
const PASTE_ROWS = 8;

export function DatasetsDialog({ open, datasets, onChange, onClose }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteName, setPasteName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedId((current) =>
      current && datasets.some((dataset) => dataset.id === current)
        ? current
        : datasets[0]?.id ?? null,
    );
    setPasteOpen(false);
    setPasteName("");
    setPasteText("");
    setConfirmDelete(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape" && !pasteOpen) onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, pasteOpen, onClose]);

  // Reset the pending delete confirmation whenever the dialog reopens.
  useEffect(() => {
    if (open) setConfirmDelete(false);
  }, [open]);

  if (!open) return null;

  const selected =
    datasets.find((dataset) => dataset.id === selectedId) ?? null;

  function patchDataset(next: PostmanDataset): void {
    if (!selected) return;
    onChange(
      datasets.map((dataset) =>
        dataset.id === selected.id
          ? { ...next, updatedAt: Date.now() }
          : dataset,
      ),
    );
  }

  function addDataset(): void {
    const dataset = createPostmanDataset("New dataset", {
      columns: ["column1"],
      rows: [[""]],
    });
    onChange([...datasets, dataset]);
    setSelectedId(dataset.id);
    setConfirmDelete(false);
  }

  function importFromFile(): void {
    void (async () => {
      try {
        const files = await api.importPostmanDatasets();
        if (files.length === 0) return;
        const added: PostmanDataset[] = [];
        for (const file of files) {
          try {
            added.push(datasetFromText(file.name, file.text));
          } catch (error) {
            addToast(
              `Failed to import "${file.name}": ${errorMessage(error)}`,
              "error",
            );
          }
        }
        if (added.length === 0) return;
        const taken = new Set(datasets.map((dataset) => dataset.name));
        const unique = added.map((dataset) => {
          if (!taken.has(dataset.name)) return dataset;
          let suffix = 2;
          let name = `${dataset.name} (${suffix})`;
          while (taken.has(name)) {
            suffix += 1;
            name = `${dataset.name} (${suffix})`;
          }
          return { ...dataset, name };
        });
        onChange([...datasets, ...unique]);
        setSelectedId(unique[unique.length - 1].id);
        addToast(
          `Imported ${unique.length} dataset${unique.length === 1 ? "" : "s"}`,
        );
      } catch (error) {
        addToast(`Import failed: ${errorMessage(error)}`, "error");
      }
    })();
  }

  function importFromPaste(): void {
    const text = pasteText.trim();
    if (text === "") return;
    const name = pasteName.trim() || "Pasted dataset";
    try {
      const dataset = datasetFromText(name, text);
      onChange([...datasets, dataset]);
      setSelectedId(dataset.id);
      setPasteOpen(false);
      setPasteName("");
      setPasteText("");
      addToast(`Imported "${dataset.name}" (${dataset.rows.length} rows)`);
    } catch (error) {
      addToast(`Failed to parse data: ${errorMessage(error)}`, "error");
    }
  }

  function exportDataset(format: "csv" | "json"): void {
    if (!selected) return;
    const content =
      format === "csv" ? datasetToCsv(selected) : datasetToJson(selected);
    const safeName = selected.name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 100);
    void api
      .savePostmanDatasetFile(`${safeName}.${format}`, content)
      .then((filePath) => {
        if (filePath) addToast(`Exported "${safeName}.${format}"`);
      })
      .catch((error) => {
        addToast(`Export failed: ${errorMessage(error)}`, "error");
      });
  }

  function deleteDataset(): void {
    if (!selected) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const next = datasets.filter((dataset) => dataset.id !== selected.id);
    onChange(next);
    setSelectedId(next[0]?.id ?? null);
    setConfirmDelete(false);
  }

  /**************************************************************************
   * Grid editing
   **************************************************************************/

  function renameColumn(index: number, name: string): void {
    if (!selected) return;
    patchDataset({
      ...selected,
      columns: selected.columns.map((column, i) =>
        i === index ? name : column,
      ),
    });
  }

  function removeColumn(index: number): void {
    if (!selected) return;
    patchDataset({
      ...selected,
      columns: selected.columns.filter((_, i) => i !== index),
      rows: selected.rows.map((row) => row.filter((_, i) => i !== index)),
    });
  }

  function addColumn(): void {
    if (!selected) return;
    const name = `column${selected.columns.length + 1}`;
    patchDataset({
      ...selected,
      columns: [...selected.columns, name],
      rows: selected.rows.map((row) => [...row, ""]),
    });
  }

  function setCell(rowIndex: number, columnIndex: number, value: string): void {
    if (!selected) return;
    patchDataset({
      ...selected,
      rows: selected.rows.map((row, r) =>
        r === rowIndex
          ? row.map((cell, c) => (c === columnIndex ? value : cell))
          : row,
      ),
    });
  }

  function removeRow(rowIndex: number): void {
    if (!selected) return;
    patchDataset({
      ...selected,
      rows: selected.rows.filter((_, r) => r !== rowIndex),
    });
  }

  function addRow(): void {
    if (!selected) return;
    patchDataset({
      ...selected,
      rows: [...selected.rows, selected.columns.map(() => "")],
    });
  }

  /**************************************************************************
   * Render
   **************************************************************************/

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal postman-datasets-modal">
        <h2>Datasets</h2>
        <p className="muted postman-dialog-hint">
          Named CSV/JSON data tables for collection runs. Each row drives one
          runner iteration; columns become{" "}
          <code>{"{{column}}"}</code> variables and <code>pm.iterationData</code>{" "}
          entries.
        </p>
        <div className="postman-datasets-scroll">
          <div className="postman-dataset-toolbar">
            <select
              className="input"
              value={selectedId ?? ""}
              onChange={(event) => {
                setSelectedId(event.target.value || null);
                setConfirmDelete(false);
              }}
            >
              <option value="">Select dataset</option>
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {dataset.name} ({dataset.rows.length} rows)
                </option>
              ))}
            </select>
            <button type="button" className="btn" onClick={addDataset}>
              New
            </button>
            <button
              type="button"
              className="btn"
              title="Import CSV/JSON files"
              onClick={importFromFile}
            >
              Import file…
            </button>
            <button
              type="button"
              className={`btn${pasteOpen ? " active" : ""}`}
              title="Paste CSV or JSON text"
              onClick={() => setPasteOpen((openValue) => !openValue)}
            >
              Paste data
            </button>
            {selected && (
              <>
                <button
                  type="button"
                  className="btn"
                  title="Export as CSV"
                  onClick={() => exportDataset("csv")}
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  className="btn"
                  title="Export as JSON"
                  onClick={() => exportDataset("json")}
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  className={`btn danger${confirmDelete ? " confirm" : ""}`}
                  title={
                    confirmDelete ? "Click again to delete" : "Delete dataset"
                  }
                  onClick={deleteDataset}
                >
                  {confirmDelete ? "Delete?" : "Delete"}
                </button>
              </>
            )}
          </div>

          {pasteOpen && (
            <div className="postman-dataset-paste">
              <input
                className="input"
                placeholder="Dataset name"
                value={pasteName}
                onChange={(event) => setPasteName(event.target.value)}
              />
              <textarea
                className="input postman-dataset-paste-text"
                rows={PASTE_ROWS}
                placeholder={
                  'CSV:\nuserId,name\n1,Ada\n2,Grace\n\nor JSON:\n[{"userId": "1", "name": "Ada"}]'
                }
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
              />
              <div className="postman-dataset-paste-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={pasteText.trim() === ""}
                  onClick={importFromPaste}
                >
                  Import
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPasteOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {selected ? (
            <>
              <label className="field">
                <span>Name</span>
                <input
                  className="input"
                  value={selected.name}
                  onChange={(event) =>
                    patchDataset({ ...selected, name: event.target.value })
                  }
                />
              </label>
              <div className="muted postman-dataset-meta">
                {selected.columns.length} column
                {selected.columns.length === 1 ? "" : "s"} ·{" "}
                {selected.rows.length} row{selected.rows.length === 1 ? "" : "s"}
              </div>
              <div className="postman-dataset-grid-wrap">
                {selected.columns.length === 0 ? (
                  <div className="postman-tab-empty">
                    No columns yet. Add a column to start entering data.
                  </div>
                ) : (
                  <table className="postman-dataset-grid">
                    <thead>
                      <tr>
                        <th className="postman-dataset-rownum">#</th>
                        {selected.columns.map((column, index) => (
                          <th key={index}>
                            <input
                              className="input postman-dataset-col-input"
                              value={column}
                              title={`Variable: {{${column}}}`}
                              onChange={(event) =>
                                renameColumn(index, event.target.value)
                              }
                            />
                            <button
                              type="button"
                              className="icon-btn postman-dataset-remove"
                              title={`Remove column "${column}"`}
                              onClick={() => removeColumn(index)}
                            >
                              ×
                            </button>
                          </th>
                        ))}
                        <th>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Add column"
                            onClick={addColumn}
                          >
                            +
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          <td className="postman-dataset-rownum">
                            {rowIndex + 1}
                          </td>
                          {selected.columns.map((_, columnIndex) => (
                            <td key={columnIndex}>
                              <input
                                className="input postman-dataset-cell-input"
                                value={row[columnIndex] ?? ""}
                                onChange={(event) =>
                                  setCell(
                                    rowIndex,
                                    columnIndex,
                                    event.target.value,
                                  )
                                }
                              />
                            </td>
                          ))}
                          <td>
                            <button
                              type="button"
                              className="icon-btn postman-dataset-remove"
                              title="Remove row"
                              onClick={() => removeRow(rowIndex)}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td className="postman-dataset-rownum">+</td>
                        <td colSpan={selected.columns.length + 1}>
                          <button
                            type="button"
                            className="btn postman-dataset-add-row"
                            onClick={addRow}
                          >
                            Add row
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                )}
              </div>
            </>
          ) : (
            <div className="postman-tab-empty">
              No dataset selected. Create one, import a CSV/JSON file, or paste
              data.
            </div>
          )}
        </div>
        <div className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
