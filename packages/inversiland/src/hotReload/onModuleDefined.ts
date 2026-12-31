import Inversiland from "../inversiland/Inversiland";
import { NewableModule } from "../types/Module";
import isHotReloadEnabled from "./isHotReloadEnabled";
import reloadRootModule from "./reloadRootModule";

/**
 * @description React Native executes the edited files again without calling `Inversiland.run`. A new
 * version of the root module means that the module tree has to be bound again.
 */
export default function onModuleDefined(Module: NewableModule) {
  const state = Inversiland["state"];

  if (
    isHotReloadEnabled() &&
    state.isRunning &&
    state.rootModule?.name === Module.name
  ) {
    reloadRootModule(state.rootModule, Module, state.globalContainer);
    state.rootModule = Module;
  }
}
