/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-var-requires, no-extend-native */
import { readFileSync } from "node:fs";

import { transformSync } from "@babel/core";

/**
 * A tiny React Native app that lives in memory.
 *
 * Files are compiled with React Native's Babel preset and run by Metro's own
 * runtime, so `save()` goes through the same hot update algorithm as a device.
 * Only the bundler (dependency graph) is ours. A full reload starts the app
 * again from the current files with fresh copies of every library.
 */
export interface App {
  /** Text on the screen. */
  text(): string;
  /** Saves files the way an editor would and waits for the refresh. */
  save(changes: Record<string, string | null>): Promise<void>;
  /** Replaces text in one file and saves it. */
  edit(file: string, from: string, to: string): Promise<void>;
  /** Renders the screen again without editing anything. */
  rerender(): Promise<void>;
  /** Exports of a file, as the running app sees them. */
  exports(file: string): any;
  /** Inversiland, as the running app sees it. */
  library(): typeof import("../../../src");
  /** Reasons of the full reloads so far. */
  readonly reloads: string[];
  /** Errors shown by the redbox. */
  readonly errors: Error[];
  /** Survives full reloads: what happens outside the JavaScript runtime. */
  readonly device: Device;
  close(): Promise<void>;
}

export interface Device {
  /** Timers alive. A full reload stops them all. */
  timers: string[];
  log: string[];
}

export interface AppOptions {
  /** Metro's development mode. */
  dev?: boolean;
  /** "hermes-stable" compiles classes to functions, "hermes-canary" doesn't. */
  profile?: "hermes-stable" | "hermes-canary";
}

const METRO_RUNTIME = readFileSync(
  require.resolve("metro-runtime/src/polyfills/require.js"),
  "utf8"
);
const REFRESH_DELAY = 30;
const EXTENSIONS = ["", ".ts", ".tsx"];

const compiled = new Map<string, string>();

function compile(file: string, source: string, options: AppOptions) {
  const key = JSON.stringify([file, source, options]);
  let code = compiled.get(key);

  if (code === undefined) {
    code = transformSync(source, {
      filename: `/app/${file}`,
      babelrc: false,
      configFile: false,
      sourceType: "module",
      caller: {
        name: "metro",
        unstable_transformProfile: options.profile,
      } as any,
      presets: [
        [
          require.resolve("@react-native/babel-preset"),
          { dev: options.dev, enableBabelRuntime: false },
        ],
      ],
      plugins: [
        require.resolve("babel-plugin-transform-typescript-metadata"),
        [
          require.resolve("@babel/plugin-proposal-decorators"),
          { legacy: true },
        ],
        ...(options.dev
          ? [[require.resolve("react-refresh/babel"), { skipEnvCheck: true }]]
          : []),
      ],
    })?.code as string;
    compiled.set(key, code);
  }

  return code;
}

