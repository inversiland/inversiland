declare const __DEV__: boolean | undefined;

/**
 * @description Metro defines `__DEV__` in React Native. Anywhere else, or in production, nothing
 * in this folder has any effect.
 */
export default function isHotReloadEnabled(): boolean {
  return typeof __DEV__ !== "undefined" && __DEV__ === true;
}
