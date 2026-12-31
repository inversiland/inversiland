/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-var-requires */
import preventRefreshBoundary from "../../src/hotReload/preventRefreshBoundary";

const { isLikelyComponentType } = require("react-refresh/runtime");

describe("preventRefreshBoundary", () => {
  const globals = globalThis as any;

  afterEach(() => {
    delete globals.__DEV__;
  });

  it("Should make React Refresh stop taking a class for a component.", () => {
    class Example {}
    globals.__DEV__ = true;
    expect(isLikelyComponentType(Example)).toBe(true);

    preventRefreshBoundary(Example);
    preventRefreshBoundary(Example);
    expect(isLikelyComponentType(Example)).toBe(false);
    expect(Object.keys(Example.prototype)).toEqual([]);
  });

  it.each([undefined, false])(
    "Should not touch the class when __DEV__ is %p.",
    (dev) => {
      class Example {}
      globals.__DEV__ = dev;

      preventRefreshBoundary(Example);
      expect(Object.getOwnPropertyNames(Example.prototype)).toEqual([
        "constructor",
      ]);
    }
  );
});