export async function createApp(
  initialFiles: Record<string, string>,
  { dev = true, profile = "hermes-stable" }: AppOptions = {}
): Promise<App> {
  const files = new Map(Object.entries(initialFiles));
  const ids = new Map<string, number>();
  const reloads: string[] = [];
  const errors: Error[] = [];
  const device: Device = { timers: [], log: [] };
  const globals = globalThis as any;

  let metro: any;
  let libraries: Record<string, any>;
  let renderer: any;
  let reloadRequested = false;
  let nextScreenId = 1;

  const idOf = (file: string) => {
    if (!ids.has(file)) {
      ids.set(file, ids.size);
    }
    return ids.get(file) as number;
  };
  const resolve = (request: string) => {
    const extension = EXTENSIONS.find((item) =>
      files.has(request.slice(2) + item)
    );
    return extension === undefined ? undefined : request.slice(2) + extension;
  };
  const codeOf = (file: string) =>
    compile(file, files.get(file) as string, { dev, profile });
  const importsOf = (file: string) =>
    [...codeOf(file).matchAll(/require\("(\.\/[^"]+)"\)/g)]
      .map((match) => resolve(match[1]))
      .filter((item): item is string => item !== undefined);

  /** Files reachable from index.ts and who imports each one, as Metro sends them. */
  const readGraph = () => {
    const importers = new Map<string, string[]>([["index.ts", []]]);
    const visit = (file: string) => {
      for (const imported of new Set(importsOf(file))) {
        const known = importers.get(imported);
        if (known) {
          known.push(file);
        } else {
          importers.set(imported, [file]);
          visit(imported);
        }
      }
    };
    visit("index.ts");
    return importers;
  };
  const define = (file: string, importers?: Map<string, string[]>) => {
    const inverseDependencies =
      importers &&
      Object.fromEntries(
        [...importers].map(([item, parents]) => [idOf(item), parents.map(idOf)])
      );
    const factory = new Function(
      "global",
      "require",
      "_importDefault",
      "_importAll",
      "module",
      "exports",
      "$RefreshReg$",
      "$RefreshSig$",
      codeOf(file)
    );
    const requireFrom = (request: string) => {
      const target = resolve(request);
      if (target !== undefined) {
        return metro.__r(idOf(target));
      }
      if (request in libraries) {
        return libraries[request];
      }
      throw new Error(`Unable to resolve module ${request} from ${file}`);
    };
    metro.__d(
      (
        _global: any,
        _require: any,
        a: any,
        b: any,
        module: any,
        exports: any
      ) =>
        factory(
          metro,
          requireFrom,
          a,
          b,
          module,
          exports,
          metro.$RefreshReg$,
          metro.$RefreshSig$
        ),
      idOf(file),
      [],
      file,
      inverseDependencies
    );
  };

  /** Hermes doesn't keep the source of functions. */
  const withoutSources = <T>(action: () => T): T => {
    const original = Function.prototype.toString;
    Function.prototype.toString = function () {
      return `function ${this.name}() { [bytecode] }`;
    };
    try {
      return action();
    } finally {
      Function.prototype.toString = original;
    }
  };

  const start = async () => {
    jest.resetModules();
    delete globals.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    globals.IS_REACT_ACT_ENVIRONMENT = true;
    device.timers.length = 0;
    const timers = device.timers;

    const runtime = require("react-refresh/runtime");
    runtime.injectIntoGlobalHook(globals);
    const refresh = {
      ...runtime,
      performFullRefresh: (reason: string) => {
        reloads.push(reason);
        reloadRequested = true;
      },
    };

    if (dev) {
      globals.__DEV__ = true;
      globals.__ReactRefresh = refresh;
    } else {
      delete globals.__DEV__;
      delete globals.__ReactRefresh;
    }

    const React = require("react");
    const { act, create } = require("react-test-renderer");
    let Root: any;

    libraries = {
      react: React,
      "react/jsx-runtime": require("react/jsx-runtime"),
      "react/jsx-dev-runtime": require("react/jsx-dev-runtime"),
      mobx: require("mobx"),
      "reflect-metadata": {},
      inversiland: require("../../../src"),
      "@inversiland/inversify": require("@inversiland/inversify"),
      expo: { registerRootComponent: (component: any) => (Root = component) },
      device: {
        /** Different for each mounted screen: shows whether its state is kept. */
        newScreenId: () => nextScreenId++,
        log: (message: string) => device.log.push(message),
        startTimer: (name: string) => {
          timers.push(name);
          return () => timers.splice(timers.indexOf(name), 1);
        },
      },
    };
    libraries.inversiland.Inversiland.options.logLevel = "none";

    metro = {
      __ReactRefresh: dev ? refresh : undefined,
      ErrorUtils: { reportFatalError: (error: Error) => errors.push(error) },
    };
    new Function(
      "global",
      "globalThis",
      "window",
      "__DEV__",
      "__METRO_GLOBAL_PREFIX__",
      METRO_RUNTIME
    )(metro, metro, undefined, dev, "");

    for (const file of readGraph().keys()) {
      define(file);
    }
    withoutSources(() => metro.__r(idOf("index.ts")));

    if (!Root) {
      throw errors.pop() ?? new Error("index.ts didn't register a component");
    }
    await act(async () => {
      renderer = create(React.createElement(Root));
    });
  };

  const settle = async () => {
    const { act } = require("react-test-renderer");
    try {
      await act(
        () => new Promise((done) => setTimeout(done, REFRESH_DELAY + 10))
      );
    } catch (error) {
      errors.push(error as Error);
    }
    if (reloadRequested) {
      reloadRequested = false;
      await act(async () => renderer.unmount());
      await start();
    }
  };

  // React reports here every render error, and that the renderer is deprecated.
  jest.spyOn(console, "error").mockImplementation();

  await start();

  const app: App = {
    reloads,
    errors,
    device,
    text: () => [renderer.toJSON() ?? []].flat().join(""),
    exports: (file) => metro.__r(idOf(file)),
    library: () => libraries.inversiland,
    async save(changes) {
      const known = new Set(readGraph().keys());

      for (const [file, source] of Object.entries(changes)) {
        source === null ? files.delete(file) : files.set(file, source);
      }

      const importers = readGraph();
      for (const file of importers.keys()) {
        known.has(file) || define(file);
      }
      withoutSources(() => {
        for (const file of Object.keys(changes)) {
          known.has(file) && importers.has(file) && define(file, importers);
        }
      });
      await settle();
    },
    edit(file, from, to) {
      const source = files.get(file) as string;
      if (!source?.includes(from)) {
        throw new Error(`"${from}" is not in ${file}`);
      }
      return app.save({ [file]: source.replace(from, to) });
    },
    async rerender() {
      const React = require("react");
      const { act } = require("react-test-renderer");
      const Root = renderer.root.type;
      await act(async () => renderer.update(React.createElement(Root)));
    },
    async close() {
      const { act } = require("react-test-renderer");
      await act(async () => renderer?.unmount());
      delete globals.__DEV__;
      delete globals.__ReactRefresh;
      delete globals.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    },
  };

  return app;
}
