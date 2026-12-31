/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * @description Returns the function that restarts the app, the same one that Metro uses when it
 * can't apply an update.
 */
export default function getFullReload():
  | ((reason: string) => void)
  | undefined {
  const { location, __METRO_GLOBAL_PREFIX__: prefix = "" } = globalThis as any;

  if (typeof location?.reload === "function") {
    return () => location.reload();
  }

  const refresh = (globalThis as any)[`${prefix}__ReactRefresh`];

  return typeof refresh?.performFullRefresh === "function"
    ? (reason) => refresh.performFullRefresh(`Inversiland - ${reason}`)
    : undefined;
}
