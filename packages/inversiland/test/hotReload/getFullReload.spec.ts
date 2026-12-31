/* eslint-disable @typescript-eslint/no-explicit-any */
import getFullReload from "../../src/hotReload/getFullReload";

describe("getFullReload", () => {
  const globals = globalThis as any;

  afterEach(() => {
    delete globals.__ReactRefresh;
    delete globals.app__ReactRefresh;
    delete globals.__METRO_GLOBAL_PREFIX__;
    delete globals.location;
  });

  it("Should return undefined when the app can't be restarted.", () => {
    expect(getFullReload()).toBeUndefined();
  });

  it("Should use React Native's full refresh.", () => {
    const performFullRefresh = jest.fn();
    globals.__ReactRefresh = { performFullRefresh };

    getFullReload()?.("reason");
    expect(performFullRefresh).toHaveBeenCalledWith("Inversiland - reason");
  });

  it("Should respect Metro's global prefix.", () => {
    const performFullRefresh = jest.fn();
    globals.__METRO_GLOBAL_PREFIX__ = "app";
    globals.app__ReactRefresh = { performFullRefresh };

    getFullReload()?.("reason");
    expect(performFullRefresh).toHaveBeenCalledTimes(1);
  });

  it("Should reload the page in a browser.", () => {
    const reload = jest.fn();
    globals.location = { reload };

    getFullReload()?.("reason");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
