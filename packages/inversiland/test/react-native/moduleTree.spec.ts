import {
  expectRefreshed,
  expectReloaded,
  screen,
  startApp,
} from "./support/project";

/** SharedModule exports a store that FeatureModule and OtherModule import. */
const shared = {
  "Shared.ts": `
    import { injectable } from "inversiland";
    @injectable()
    export class Shared { count = 0; show() { return "shared1"; } }
  `,
  "SharedModule.ts": `
    import { getModuleContainer, module } from "inversiland";
    import { Shared } from "./Shared";
    @module({ providers: [Shared], exports: [Shared] })
    export class SharedModule {}
    export const sharedContainer = getModuleContainer(SharedModule);
  `,
  "Store.ts": `
    import { injectImported, injectable } from "inversiland";
    import { Shared } from "./Shared";
    @injectable()
    export class Store {
      constructor(@injectImported(Shared) readonly shared: Shared) {}
      show() { return "v1 " + this.shared.show(); }
    }
  `,
  "FeatureModule.ts": `
    import { getModuleContainer, module } from "inversiland";
    import { SharedModule } from "./SharedModule";
    import { Store } from "./Store";
    @module({ imports: [SharedModule], providers: [Store] })
    export class FeatureModule {}
    export const container = getModuleContainer(FeatureModule);
  `,
  "OtherModule.ts": `
    import { getModuleContainer, module } from "inversiland";
    import { SharedModule } from "./SharedModule";
    @module({ imports: [SharedModule] })
    export class OtherModule {}
    export const otherContainer = getModuleContainer(OtherModule);
  `,
  "AppModule.ts": `
    import { module } from "inversiland";
    import { FeatureModule } from "./FeatureModule";
    import { OtherModule } from "./OtherModule";
    @module({ imports: [FeatureModule, OtherModule] })
    export default class AppModule {}
  `,
};

describe("React Native: module tree", () => {
  it("Should refresh a store that uses an imported provider.", async () => {
    const app = await startApp(shared);

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2 shared1");
  });

  it("Should refresh an imported provider.", async () => {
    const app = await startApp(shared);

    await app.edit("Shared.ts", "shared1", "shared2");
    expectRefreshed(app, "v1 shared2");
  });

  it("Should give every module the same instance of an exported singleton.", async () => {
    const app = await startApp(shared);
    const instances = () => {
      const { Shared } = app.exports("Shared.ts");
      return [
        app.exports("SharedModule.ts").sharedContainer.get(Shared),
        app.exports("OtherModule.ts").otherContainer.get(Shared),
        app.exports("FeatureModule.ts").container.get(Shared),
      ];
    };
    const [before] = instances();

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2 shared1");
    expect(new Set(instances())).toEqual(new Set([before]));

    await app.edit("Shared.ts", "shared1", "shared2");
    expectRefreshed(app, "v2 shared2");
    expect(new Set(instances()).size).toBe(1);
    expect(instances()[0]).not.toBe(before);
  });

  it("Should refresh a provider exported again with deep.", async () => {
    const app = await startApp({
      ...shared,
      "MiddleModule.ts": `
        import { module } from "inversiland";
        import { Shared } from "./Shared";
        import { SharedModule } from "./SharedModule";
        @module({ imports: [SharedModule], exports: [{ provide: Shared, deep: true }] })
        export class MiddleModule {}
      `,
      "FeatureModule.ts": shared["FeatureModule.ts"].replace(
        /SharedModule/g,
        "MiddleModule"
      ),
    });

    await app.edit("Shared.ts", "shared1", "shared2");
    expectRefreshed(app, "v1 shared2");
  });

  it("Should add, remove and add again a module.", async () => {
    const app = await startApp({
      "App.tsx": screen(
        `[container.get(Store).show(), Inversiland.globalContainer.isBound("extra")].join(" ")`,
        `
          import { Inversiland } from "inversiland";
          import { container } from "./FeatureModule";
          import { Store } from "./Store";
        `
      ),
    });
    const withExtra = `
      import { module } from "inversiland";
      import { ExtraModule } from "./ExtraModule";
      import { FeatureModule } from "./FeatureModule";
      @module({ imports: [FeatureModule, ExtraModule] })
      export default class AppModule {}
    `;
    const withoutExtra = `
      import { module } from "inversiland";
      import { FeatureModule } from "./FeatureModule";
      @module({ imports: [FeatureModule] })
      export default class AppModule {}
    `;
    const extra = `
      import { module } from "inversiland";
      @module({ providers: [{ isGlobal: true, provide: "extra", useValue: 1 }] })
      export class ExtraModule {}
    `;
    const isBound = () =>
      app.library().Inversiland.globalContainer.isBound("extra");

    await app.save({ "ExtraModule.ts": extra, "AppModule.ts": withExtra });
    expect(isBound()).toBe(true);
    await app.save({ "AppModule.ts": withoutExtra });
    expect(isBound()).toBe(false);
    await app.save({ "AppModule.ts": withExtra });
    expect(isBound()).toBe(true);
    expect(app.library().Inversiland.globalContainer.getAll("extra")).toEqual([
      1,
    ]);
    await app.rerender();
    expectRefreshed(app, "v1 true");
  });

  it("Should rename a module with global providers.", async () => {
    const feature = `
      import { getModuleContainer, module } from "inversiland";
      import { Store } from "./Store";
      @module({ providers: [{ isGlobal: true, useClass: Store }] })
      class FeatureModule {}
      export { FeatureModule };
      export const container = getModuleContainer(FeatureModule);
    `;
    const app = await startApp({ "FeatureModule.ts": feature });

    await app.save({
      "FeatureModule.ts": feature
        .replace("class FeatureModule", "class RenamedModule")
        .replace(
          "export { FeatureModule }",
          "export { RenamedModule as FeatureModule }"
        )
        .replace("(FeatureModule)", "(RenamedModule)"),
    });
    expectRefreshed(app, "v1");
    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2");
  });

  it("Should see the new imports from a container of the root module obtained before.", async () => {
    const app = await startApp(shared);
    const { Shared } = app.exports("Shared.ts");
    const root = app
      .library()
      .getModuleContainer(app.exports("AppModule.ts").default);

    await app.save({
      "AppModule.ts": `
        import { module } from "inversiland";
        import { FeatureModule } from "./FeatureModule";
        import { OtherModule } from "./OtherModule";
        import { SharedModule } from "./SharedModule";
        @module({ imports: [FeatureModule, OtherModule, SharedModule] })
        export default class AppModule {}
      `,
    });
    expectRefreshed(app, "v1 shared1");
    expect(root.get(Shared)).toBe(
      app.exports("SharedModule.ts").sharedContainer.get(Shared)
    );
  });
});

