import type { ContextMenuItem } from "../ContextMenu";
import type { PostmanVariableScope } from "../../../../shared/postman";
import { DYNAMIC_VARIABLES } from "../../../../shared/postman";

export function variableContextMenuItems(
  scope: PostmanVariableScope,
  onSelect: (token: string) => void,
  query = "",
): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  const normalizedQuery = query.toLowerCase();
  const addScope = (
    group: string,
    variables: PostmanVariableScope["globals"],
  ): void => {
    for (const variable of variables ?? []) {
      const name = variable.key.trim();
      if (
        !variable.enabled ||
        name === "" ||
        !name.toLowerCase().startsWith(normalizedQuery)
      ) {
        continue;
      }
      items.push({
        group,
        label: `{{${name}}}`,
        onSelect: () => onSelect(`{{${name}}}`),
      });
    }
  };

  addScope("Global", scope.globals);
  addScope("Collection", scope.collection);
  for (const name of DYNAMIC_VARIABLES) {
    if (!name.toLowerCase().startsWith(normalizedQuery)) continue;
    const token = `{{${name}}}`;
    items.push({
      group: "Dynamic",
      label: token,
      onSelect: () => onSelect(token),
    });
  }
  return items;
}
