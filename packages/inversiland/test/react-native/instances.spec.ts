import {
  expectRefreshed,
  expectReloaded,
  screen,
  startApp,
} from "./support/project";

const counter = (name: string) => `
  import { injectable } from "inversiland";
  @injectable()
  export class ${name} { count = 0; next() { return "${name}1:" + ++this.count; } }
`;

describe("React Native: what keeps its data", () => {
  const files = {
    "Settings.ts": counter("Settings"),
    "Dependency.ts": counter("Dependency"),
    "Dependent.ts": `
      import { inject, injectable } from "inversiland";
      @injectable()
      export class Dependent {
        count = 0;
        constructor(@inject("dependency") private readonly dependency: any) {}
        next() { return "Dependent:" + ++this.count + " " + this.dependency.next(); }
      }
    `,
    "FeatureModule.ts": `
      import { getModuleContainer, module } from "inversiland";
      import { Dependency } from "./Dependency";
      import { Dependent } from "./Dependent";
      import { Settings } from "./Settings";
      @module({
        providers: [Settings, Dependent, { provide: "dependency", useClass: Dependency }],
      })
      export class FeatureModule {}
      export const container = getModuleContainer(FeatureModule);
    `,
    "App.tsx": screen(
      `[container.get(Settings).next(), container.get(Dependent).next()].join(" ")`,
      `
        import { Dependent } from "./Dependent";
        import { container } from "./FeatureModule";
        import { Settings } from "./Settings";
      `
    ),
  };

  it("Should keep the singletons of the module that don't change.", async () => {
    const app = await startApp(files);
    expect(app.text()).toBe("Settings1:1 Dependent:1 Dependency1:1 | screen 1");

    await app.edit("Settings.ts", "Settings1", "Settings2");
    expectRefreshed(app, "Settings2:1 Dependent:2 Dependency1:2");
  });

  it("Should restart the singletons that depend on the edited one.", async () => {
    const app = await startApp(files);

    await app.edit("Dependency.ts", "Dependency1", "Dependency2");
    expectRefreshed(app, "Settings1:2 Dependent:1 Dependency2:1");
  });

  it("Should keep doing it after several edits.", async () => {
    const app = await startApp(files);

    await app.edit("Settings.ts", "Settings1", "Settings2");
    await app.edit("Settings.ts", "Settings2", "Settings3");
    expectRefreshed(app, "Settings3:1 Dependent:3 Dependency1:3");
    await app.edit("Dependency.ts", "Dependency1", "Dependency2");
    expectRefreshed(app, "Settings3:2 Dependent:1 Dependency2:1");
  });

  it("Should keep the singletons of the root module and of modules that aren't executed again.", async () => {
    const app = await startApp({
      "Session.ts": counter("Session"),
      "Root.ts": counter("Root"),
      "SessionModule.ts": `
        import { module } from "inversiland";
        import { Session } from "./Session";
        @module({ providers: [{ isGlobal: true, provide: "session", useClass: Session }] })
        export class SessionModule {}
      `,
      "AppModule.ts": `
        import { module } from "inversiland";
        import { FeatureModule } from "./FeatureModule";
        import { Root } from "./Root";
        import { SessionModule } from "./SessionModule";
        @module({
          imports: [FeatureModule, SessionModule],
          providers: [
            { provide: "root", useClass: Root },
            { provide: "config", useValue: { urls: ["a"], retry: 1 } },
          ],
        })
        export default class AppModule {}
      `,
      "Store.ts": `
        import { inject, injectable } from "inversiland";
        @injectable()
        export class Store {
          constructor(
            @inject("session") private readonly session: any,
            @inject("root") private readonly root: any,
            @inject("config") private readonly config: any,
          ) {}
          show() { return "v1 " + this.session.next() + " " + this.root.next() + " " + this.config.urls; }
        }
      `,
    });
    expect(app.text()).toBe("v1 Session1:1 Root1:1 a | screen 1");

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2 Session1:2 Root1:2 a");
  });
});

describe("React Native: what is used outside the refreshed modules", () => {
  const session = (use: string) => ({
    "Session.ts": `
      import { injectable } from "inversiland";
      @injectable()
      export class Session { show() { return "session1"; } }
    `,
    "SessionModule.ts": `
      import { getModuleContainer, module } from "inversiland";
      import { Session } from "./Session";
      @module({ providers: [{ isGlobal: true, provide: "session", useClass: Session }] })
      export class SessionModule {}
      export const sessionContainer = getModuleContainer(SessionModule);
    `,
    "AppModule.ts": `
      import { module } from "inversiland";
      import { FeatureModule } from "./FeatureModule";
      import { SessionModule } from "./SessionModule";
      @module({ imports: [FeatureModule, SessionModule] })
      export default class AppModule {}
    `,
    "Store.ts": `
      import { inject, injectable } from "inversiland";
      @injectable()
      export class Store {
        constructor(@inject("session") readonly session: any) {}
        show() { return this.session.show(); }
      }
    `,
    "App.tsx": screen(
      use,
      `
        import { Inversiland, getModuleContainer } from "inversiland";
        import AppModule from "./AppModule";
        import { container } from "./FeatureModule";
        import { Store } from "./Store";
      `
    ),
  });

  it.each([
    ["injected in another module", "container.get(Store).show()"],
    [
      "obtained from the root module",
      'getModuleContainer(AppModule).get("session").show()',
    ],
    [
      "obtained from the global container",
      'Inversiland.globalContainer.get("session").show()',
    ],
    ["obtained from another module", 'container.get("session").show()'],
  ])(
    "Should reload instead of mixing versions when it's %s.",
    async (_name, use) => {
      const app = await startApp(session(use));

      await app.edit("Session.ts", "session1", "session2");
      expectReloaded(app, "session2");
    }
  );

  it("Should refresh without reloading if nobody has used it yet.", async () => {
    const app = await startApp(session(`"not used"`));

    await app.edit("Session.ts", "session1", "session2");
    expectRefreshed(app, "not used");
    expect(
      app
        .library()
        .Inversiland.globalContainer.get<{ show(): string }>("session")
        .show()
    ).toBe("session2");
  });
});

