// Function source can't be used to detect classes: Hermes prints "function Foo() { [bytecode] }" and transpilers
// turn classes into functions. Arrow functions are the ones without a prototype.
const isValidProvide = (data: unknown): boolean => {
  return (
    typeof data === "string" ||
    typeof data === "symbol" ||
    (typeof data === "function" && data.prototype !== undefined)
  );
};

export default isValidProvide;
