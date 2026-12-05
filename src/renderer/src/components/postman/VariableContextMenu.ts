import type { ContextMenuItem } from "../ContextMenu";
import type { PostmanVariableScope } from "../../../../shared/postman";
import { DYNAMIC_VARIABLES } from "../../../../shared/postman";

/**
 * Suggestions for the `{{...}}` autocomplete menu.
 *
 * Every scope the resolver understands is offered; names are listed in
 * precedence order (highest first) so a name defined in several scopes appears
 * once, attributed to the scope that actually wins. Dynamic variables are added
 * last so they never shadow a stored value with the same name.
 */
export function variableContextMenuItems(
  scope: PostmanVariableScope,
  onSelect: (token: string) => void,
  query = "",
): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  const normalizedQuery = query.toLowerCase();
  const seen = new Set<string>();

  const addScope = (
    group: string,
    variables: PostmanVariableScope["globals"],
  ): void => {
    for (const variable of variables ?? []) {
      const name = variable.key.trim();
      if (!variable.enabled || name === "" || seen.has(name)) continue;
      seen.add(name);
      if (!name.toLowerCase().startsWith(normalizedQuery)) continue;
      const token = `{{${name}}}`;
      items.push({ group, label: token, onSelect: () => onSelect(token) });
    }
  };

  // Precedence: local > environment > folders (innermost first) > collection > global.
  addScope("Local", scope.local);
  addScope("Environment", scope.environment);
  const folders = scope.folders ?? [];
  for (let index = folders.length - 1; index >= 0; index -= 1) {
    addScope("Folder", folders[index]);
  }
  addScope("Collection", scope.collection);
  addScope("Global", scope.globals);

  for (const name of DYNAMIC_VARIABLES) {
    if (seen.has(name) || !name.toLowerCase().startsWith(normalizedQuery)) {
      continue;
    }
    const token = `{{${name}}}`;
    items.push({
      group: "Dynamic",
      label: token,
      onSelect: () => onSelect(token),
    });
  }
  return items;
}
