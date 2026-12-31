import {
  expectRefreshed,
  expectReloaded,
  project,
  screen,
  startApp,
} from "./support/project";

/** Store -> use case -> repository, connected by a token. */
const layered = {
  "IRepository.ts": `
    export interface IRepository { read(): string }
    export const IRepositoryToken = Symbol("IRepository");
  `,
  "Repository.ts": `
    import { injectable } from "inversiland";
    @injectable()
    export default class Repository { read() { return "repository1"; } }
  `,
  "UseCase.ts": `
    import { inject, injectable } from "inversiland";
    import { type IRepository, IRepositoryToken } from "./IRepository";
    @injectable()
    export default class UseCase {
      constructor(@inject(IRepositoryToken) private readonly repository: IRepository) {}
      execute() { return "useCase1 " + this.repository.read(); }
    }
  `,
  "Store.ts": `
    import { inject, injectable } from "inversiland";
    import UseCase from "./UseCase";
    @injectable()
    export class Store {
      constructor(@inject(UseCase) private readonly useCase: UseCase) {}
      show() { return "store1 " + this.useCase.execute(); }
    }
  `,
  "FeatureModule.ts": `
    import { getModuleContainer, module } from "inversiland";
    import { IRepositoryToken } from "./IRepository";
    import Repository from "./Repository";
    import { Store } from "./Store";
    import UseCase from "./UseCase";
    @module({
      providers: [
        { provide: IRepositoryToken, useClass: Repository },
        UseCase,
        { useClass: Store, scope: "Transient" },
      ],
    })
    export class FeatureModule {}
    export const container = getModuleContainer(FeatureModule);
  `,
};

describe("React Native: editing files", () => {
  it("Should refresh a component.", async () => {
    const app = await startApp();
    expect(app.text()).toBe("v1 | screen 1");

    await app.edit("App.tsx", ".show()", '.show() + "!"');
    expectRefreshed(app, "v1!");
  });

  it("Should refresh a store.", async () => {
    const app = await startApp();

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2");
  });

  it("Should refresh a store many times in a row.", async () => {
    const app = await startApp();

    for (let version = 1; version <= 10; version++) {
      await app.edit("Store.ts", `v${version}`, `v${version + 1}`);
      expectRefreshed(app, `v${version + 1}`);
    }
  });

  it("Should go back to the previous code when an edit is undone.", async () => {
    const app = await startApp();

    await app.edit("Store.ts", "v1", "v2");
    await app.edit("Store.ts", "v2", "v1");
    expectRefreshed(app, "v1");
  });

  it("Should keep working when a component is edited after a store.", async () => {
    const app = await startApp();

    await app.edit("Store.ts", "v1", "v2");
    await app.edit("App.tsx", ".show()", '.show() + "!"');
    expectRefreshed(app, "v2!");
  });

  it("Should refresh a file saved without changes.", async () => {
    const app = await startApp();

    await app.save({ "Store.ts": project["Store.ts"] });
    expectRefreshed(app, "v1");
  });

  it.each([
    ["store", "Store.ts", "store1", "store2 useCase1 repository1"],
    ["use case", "UseCase.ts", "useCase1", "store1 useCase2 repository1"],
    [
      "repository injected by token",
      "Repository.ts",
      "repository1",
      "store1 useCase1 repository2",
    ],
  ])("Should refresh a %s.", async (_name, file, from, shown) => {
    const app = await startApp(layered);
    expect(app.text()).toBe("store1 useCase1 repository1 | screen 1");

    await app.edit(file, from, from.replace("1", "2"));
    expectRefreshed(app, shown);
  });

  it("Should refresh the file where a token is defined.", async () => {
    const app = await startApp(layered);

    await app.edit("IRepository.ts", '"IRepository"', '"IRepository2"');
    expectRefreshed(app, "store1 useCase1 repository1");
  });

  it("Should refresh several files saved at once.", async () => {
    const app = await startApp(layered);

    await app.save({
      "Store.ts": layered["Store.ts"].replace("store1", "store2"),
      "Repository.ts": layered["Repository.ts"].replace("y1", "y2"),
    });
    expectRefreshed(app, "store2 useCase1 repository2");
  });

  it("Should refresh a store that starts using a new file.", async () => {
    const app = await startApp();

    await app.save({
      "text.ts": `export const text = "from a new file";`,
      "Store.ts": `
        import { injectable } from "inversiland";
        import { text } from "./text";
        @injectable()
        export class Store { show() { return text; } }
      `,
    });
    expectRefreshed(app, "from a new file");
  });

  it("Should reload the app when the edited file is index.ts, as Metro does.", async () => {
    const app = await startApp();

    await app.edit("index.ts", "registerRoot", "/* edited */ registerRoot");
    expectReloaded(app, "v1");
  });
});

describe("React Native: how a screen gets its store", () => {
  it("Should refresh a store provided through a context.", async () => {
    const app = await startApp({
      "StoreContext.ts": `
        import { createContext } from "react";
        import type { Store } from "./Store";
        export const StoreContext = createContext<Store | null>(null);
      `,
      "StoreProvider.tsx": `
        import { container } from "./FeatureModule";
        import { Store } from "./Store";
        import { StoreContext } from "./StoreContext";
        export const StoreProvider = ({ children }) => (
          <StoreContext.Provider value={container.get(Store)}>{children}</StoreContext.Provider>
        );
      `,
      "Screen.tsx": screen(
        "useContext(StoreContext).show()",
        `import { useContext } from "react"; import { StoreContext } from "./StoreContext";`
      ),
      "App.tsx": `
        import Screen from "./Screen";
        import { StoreProvider } from "./StoreProvider";
        export default function Root() {
          return <StoreProvider><Screen /></StoreProvider>;
        }
      `,
    });

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2");
  });

  it("Should refresh a store kept in useMemo.", async () => {
    const app = await startApp({
      "App.tsx": screen("useMemo(() => container.get(Store), []).show()"),
    });

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2");
  });

  it("Should refresh a store obtained inline from the module.", async () => {
    const app = await startApp({
      "App.tsx": screen(
        "getModuleContainer(FeatureModule).get(Store).show()",
        `
          import { getModuleContainer } from "inversiland";
          import { FeatureModule } from "./FeatureModule";
          import { Store } from "./Store";
        `
      ),
    });

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v2");
  });

  // React keeps the state of a component on purpose, so this is a known limit.
  it("Should keep showing the old store if it is in useState.", async () => {
    const app = await startApp({
      "App.tsx": screen("useState(() => container.get(Store))[0].show()"),
    });

    await app.edit("Store.ts", "v1", "v2");
    expectRefreshed(app, "v1");
  });
});
