import { App, AppOptions, createApp } from "./createApp";

/** The files of a minimal app: a screen that shows a store of a module. */
export const project = {
  "index.ts": `
    import { registerRootComponent } from "expo";
    import { Inversiland } from "inversiland";
    import App from "./App";
    import AppModule from "./AppModule";

    Inversiland.options.defaultScope = "Singleton";
    Inversiland.run(AppModule);
    registerRootComponent(App);
  `,
  "AppModule.ts": `
    import { module } from "inversiland";
    import { FeatureModule } from "./FeatureModule";

    @module({ imports: [FeatureModule] })
    export default class AppModule {}
  `,
  "FeatureModule.ts": `
    import { getModuleContainer, module } from "inversiland";
    import { Store } from "./Store";

    @module({ providers: [Store] })
    export class FeatureModule {}

    export const container = getModuleContainer(FeatureModule);
  `,
  "Store.ts": `
    import { injectable } from "inversiland";

    @injectable()
    export class Store {
      count = 0;
      show() { return "v1"; }
    }
  `,
  "App.tsx": screen(`container.get(Store).show()`),
};

/** A screen that shows an expression and an id that is lost if it remounts. */
export function screen(
  expression: string,
  imports = `
    import { container } from "./FeatureModule";
    import { Store } from "./Store";
  `
) {
  return `
    import { useEffect, useMemo, useState } from "react";
    import { newScreenId } from "device";
    ${imports}

    export default function App() {
      const [id] = useState(newScreenId);
      return <>{${expression}} | screen {id}</>;
    }
  `;
}

const apps: App[] = [];

export async function startApp(
  files: Record<string, string> = {},
  options?: AppOptions
) {
  const app = await createApp({ ...project, ...files }, options);
  apps.push(app);
  return app;
}

afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.close();
  }
  jest.restoreAllMocks();
});

/** The new code is on the same screen, without restarting the app. */
export function expectRefreshed(app: App, shown: string) {
  expect(app.errors).toEqual([]);
  expect(app.reloads).toEqual([]);
  expect(app.text()).toBe(`${shown} | screen 1`);
}

/** The app has restarted once and shows the new code. */
export function expectReloaded(app: App, shown: string) {
  expect(app.errors).toEqual([]);
  expect(app.reloads).toHaveLength(1);
  expect(app.text()).toBe(`${shown} | screen 2`);
}
