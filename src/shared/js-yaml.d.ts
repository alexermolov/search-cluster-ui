declare module 'js-yaml' {
  /** Parse a YAML string into a JavaScript value. Throws on invalid YAML. */
  export function load(input: string): unknown
}
