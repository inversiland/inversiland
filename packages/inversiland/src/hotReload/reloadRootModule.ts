import { Container, interfaces, METADATA_KEY } from "@inversiland/inversify";
import { defineMetadata, hasMetadata } from "@inversiland/metadata";

import { MODULE_CONTAINER_KEY, MODULE_IS_BOUND_KEY } from "../constants";
import importModule from "../importing/importModule";
import { getModuleMetadata } from "../metadata/getModuleMetadata";
import { Newable } from "../types";
import Module, { DynamicModule, NewableModule } from "../types/Module";
import { ExistingProvider } from "../types/Provider";
import isDynamicModule from "../validation/isDynamicModule";
import isExistingProvider from "../validation/isExistingProvider";
import {
  BindingRecord,
  copyBindings,
  forgetModule,
  getBindings,
  getModuleRecords,
  getRecordedModules,
  removeBindings,
  restoreBindings,
} from "./bindingRegistry";
import getFullReload from "./getFullReload";
import isSameValue from "./isSameValue";
import {
  BindingState,
  forgetContainers,
  forgetUsage,
  getUsage,
} from "./usageTracker";

/** A provider of a module that is no longer in the tree. */
interface StaleProvider extends BindingRecord {
  Module: NewableModule;
  /** The same provider in the new tree. */
  replacement?: BindingRecord;
}

/** Modules taken out of the tree. They come back if they are imported again. */
const retiredModules = new WeakSet<NewableModule>();

/**
 * @description Replaces the module tree when React Native executes the root module again after an
 * edit. The modules that haven't been executed again stay as they are.
 *
 * Singletons that haven't changed are kept. If something that has changed can't be replaced without
 * leaving old instances in use, the app restarts.
 */
export default function reloadRootModule(
  PreviousRoot: NewableModule,
  NextRoot: NewableModule,
  globalContainer: Container
) {
  const nextModules = collectModules(NextRoot);
  const newModules = [...nextModules].filter(
    (item) => !getModuleMetadata(item).isBound
  );
  const staleModules = getRecordedModules().filter(
    (item) => !nextModules.has(item)
  );
  const containerOf = (item: NewableModule) =>
    getModuleMetadata(item).container.innerContainer;

  // Whoever has the container of the root module will see the new bindings.
  const rootContainer = getModuleMetadata(PreviousRoot).container;
  const previousRootContainer = rootContainer.innerContainer;
  const nextRootContainer = containerOf(NextRoot);

  const moduleNames = new Map<Container, string>();
  for (const item of [...staleModules, ...nextModules]) {
    moduleNames.set(containerOf(item), item.name);
  }

  const backup = [globalContainer, ...moduleNames.keys()].map(
    (container) => [container, copyBindings(container)] as const
  );
  const undo = () => {
    for (const [container, bindings] of backup) {
      restoreBindings(container, bindings);
    }
    for (const item of newModules) {
      defineMetadata(MODULE_IS_BOUND_KEY, false, item.prototype);
      forgetModule(item);
    }
    rootContainer["container"] = previousRootContainer;
  };

  const staleProviders = findStaleProviders(staleModules);
  const staleContainers = new Set(
    staleModules.filter((item) => item !== PreviousRoot).map(containerOf)
  );
  const findBindings = (
    container: Container,
    serviceIdentifier: interfaces.ServiceIdentifier
  ): interfaces.Binding[] =>
    getBindings(container).get(serviceIdentifier) ??
    (container.parent
      ? findBindings(container.parent as Container, serviceIdentifier)
      : []);
  // An alias resolves its target on its own, so its usage doesn't show it.
  for (const { binding, container, provider } of staleProviders.values()) {
    if (provider && isExistingProvider(provider)) {
      const { useExisting } = provider as ExistingProvider;
      const target = (binding.container as Container) ?? container;

      for (const { state } of findBindings(target, useExisting)) {
        getUsage(binding.state).dependencies.add(state);
        getUsage(state).consumers.add(binding.state);
      }
    }
  }

  // The containers of the stale modules are left as they are: if the update fails halfway, React
  // Native can keep a screen that still uses them.
  removeBindings(
    staleModules
      .flatMap(getModuleRecords)
      .filter(({ container }) => !staleContainers.has(container))
  );
  newModules
    .filter((item) => retiredModules.has(item))
    .forEach((item) => getBindings(containerOf(item)).clear());
  rootContainer["container"] = nextRootContainer;
  defineMetadata(MODULE_CONTAINER_KEY, rootContainer, NextRoot.prototype);

  try {
    importModule(NextRoot, true);
  } catch (error) {
    undo();
    throw error;
  }

  matchProviders(staleProviders, newModules, (container) =>
    moduleNames.get(container)
  );

  const changed = findChangedProviders(staleProviders);
  const reason = findReasonToReload(changed, staleProviders, staleContainers);

  keepUnchangedProviders(staleProviders, changed, newModules);
  changed.forEach(forgetUsage);
  forgetContainers(staleContainers);

  for (const item of newModules) {
    retiredModules.delete(item);
  }
  for (const item of staleModules) {
    defineMetadata(MODULE_IS_BOUND_KEY, false, item.prototype);
    retiredModules.add(item);
    forgetModule(item);
  }

  // The new tree stays bound because the app can render once more before it restarts.
  reason && getFullReload()?.(reason);
}

