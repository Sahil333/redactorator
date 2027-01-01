/** The single field `name` of a JSON body that holds nothing else, if it is a string. */
export function onlyField(body: unknown, name: string): string | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const keys = Object.keys(body);
  const value: unknown = Reflect.get(body, name);
  return keys.length === 1 && keys[0] === name && typeof value === "string" ? value : undefined;
}
