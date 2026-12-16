import type {
  HttpKeyValue,
  HttpRequestDef,
  PostmanCollection,
} from "../../../../shared/postman";
import { findNode } from "../../../../shared/postman";
import { ConfirmDialog } from "../ConfirmDialog";
import {
  CollectionSettingsDialog,
  type ContainerEditorValue,
} from "./CollectionSettingsDialog";
import { CookiesDialog } from "./CookiesDialog";
import { CurlDialog } from "./CurlDialog";
import { EnvironmentsDialog } from "./EnvironmentsDialog";
import { HistoryDialog } from "./HistoryDialog";
import {
  type PostmanCookie,
  type PostmanEnvironment,
  type PostmanHistoryEntry,
} from "./postmanStorage";
import { PromptDialog } from "./PromptDialog";
import { VariablesDialog } from "./VariablesDialog";
import {
  type ConfirmState,
  type PromptState,
  containerEditorValue,
} from "./workspaceHelpers";

export interface ContainerEditorState {
  collectionId: string;
  nodeId: string | null;
}

export interface WorkspaceDialogsProps {
  environmentsOpen: boolean;
  environments: PostmanEnvironment[];
  activeEnvironmentId: string | null;
  onEnvironmentsChange: (next: PostmanEnvironment[]) => void;
  onActiveEnvironmentChange: (id: string | null) => void;
  onCloseEnvironments: () => void;

  containerEditor: ContainerEditorState | null;
  collections: PostmanCollection[];
  onSaveContainer: (
    editor: ContainerEditorState,
    value: ContainerEditorValue,
  ) => void;
  onCloseContainer: () => void;

  cookiesOpen: boolean;
  cookies: PostmanCookie[];
  onCookiesChange: (next: PostmanCookie[]) => void;
  onCloseCookies: () => void;

  historyOpen: boolean;
  history: PostmanHistoryEntry[];
  onRestoreHistory: (request: HttpRequestDef) => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
  onCloseHistory: () => void;

  curlOpen: boolean;
  onCloseCurl: () => void;
  onImportCurl: (request: HttpRequestDef) => void;

  variablesOpen: boolean;
  globals: HttpKeyValue[];
  variableCollectionId: string | null;
  onSelectVariableCollection: (id: string) => void;
  onGlobalsChange: (next: HttpKeyValue[]) => void;
  onCollectionChange: (items: HttpKeyValue[]) => void;
  onCloseVariables: () => void;

  prompt: PromptState | null;
  onPromptClose: () => void;

  confirm: ConfirmState | null;
  onConfirmCancel: () => void;
}

export function WorkspaceDialogs(props: WorkspaceDialogsProps) {
  const {
    environmentsOpen,
    environments,
    activeEnvironmentId,
    onEnvironmentsChange,
    onActiveEnvironmentChange,
    onCloseEnvironments,
    containerEditor,
    collections,
    onSaveContainer,
    onCloseContainer,
    cookiesOpen,
    cookies,
    onCookiesChange,
    onCloseCookies,
    historyOpen,
    history,
    onRestoreHistory,
    onRemoveHistory,
    onClearHistory,
    onCloseHistory,
    curlOpen,
    onCloseCurl,
    onImportCurl,
    variablesOpen,
    globals,
    variableCollectionId,
    onSelectVariableCollection,
    onGlobalsChange,
    onCollectionChange,
    onCloseVariables,
    prompt,
    onPromptClose,
    confirm,
    onConfirmCancel,
  } = props;

  return (
    <>
      <EnvironmentsDialog
        open={environmentsOpen}
        environments={environments}
        activeId={activeEnvironmentId}
        onChange={onEnvironmentsChange}
        onActiveChange={onActiveEnvironmentChange}
        onClose={onCloseEnvironments}
      />
      {containerEditor &&
        (() => {
          const collection = collections.find(
            (candidate) => candidate.id === containerEditor.collectionId,
          );
          const node =
            collection && containerEditor.nodeId
              ? findNode(collection.items, containerEditor.nodeId)
              : null;
          if (!collection) {
            return null;
          }
          const isCollection = containerEditor.nodeId === null;
          let value: ContainerEditorValue;
          if (isCollection) {
            value = containerEditorValue(collection, true);
          } else if (node?.kind === "folder") {
            value = containerEditorValue(node, false);
          } else {
            return null;
          }
          return (
            <CollectionSettingsDialog
              key={`${containerEditor.collectionId}:${containerEditor.nodeId ?? "collection"}`}
              title={isCollection ? "Collection details" : "Folder details"}
              allowInherit={!isCollection}
              value={value}
              onSave={(next) => onSaveContainer(containerEditor, next)}
              onClose={onCloseContainer}
            />
          );
        })()}
      <CookiesDialog
        open={cookiesOpen}
        cookies={cookies}
        onChange={onCookiesChange}
        onClose={onCloseCookies}
      />
      <HistoryDialog
        open={historyOpen}
        entries={history}
        onRestore={onRestoreHistory}
        onRemove={onRemoveHistory}
        onClear={onClearHistory}
        onClose={onCloseHistory}
      />
      <CurlDialog open={curlOpen} onClose={onCloseCurl} onImport={onImportCurl} />
      <VariablesDialog
        open={variablesOpen}
        globals={globals}
        collections={collections}
        collectionId={variableCollectionId}
        onGlobalsChange={onGlobalsChange}
        onCollectionChange={onCollectionChange}
        onSelectCollection={onSelectVariableCollection}
        onClose={onCloseVariables}
      />
      {prompt !== null && (
        <PromptDialog
          title={prompt.title}
          label={prompt.label}
          initialValue={prompt.initialValue}
          confirmLabel={prompt.confirmLabel}
          onConfirm={(value) => {
            prompt.onConfirm(value);
            onPromptClose();
          }}
          onClose={onPromptClose}
        />
      )}
      {confirm !== null && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          danger={confirm.danger}
          onConfirm={() => {
            confirm.onConfirm();
            onConfirmCancel();
          }}
          onCancel={onConfirmCancel}
        />
      )}
    </>
  );
}
