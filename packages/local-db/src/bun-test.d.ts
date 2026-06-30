declare module 'bun:test' {
  type Fn = () => unknown | Promise<unknown>;
  export const describe: (name: string, fn: () => void) => void;
  export const test: (name: string, fn: Fn) => void;
  interface Matchers<R> {
    toBe: (expected: unknown) => R;
    toEqual: (expected: unknown) => R;
    toBeInstanceOf: (expected: unknown) => R;
    toBeGreaterThan: (expected: number) => R;
    toBeLessThan: (expected: number) => R;
    toBeTruthy: () => R;
    toBeFalsy: () => R;
    toContain: (expected: unknown) => R;
    toMatchObject: (expected: unknown) => R;
    toThrow: (message?: string | RegExp) => R;
  }
  interface Expectation extends Matchers<void> {
    not: Matchers<void>;
    resolves: Matchers<Promise<void>>;
    rejects: Matchers<Promise<void>>;
  }
  export function expect<T = unknown>(value: T): Expectation;
}