describe("React Native: timers and subscriptions", () => {
  const withTimer = (options: {
    provider?: string;
    methods?: string;
    use?: string;
  }) => ({
    "Clock.ts": `
      import { injectable } from "inversiland";
      import { preDestroy } from "@inversiland/inversify";
      import { log, startTimer } from "device";
      @injectable()
      export class Clock {
        stop = startTimer("clock1");
        show() { return "running"; }
        ${options.methods ?? ""}
      }
    `,
    "FeatureModule.ts": `
      import { getModuleContainer, module } from "inversiland";
      import { log } from "device";
      import { Clock } from "./Clock";
      @module({ providers: [{ useClass: Clock, ${options.provider ?? ""} }] })
      export class FeatureModule {}
      export const container = getModuleContainer(FeatureModule);
    `,
    "App.tsx": screen(
      options.use ?? "container.get(Clock).show()",
      `import { Clock } from "./Clock"; import { container } from "./FeatureModule";`
    ),
  });

  it.each([
    [
      "onDeactivation",
      {
        provider: `onDeactivation: (clock) => { log("deactivated"); clock.stop(); }`,
      },
    ],
    [
      "an async onDeactivation",
      {
        provider: `onDeactivation: async (clock) => { log("deactivated"); clock.stop(); }`,
      },
    ],
    [
      "@preDestroy",
      {
        methods: `@preDestroy() destroy() { log("deactivated"); this.stop(); }`,
      },
    ],
  ])(
    "Should reload when a singleton with %s changes, leaving one timer.",
    async (_name, options) => {
      const app = await startApp(withTimer(options));
      expect(app.device.timers).toEqual(["clock1"]);

      await app.edit("Clock.ts", "clock1", "clock2");
      expectReloaded(app, "running");
      expect(app.device.timers).toEqual(["clock2"]);
      expect(app.device.log).toEqual([]);
    }
  );

  it("Should not reload nor clean up a singleton with onDeactivation that doesn't change.", async () => {
    const files = withTimer({
      provider: `onDeactivation: (clock) => { log("deactivated"); clock.stop(); }`,
    });
    const app = await startApp({
      ...files,
      "FeatureModule.ts": files["FeatureModule.ts"]
        .replace("providers: [", "providers: [Store, ")
        .replace("@module", `import { Store } from "./Store"; @module`),
    });

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "running");
    expect(app.device.timers).toEqual(["clock1"]);
    expect(app.device.log).toEqual([]);
  });

  it("Should not reload if the singleton hasn't been created yet.", async () => {
    const app = await startApp(
      withTimer({
        provider: `onDeactivation: (clock) => clock.stop()`,
        use: `"idle"`,
      })
    );

    await app.edit("Clock.ts", "clock1", "clock2");
    expectRefreshed(app, "idle");
    expect(app.device.timers).toEqual([]);
  });

  // Nobody can know that it left a timer behind, so this is a known limit.
  it("Should leave the timer of a singleton that doesn't declare how to clean up.", async () => {
    const app = await startApp(withTimer({}));

    await app.edit("Clock.ts", "clock1", "clock2");
    expectRefreshed(app, "running");
    expect(app.device.timers).toEqual(["clock1", "clock2"]);
  });

  it("Should leave one subscription when the screen subscribes in useEffect.", async () => {
    const app = await startApp({
      "Store.ts": `
        import { injectable } from "inversiland";
        import { startTimer } from "device";
        @injectable()
        export class Store {
          subscribe() { return startTimer("store1"); }
          show() { return "subscribed"; }
        }
      `,
      "App.tsx": `
        import { useEffect, useState } from "react";
        import { newScreenId } from "device";
        import { container } from "./FeatureModule";
        import { Store } from "./Store";
        export default function App() {
          const [id] = useState(newScreenId);
          useEffect(() => container.get(Store).subscribe(), []);
          return <>{container.get(Store).show()} | screen {id}</>;
        }
      `,
    });

    await app.edit("Store.ts", "store1", "store2");
    expectRefreshed(app, "subscribed");
    expect(app.device.timers).toEqual(["store2"]);
  });
});