function collectModules(
  item: Module,
  modules = new Set<NewableModule>()
): Set<NewableModule> {
  let Newable = item as NewableModule;

  if (isDynamicModule(item)) {
    const dynamicModule = item as DynamicModule;

    Newable = dynamicModule.module;
    dynamicModule.imports?.forEach((child) => collectModules(child, modules));
  }

  if (!modules.has(Newable) && getModuleMetadata(Newable).isModule) {
    modules.add(Newable);
    getModuleMetadata(Newable).imports.forEach((child) =>
      collectModules(child, modules)
    );
  }

  return modules;
}

function findStaleProviders(staleModules: NewableModule[]) {
  const providers = new Map<BindingState, StaleProvider>();

  for (const Module of staleModules) {
    for (const record of getModuleRecords(Module)) {
      record.provider &&
        providers.set(record.binding.state, { ...record, Module });
    }
  }

  return providers;
}

/**
 * Finds the new version of each provider: the same thing, bound to the same place by a module with
 * the same name.
 */
function matchProviders(
  staleProviders: Map<BindingState, StaleProvider>,
  newModules: NewableModule[],
  getModuleName: (container: Container) => string | undefined
) {
  const candidates = newModules.flatMap((Module) =>
    getModuleRecords(Module)
      .filter(({ provider }) => provider)
      .map((record) => ({ ...record, Module }))
  );

  for (const stale of staleProviders.values()) {
    const index = candidates.findIndex(
      (candidate) =>
        candidate.Module.name === stale.Module.name &&
        getModuleName(candidate.container) === getModuleName(stale.container) &&
        createsTheSame(stale, candidate)
    );

    if (index !== -1) {
      [stale.replacement] = candidates.splice(index, 1);
    }
  }
}

function createsTheSame(a: BindingRecord, b: BindingRecord) {
  if (
    a.binding.serviceIdentifier !== b.binding.serviceIdentifier ||
    a.binding.type !== b.binding.type ||
    a.binding.scope !== b.binding.scope
  ) {
    return false;
  }

  switch (a.binding.type) {
    case "Instance":
      return a.binding.implementationType === b.binding.implementationType;
    case "ConstantValue":
      return isSameValue(a.binding.state.cache, b.binding.state.cache);
    case "DynamicValue":
      return (
        (a.provider as ExistingProvider).useExisting ===
        (b.provider as ExistingProvider).useExisting
      );
    default:
      // There is no way to know what a factory uses.
      return false;
  }
}

/** What is different in the new tree, and what depends on it. */
function findChangedProviders(
  staleProviders: Map<BindingState, StaleProvider>
) {
  const changed = new Set<BindingState>();
  const add = (state: BindingState) => {
    if (staleProviders.has(state) && !changed.has(state)) {
      changed.add(state);
      getUsage(state).consumers.forEach(add);
    }
  };

  for (const [state, { replacement }] of staleProviders) {
    replacement || add(state);
  }

  return changed;
}

function findReasonToReload(
  changed: Set<BindingState>,
  staleProviders: Map<BindingState, StaleProvider>,
  staleContainers: Set<Container>
): string | undefined {
  for (const state of changed) {
    const { binding } = staleProviders.get(state) as StaleProvider;
    const { consumers, containers } = getUsage(state);
    const name = getName(binding.serviceIdentifier);

    if (
      [...consumers].some((item) => !staleProviders.has(item)) ||
      [...containers].some((item) => !staleContainers.has(item))
    ) {
      return `${name} is in use outside the updated modules`;
    }

    if (state.activated && hasCleanUp(binding)) {
      return `${name} has to be cleaned up`;
    }
  }

  return undefined;
}

function hasCleanUp({
  onDeactivation,
  implementationType,
}: interfaces.Binding) {
  return (
    !!onDeactivation ||
    (typeof implementationType === "function" &&
      hasMetadata(METADATA_KEY.PRE_DESTROY, implementationType))
  );
}

/** Gives the new bindings, and their copies in other modules, what the old ones had created. */
function keepUnchangedProviders(
  staleProviders: Map<BindingState, StaleProvider>,
  changed: Set<BindingState>,
  newModules: NewableModule[]
) {
  const kept = new Map<BindingState, BindingState>();

  for (const [state, { replacement }] of staleProviders) {
    if (replacement && !changed.has(state)) {
      kept.set(replacement.binding.state, state);
    }
  }

  for (const { binding } of newModules.flatMap(getModuleRecords)) {
    binding.state = kept.get(binding.state) ?? binding.state;
  }
}

function getName(serviceIdentifier: interfaces.ServiceIdentifier) {
  return typeof serviceIdentifier === "function"
    ? (serviceIdentifier as Newable).name
    : String(serviceIdentifier);
}
