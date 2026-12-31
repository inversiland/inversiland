import {
  expectRefreshed,
  expectReloaded,
  screen,
  startApp,
} from "./support/project";

const inline = screen(
  "getModuleContainer(FeatureModule).get(Store).show()",
  `
    import { getModuleContainer } from "inversiland";
    import { FeatureModule } from "./FeatureModule";
    import { Store } from "./Store";
  `
);

describe.each(["hermes-stable", "hermes-canary"] as const)(
  "React Native: ways to write a module or a store (%s)",
  (profile) => {
    it("Should refresh when the module file exports only the class.", async () => {
      const app = await startApp(
        {
          "App.tsx": inline,
          "FeatureModule.ts": `
            import { module } from "inversiland";
            import { Store } from "./Store";
            @module({ providers: [Store] })
            export class FeatureModule {}
          `,
        },
        { profile }
      );

      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2");
      await app.edit("Store.ts", "v2", "v3");
      expectRefreshed(app, "v3");
    });

    it("Should refresh through nested modules that export only the class.", async () => {
      const app = await startApp(
        {
          "App.tsx": inline,
          "FeatureModule.ts": `
            import { module } from "inversiland";
            import { Store } from "./Store";
            @module({ providers: [Store] })
            export default class Feature {}
            export { Feature as FeatureModule };
          `,
          "ParentModule.ts": `
            import { module } from "inversiland";
            import { FeatureModule } from "./FeatureModule";
            @module({ imports: [FeatureModule] })
            export class ParentModule {}
          `,
          "AppModule.ts": `
            import { module } from "inversiland";
            import { ParentModule } from "./ParentModule";
            @module({ imports: [ParentModule] })
            export class AppModule {}
            export default AppModule;
          `,
        },
        { profile }
      );

      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2");
    });

    it("Should refresh a store without methods.", async () => {
      const app = await startApp(
        {
          "Store.ts": `
            import { injectable } from "inversiland";
            @injectable()
            export class Store { label = "v1"; }
          `,
          "App.tsx": screen("container.get(Store).label"),
        },
        { profile }
      );

      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2");
      await app.edit("Store.ts", "v2", "v3");
      expectRefreshed(app, "v3");
    });

    it("Should refresh a store whose methods are arrow functions.", async () => {
      const app = await startApp(
        {
          "Store.ts": `
            import { injectable } from "inversiland";
            @injectable()
            export class Store { show = () => "v1"; }
          `,
        },
        { profile }
      );

      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2");
    });

    it("Should refresh an inherited store and its base class.", async () => {
      const app = await startApp(
        {
          "Base.ts": `
            import { injectable } from "inversiland";
            @injectable()
            export class Base { base() { return "base1"; } }
          `,
          "Store.ts": `
            import { injectable } from "inversiland";
            import { Base } from "./Base";
            @injectable()
            export class Store extends Base { show() { return "v1 " + this.base(); } }
          `,
        },
        { profile }
      );

      await app.edit("Base.ts", "base1", "base2");
      expectRefreshed(app, "v1 base2");
      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2 base2");
    });

    it("Should refresh a store that uses a class as token.", async () => {
      const app = await startApp(
        {
          "Contract.ts": `export abstract class Contract { abstract show(): string }`,
          "Store.ts": `
            import { injectable } from "inversiland";
            import { Contract } from "./Contract";
            @injectable()
            export class Store extends Contract { show() { return "v1"; } }
          `,
          "FeatureModule.ts": `
            import { getModuleContainer, module } from "inversiland";
            import { Contract } from "./Contract";
            import { Store } from "./Store";
            @module({ providers: [{ provide: Contract, useClass: Store }] })
            export class FeatureModule {}
            export const container = getModuleContainer(FeatureModule);
          `,
          "App.tsx": screen(
            "container.get(Contract).show()",
            `import { container } from "./FeatureModule"; import { Contract } from "./Contract";`
          ),
        },
        { profile }
      );

      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2");
    });

    it("Should refresh a MobX store without adding observables to it.", async () => {
      const app = await startApp(
        {
          "Store.ts": `
            import { injectable } from "inversiland";
            import { makeAutoObservable } from "mobx";
            @injectable()
            export class Store {
              label = "v1";
              constructor() { makeAutoObservable(this); }
            }
          `,
          "App.tsx": screen(
            "JSON.stringify(toJS(container.get(Store))) + Object.keys(container.get(Store))",
            `
              import { toJS } from "mobx";
              import { container } from "./FeatureModule";
              import { Store } from "./Store";
            `
          ),
        },
        { profile }
      );
      expect(app.text()).toBe('{"label":"v1"}label | screen 1');

      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, '{"label":"v2"}label');
    });
  }
);

describe("React Native: root module", () => {
  it("Should reload the app when its file exports something else, as Metro does.", async () => {
    const app = await startApp({
      "AppModule.ts": `
        import { getModuleContainer, module } from "inversiland";
        import { FeatureModule } from "./FeatureModule";
        @module({ imports: [FeatureModule] })
        export default class AppModule {}
        export const container = getModuleContainer(AppModule);
      `,
    });

    await app.edit("Store.ts", "v1", "v2");
    expectReloaded(app, "v2");
  });
});
