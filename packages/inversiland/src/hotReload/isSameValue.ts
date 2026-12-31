/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * @description Compares values written in a module, which are new objects each time its file is
 * executed. Only plain objects and arrays are compared by content.
 */
export default function isSameValue(a: any, b: any): boolean {
  if (Object.is(a, b)) {
    return true;
  }

  if (!isPlain(a) || !isPlain(b) || Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }

  const keys = Reflect.ownKeys(a);

  return (
    keys.length === Reflect.ownKeys(b).length &&
    keys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        isSameValue(a[key], b[key])
    )
  );
}

function isPlain(value: unknown) {
  const prototype =
    typeof value === "object" && value !== null
      ? Object.getPrototypeOf(value)
      : undefined;

  return prototype === Object.prototype || prototype === Array.prototype;
}
