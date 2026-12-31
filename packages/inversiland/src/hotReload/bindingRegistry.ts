import { Container, interfaces } from "@inversiland/inversify";

import { NewableModule } from "../types/Module";
import Provider from "../types/Provider";
import isHotReloadEnabled from "./isHotReloadEnabled";

export interface BindingRecord {
  binding: interfaces.Binding;
  container: Container;
  /** Missing in the bindings copied from an imported module. */
  provider?: Provider;
}

type Bindings = Map<interfaces.ServiceIdentifier, interfaces.Binding[]>;

const recordsByModule = new Map<NewableModule, BindingRecord[]>();
let currentModule: NewableModule | undefined;

/**
 * @description Records the bindings created during the action as created by the module.
 */
export function recordModule(Module: NewableModule, action: () => void) {
  const parentModule = currentModule;

  currentModule = Module;
  isHotReloadEnabled() && recordsByModule.set(Module, []);

  try {
    action();
  } finally {
    currentModule = parentModule;
  }
}

/**
 * @description Runs an action that binds the service identifiers and records the new bindings.
 */
export function recordBindings(
  container: Container,
  serviceIdentifiers: interfaces.ServiceIdentifier[],
  provider: Provider | undefined,
  action: () => void
) {
  const records = currentModule && recordsByModule.get(currentModule);

  if (!records) {
    action();
    return;
  }

  const bindings = getBindings(container);
  const previous = new Set(
    serviceIdentifiers.flatMap((item) => bindings.get(item) ?? [])
  );

  action();

  for (const serviceIdentifier of new Set(serviceIdentifiers)) {
    for (const binding of bindings.get(serviceIdentifier) ?? []) {
      previous.has(binding) || records.push({ binding, container, provider });
    }
  }
}

export function getModuleRecords(Module: NewableModule): BindingRecord[] {
  return recordsByModule.get(Module) ?? [];
}

export function getRecordedModules(): NewableModule[] {
  return [...recordsByModule.keys()];
}

export function forgetModule(Module: NewableModule) {
  recordsByModule.delete(Module);
}

export function forgetAllModules() {
  recordsByModule.clear();
}

/**
 * @description Bindings of a container, without the ones of its parent. Inversify can only remove
 * all the bindings of a service identifier, and it deactivates them.
 */
export function getBindings(container: Container): Bindings {
  return container["_bindingDictionary"].getMap();
}

export function removeBindings(records: BindingRecord[]) {
  const removed = new Set(records.map(({ binding }) => binding));

  for (const container of new Set(records.map((record) => record.container))) {
    container["_bindingDictionary"].removeByCondition(
      (binding: interfaces.Binding) => removed.has(binding)
    );
  }
}

export function copyBindings(container: Container): Bindings {
  return new Map(
    [...getBindings(container)].map(([key, bindings]) => [key, [...bindings]])
  );
}

export function restoreBindings(container: Container, copy: Bindings) {
  const bindings = getBindings(container);

  bindings.clear();
  copy.forEach((value, key) => bindings.set(key, value));
}
