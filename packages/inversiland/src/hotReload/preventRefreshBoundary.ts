import { Newable } from "../types";
import isHotReloadEnabled from "./isHotReloadEnabled";

const MARK = "__inversiland";

/**
 * @description React Refresh takes a class without methods for a component, so an update would stop
 * at its file without reaching the root module. Any other property in the prototype avoids it.
 *
 * It's a configurable function because MobX's `makeAutoObservable` would turn a value into an
 * observable of the store, and fails if it can't redefine a function.
 */
export default function preventRefreshBoundary(target: Newable) {
  if (
    isHotReloadEnabled() &&
    !Object.prototype.hasOwnProperty.call(target.prototype, MARK)
  ) {
    Object.defineProperty(target.prototype, MARK, {
      value: () => undefined,
      configurable: true,
      enumerable: false,
      writable: true,
    });
  }
}
