import {
  expectRefreshed,
  expectReloaded,
  screen,
  startApp,
} from "./support/project";

const TOKEN = `export const Token = Symbol("Token"); export const Alias = Symbol("Alias");`;
const TOKEN_IMPORTS = `
  import { container } from "./FeatureModule";
  import { Alias, Token } from "./tokens";
`;
const featureWith = (providers: string) => `
  import { getModuleContainer, module } from "inversiland";
  import { Store } from "./Store";
  import { Alias, Token } from "./tokens";
  @module({ providers: [${providers}] })
  export class FeatureModule {}
  export const container = getModuleContainer(FeatureModule);
`;

describe("React Native: provider types", () => {
  it.each([
    ["useClass", "{ provide: Token, useClass: Store }", "get(Token).show()"],
    [
      "useValue",
      "{ provide: Token, useValue: new Store() }",
      "get(Token).show()",
    ],
    [
      "useFactory",
      "{ provide: Token, useFactory: () => () => new Store() }",
      "get(Token)().show()",
    ],
    [
      "useAsyncFactory",
      "{ provide: Token, useAsyncFactory: () => async () => new Store() }",
      "get(Token) && new (Object.getPrototypeOf(new Store()).constructor)().show()",
    ],
    [
      "useExisting",
      "Store, { provide: Alias, useExisting: Store }",
      "get(Alias).show()",
    ],
  ])("Should refresh a provider with %s.", async (_name, providers, get) => {
    const app = await startApp({
      "tokens.ts": TOKEN,
      "FeatureModule.ts": featureWith(providers),
      "App.tsx": screen(
        `container.${get}`,
        `${TOKEN_IMPORTS} import { Store } from "./Store";`
      ),
    });
    expect(app.text()).toBe("v1 | screen 1");

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2");
  });

  it.each(["Singleton", "Transient", "Request"])(
    "Should refresh a provider with %s scope.",
    async (scope) => {
      const app = await startApp({
        "tokens.ts": TOKEN,
        "FeatureModule.ts": featureWith(
          `{ useClass: Store, scope: "${scope}" }`
        ),
      });

      await app.edit("Store.ts", "v1", "v2");
      expectRefreshed(app, "v2");
    }
  );

  it("Should refresh a value written in the module.", async () => {
    const app = await startApp({
      "tokens.ts": TOKEN,
      "FeatureModule.ts": featureWith(
        `{ provide: Token, useValue: { text: "value1" } }`
      ),
      "App.tsx": screen("container.get(Token).text", TOKEN_IMPORTS),
    });

    await app.edit("FeatureModule.ts", "value1", "value2");
    expectRefreshed(app, "value2");
  });
});

