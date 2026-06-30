// Minimal type shim for `bun:test` so `tsc --noEmit` resolves it (the package is
// run with `bun test`; this only satisfies the type checker). Mirrors the
// approach in packages/local-db/src/bun-test.d.ts, extended to the matchers used.
declare module 'bun:test' {
  type Fn = () => unknown | Promise<unknown>;
  export const describe: (name: string, fn: () => void) => void;
  export const it: (name: string, fn: Fn) => void;
  export const test: (name: string, fn: Fn) => void;
  export const beforeAll: (fn: Fn) => void;
  export const afterAll: (fn: Fn) => void;
  export const beforeEach: (fn: Fn) => void;
  export const afterEach: (fn: Fn) => void;
  interface Matchers<R> {
    toBe(expected: unknown): R;
    toEqual(expected: unknown): R;
    toBeNull(): R;
    toBeUndefined(): R;
    toBeDefined(): R;
    toBeTruthy(): R;
    toBeFalsy(): R;
    toBeInstanceOf(expected: unknown): R;
    toBeGreaterThan(expected: number): R;
    toBeLessThan(expected: number): R;
    toHaveLength(expected: number): R;
    toContain(expected: unknown): R;
    toMatch(expected: string | RegExp): R;
    toMatchObject(expected: unknown): R;
    toThrow(message?: string | RegExp): R;
  }
  interface Expectation extends Matchers<void> {
    not: Matchers<void>;
    resolves: Matchers<Promise<void>>;
    rejects: Matchers<Promise<void>>;
  }
  export function expect<T = unknown>(value: T): Expectation;
}
