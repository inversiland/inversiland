import isSameValue from "../../src/hotReload/isSameValue";

describe("isSameValue", () => {
  const shared = () => 1;

  it.each([
    [1, 1],
    [NaN, NaN],
    ["a", "a"],
    [null, null],
    [
      { a: [1, { b: 2 }], shared },
      { a: [1, { b: 2 }], shared },
    ],
  ])("Should find %p and %p the same.", (a, b) => {
    expect(isSameValue(a, b)).toBe(true);
  });

  it.each([
    [1, 2],
    [null, {}],
    [[], {}],
    [{ a: 1 }, { a: 1, b: 2 }],
    [{ a: undefined }, { b: undefined }],
    [{ a: () => 1 }, { a: () => 1 }],
    [new Date(0), new Date(0)],
    [new Map(), new Map()],
  ])("Should find %p and %p different.", (a, b) => {
    expect(isSameValue(a, b)).toBe(false);
  });
});