describe("React Native: global providers", () => {
  const globalFeature = {
    "tokens.ts": TOKEN,
    "FeatureModule.ts": featureWith(
      "{ isGlobal: true, provide: Token, useClass: Store }"
    ),
    "App.tsx": screen("container.get(Token).show()", TOKEN_IMPORTS),
  };

  it("Should replace a global provider instead of adding another one.", async () => {
    const app = await startApp(globalFeature);

    await app.edit("Store.ts", "v1", "v2");
    await app.edit("Store.ts", "v2", "v3");
    expectRefreshed(app, "v3");
    expect(
      app
        .library()
        .Inversiland.globalContainer.getAll(app.exports("tokens.ts").Token)
    ).toHaveLength(1);
  });

  it("Should keep the global providers of other modules with the same token.", async () => {
    const app = await startApp({
      ...globalFeature,
      "Other.ts": `
        import { injectable } from "inversiland";
        @injectable()
        export class Other { show() { return "other"; } }
      `,
      "OtherModule.ts": `
        import { module } from "inversiland";
        import { Other } from "./Other";
        import { Token } from "./tokens";
        @module({ providers: [{ isGlobal: true, provide: Token, useClass: Other }] })
        export class OtherModule {}
      `,
      "AppModule.ts": `
        import { module } from "inversiland";
        import { FeatureModule } from "./FeatureModule";
        import { OtherModule } from "./OtherModule";
        @module({ imports: [FeatureModule, OtherModule] })
        export default class AppModule {}
      `,
      "App.tsx": screen(
        `container.getAll(Token).map((item) => item.show()).sort().join()`,
        TOKEN_IMPORTS
      ),
    });
    expect(app.text()).toBe("other,v1 | screen 1");

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "other,v2");
  });

  it("Should inject every provider of a token in a multi injection.", async () => {
    const app = await startApp({
      "tokens.ts": TOKEN,
      "Plugins.ts": `
        import { injectable } from "inversiland";
        @injectable() export class PluginA { name() { return "a1"; } }
        @injectable() export class PluginB { name() { return "b1"; } }
      `,
      "Store.ts": `
        import { injectable, multiInject } from "inversiland";
        import { Token } from "./tokens";
        @injectable()
        export class Store {
          constructor(@multiInject(Token) private readonly plugins: any[]) {}
          show() { return this.plugins.map((plugin) => plugin.name()).join(); }
        }
      `,
      "FeatureModule.ts": `
        import { getModuleContainer, module } from "inversiland";
        import { PluginA, PluginB } from "./Plugins";
        import { Store } from "./Store";
        import { Token } from "./tokens";
        @module({
          providers: [
            Store,
            { provide: Token, useClass: PluginA },
            { provide: Token, useClass: PluginB },
          ],
        })
        export class FeatureModule {}
        export const container = getModuleContainer(FeatureModule);
      `,
    });
    expect(app.text()).toBe("a1,b1 | screen 1");

    await app.edit("Plugins.ts", "b1", "b2");
    expectRefreshed(app, "a1,b2");
  });

  it("Should keep what was bound by hand to the global container.", async () => {
    const app = await startApp();
    const { globalContainer } = app.library().Inversiland;
    globalContainer.bind("manual").toConstantValue("by hand");

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2");
    expect(globalContainer.get("manual")).toBe("by hand");
  });

  it("Should reload when a provider of the root module changes, as it's used directly from it.", async () => {
    const app = await startApp({
      "AppModule.ts": `
        import { module } from "inversiland";
        import { Store } from "./Store";
        @module({ providers: [Store] })
        export default class AppModule {}
      `,
      "App.tsx": screen(
        "getModuleContainer(AppModule).get(Store).show()",
        `
          import { getModuleContainer } from "inversiland";
          import AppModule from "./AppModule";
          import { Store } from "./Store";
        `
      ),
    });

    await app.edit("Store.ts", "v1", "v2");
    expectReloaded(app, "v2");
  });

  describe("factories of the root module", () => {
    const greeter = (name: string) => `
      import { inject, injectable } from "inversiland";
      @injectable()
      export class ${name} {
        constructor(@inject("greet") private readonly greet: () => string) {}
        show() { return "${name}1 " + this.greet(); }
      }
    `;
    const files = {
      "Store.ts": greeter("Store"),
      "Other.ts": greeter("Other"),
      "OtherModule.ts": `
        import { getModuleContainer, module } from "inversiland";
        import { Other } from "./Other";
        @module({ providers: [Other] })
        export class OtherModule {}
        export const otherContainer = getModuleContainer(OtherModule);
      `,
      "AppModule.ts": `
        import { module } from "inversiland";
        import { FeatureModule } from "./FeatureModule";
        import { OtherModule } from "./OtherModule";
        @module({
          imports: [FeatureModule, OtherModule],
          providers: [{ provide: "greet", useFactory: () => () => "hello" }],
        })
        export default class AppModule {}
      `,
    };

    it("Should refresh when only the edited module uses them.", async () => {
      const app = await startApp(files);

      await app.edit("Store.ts", "Store1", "Store2");
      expectRefreshed(app, "Store2 hello");
    });

    // The root module is executed on every edit, and a factory can't be compared with the old one.
    it("Should reload when a module that isn't updated uses them.", async () => {
      const app = await startApp({
        ...files,
        "App.tsx": screen(
          `container.get(Store).show() + " " + otherContainer.get(Other).show()`,
          `
            import { container } from "./FeatureModule";
            import { Other } from "./Other";
            import { otherContainer } from "./OtherModule";
            import { Store } from "./Store";
          `
        ),
      });

      await app.edit("Store.ts", "Store1", "Store2");
      expectReloaded(app, "Store2 hello Other1 hello");
    });
  });
});
