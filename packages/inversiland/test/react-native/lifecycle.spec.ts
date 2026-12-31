import { expectRefreshed, project, screen, startApp } from "./support/project";

describe("React Native: errors while editing", () => {
  it.each([
    ["Store.ts", "count = 0;", "static broken = missing;"],
    ["FeatureModule.ts", "@module(", "missing(); @module("],
    ["AppModule.ts", "@module(", "missing(); @module("],
  ])(
    "Should keep the previous code when %s fails to load, and recover.",
    async (file, from, to) => {
      const app = await startApp();

      await app.edit(file as keyof typeof project, from, to);
      expect(app.errors.map(String)).toEqual([
        "ReferenceError: missing is not defined",
      ]);
      await app.rerender();
      expect(app.text()).toBe("v1 | screen 1");

      app.errors.length = 0;
      await app.edit(file, to, from);
      expectRefreshed(app, "v1");
      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2");
    }
  );

  it("Should undo everything when the new modules can't be bound, and recover.", async () => {
    const app = await startApp({
      "Global.ts": `
        import { injectable } from "inversiland";
        @injectable()
        export class Global { count = 0; next() { return "global1:" + ++this.count; } }
      `,
      "Store.ts": `
        import { inject, injectable } from "inversiland";
        @injectable()
        export class Store {
          constructor(@inject("global") private readonly global: any) {}
          show() { return "v1 " + this.global.next(); }
        }
      `,
      "FeatureModule.ts": `
        import { getModuleContainer, module } from "inversiland";
        import { Global } from "./Global";
        import { Store } from "./Store";
        @module({
          providers: [Store, { isGlobal: true, provide: "global", useClass: Global }],
          exports: [Store],
        })
        export class FeatureModule {}
        export const container = getModuleContainer(FeatureModule);
      `,
    });
    const oldContainer = app.exports("FeatureModule.ts").container;
    const { Store } = app.exports("Store.ts");
    const { globalContainer } = app.library().Inversiland;

    await app.edit("FeatureModule.ts", "exports: [Store]", 'exports: ["nope"]');
    expect(app.errors).toHaveLength(1);
    expect(app.errors[0].message).toContain("nope");
    expect(app.reloads).toEqual([]);
    expect(globalContainer.getAll("global")).toHaveLength(1);
    expect(oldContainer.get(Store).show()).toBe("v1 global1:2");

    app.errors.length = 0;
    await app.edit("FeatureModule.ts", 'exports: ["nope"]', "exports: [Store]");
    expect(app.errors).toEqual([]);
    expect(app.reloads).toEqual([]);
    expect(app.text()).toMatch(/^v1 global1:\d \| screen 1$/);
    expect(globalContainer.getAll("global")).toHaveLength(1);
  });

  it("Should bind a module that was left unbound because another one failed.", async () => {
    const app = await startApp({
      "OtherModule.ts": `
        import { module } from "inversiland";
        import { Store } from "./Store";
        @module({ providers: [Store], exports: [Store] })
        export class OtherModule {}
      `,
      "AppModule.ts": `
        import { module } from "inversiland";
        import { FeatureModule } from "./FeatureModule";
        import { OtherModule } from "./OtherModule";
        @module({ imports: [FeatureModule, OtherModule] })
        export default class AppModule {}
      `,
    });

    await app.edit("OtherModule.ts", "exports: [Store]", 'exports: ["nope"]');
    // FeatureModule is executed again here, but not in the edit that fixes it.
    await app.edit("Store.ts", "v1", "v2");
    expect(app.errors.length).toBeGreaterThan(0);

    app.errors.length = 0;
    await app.edit("OtherModule.ts", 'exports: ["nope"]', "exports: [Store]");
    // Metro didn't get to the screen when it failed, so it has to keep working as it was.
    await app.rerender();
    expectRefreshed(app, "v1");
    await app.edit("App.tsx", ".show()", '.show() + "!"');
    expectRefreshed(app, "v2!");
  });
});

describe("React Native: lifecycle", () => {
  it("Should still reject running twice.", async () => {
    const app = await startApp();
    const { Inversiland } = app.library();

    await app.edit("Store.ts", "v1", "v2");
    expect(() =>
      Inversiland.run(app.exports("AppModule.ts").default)
    ).toThrow();
  });

  it("Should reset and run again after a refresh.", async () => {
    const app = await startApp();
    const { Inversiland } = app.library();

    await app.edit("Store.ts", "v1", "v2");
    const { container } = app.exports("FeatureModule.ts");
    const { Store } = app.exports("Store.ts");
    await Inversiland.reset();
    expect(container.isBound(Store)).toBe(false);

    Inversiland.options.logLevel = "none";
    Inversiland.run(app.exports("AppModule.ts").default);
    expect(container.get(Store).show()).toBe("v2");
  });

  it("Should call onModuleBound for the modules bound again.", async () => {
    const app = await startApp();
    const onModuleBound = jest.fn();
    app.library().Inversiland.setOnModuleBound(onModuleBound);

    await app.edit("Store.ts", "v1", "v2");
    expect(onModuleBound).toHaveBeenCalledTimes(2);
  });

  it("Should not touch a module loaded later that isn't in the tree.", async () => {
    const app = await startApp();
    const { module, getModuleContainer } = app.library();
    const { Store } = app.exports("Store.ts");
    class LaterModule {}
    module({ providers: [Store] })(LaterModule);

    expect(getModuleContainer(LaterModule).isBound(Store)).toBe(false);
  });
});

describe("React Native: outside development", () => {
  it("Should leave the classes as they are.", async () => {
    const files = { "App.tsx": screen("container.get(Store).show()") };
    const production = await startApp(files, { dev: false });
    expect(production.text()).toBe("v1 | screen 1");
    expect(
      Object.getOwnPropertyNames(
        production.exports("FeatureModule.ts").FeatureModule.prototype
      )
    ).toEqual(["constructor"]);
    expect(
      Object.getOwnPropertyNames(
        production.exports("Store.ts").Store.prototype
      ).sort()
    ).toEqual(["constructor", "show"]);
  });

  it("Should not bind again a root module defined twice.", async () => {
    const app = await startApp({}, { dev: false });
    const { Inversiland, module } = app.library();
    const onModuleBound = jest.fn();
    Inversiland.setOnModuleBound(onModuleBound);

    class AppModule {}
    module({})(AppModule);
    expect(onModuleBound).not.toHaveBeenCalled();
  });
});