describe("React Native: dynamic modules", () => {
  const dynamic = {
    "Client.ts": `
      import { inject, injectable } from "inversiland";
      @injectable()
      export class Client {
        count = 0;
        constructor(@inject("config") readonly config: { url: string }) {}
        show() { return "client1 " + this.config.url; }
      }
    `,
    "ClientModule.ts": `
      import { getModuleContainer, module } from "inversiland";
      import { Client } from "./Client";
      @module({})
      export class ClientModule {
        static forRoot(url: string) {
          return {
            module: ClientModule,
            providers: [{ provide: "config", useValue: { url } }, Client],
            exports: [Client],
          };
        }
      }
      export const clientContainer = getModuleContainer(ClientModule);
    `,
    "AppModule.ts": `
      import { module } from "inversiland";
      import { ClientModule } from "./ClientModule";
      import { FeatureModule } from "./FeatureModule";
      @module({ imports: [ClientModule.forRoot("url1"), FeatureModule] })
      export default class AppModule {}
    `,
    "App.tsx": screen(
      `[container.get(Store).show(), clientContainer.get(Client).show(), clientContainer.get(Client).count++].join(" ")`,
      `
        import { Client } from "./Client";
        import { clientContainer } from "./ClientModule";
        import { container } from "./FeatureModule";
        import { Store } from "./Store";
      `
    ),
  };

  it("Should not bind twice nor restart a dynamic module when another file changes.", async () => {
    const app = await startApp(dynamic);
    expect(app.text()).toBe("v1 client1 url1 0 | screen 1");

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2 client1 url1 1");
    await app.edit("Store.ts", "v2", "v3");
    expectRefreshed(app, "v3 client1 url1 2");
  });

  it("Should refresh a provider of a dynamic module.", async () => {
    const app = await startApp(dynamic);

    await app.edit("Client.ts", "client1", "client2");
    expectRefreshed(app, "v1 client2 url1 0");
  });

  // The screen isn't executed again, so it would keep the old client.
  it("Should reload when the configuration of a dynamic module in use changes.", async () => {
    const app = await startApp(dynamic);

    await app.edit("AppModule.ts", "url1", "url2");
    expectReloaded(app, "v1 client1 url2 0");
  });
});
