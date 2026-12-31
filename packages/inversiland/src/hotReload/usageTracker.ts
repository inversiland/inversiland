import { Container, interfaces } from "@inversiland/inversify";

/**
 * Identifies what a binding creates. A binding shares it with its copies in other modules, so it's
 * the same as long as the singleton is the same.
 */
export type BindingState = interfaces.Binding["state"];

interface Usage {
  /** What it has been injected into. */
  consumers: Set<BindingState>;
  dependencies: Set<BindingState>;
  /** Containers that somebody has asked for it. */
  containers: Set<Container>;
}

const usages = new Map<BindingState, Usage>();

export function getUsage(state: BindingState): Usage {
  let usage = usages.get(state);

  if (!usage) {
    usage = {
      consumers: new Set(),
      dependencies: new Set(),
      containers: new Set(),
    };
    usages.set(state, usage);
  }

  return usage;
}

export function forgetUsage(state: BindingState) {
  usages.get(state)?.dependencies.forEach((dependency) => {
    usages.get(dependency)?.consumers.delete(state);
  });
  usages.delete(state);
}

export function forgetContainers(containers: Set<Container>) {
  for (const usage of usages.values()) {
    containers.forEach((container) => usage.containers.delete(container));
  }
}

export function forgetAllUsages() {
  usages.clear();
}

/**
 * @description Inversify middleware that records who uses each binding.
 */
export function usageMiddleware(
  planAndResolve: interfaces.Next
): interfaces.Next {
  return (args) => {
    const nextContextInterceptor = args.contextInterceptor;

    args.contextInterceptor = (context) => {
      recordRequest(context.plan.rootRequest, context.container as Container);

      return nextContextInterceptor(context);
    };

    return planAndResolve(args);
  };
}

function recordRequest(
  request: interfaces.Request,
  user: Container | BindingState
) {
  for (const { state } of request.bindings) {
    if (user instanceof Container) {
      getUsage(state).containers.add(user);
    } else {
      getUsage(state).consumers.add(user);
      getUsage(user).dependencies.add(state);
    }
  }

  for (const child of request.childRequests) {
    // A multi injection has a child request for each binding, with the same target.
    const isElement = child.target === request.target;

    recordRequest(child, isElement ? user : request.bindings[0].state);
  }
}
