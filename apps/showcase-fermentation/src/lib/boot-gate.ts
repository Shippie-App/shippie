/**
 * Boot gate — protects sensitive local-first data through the vault boot.
 *
 * Two independent permissions, because they answer different questions:
 *
 *  - `canRender`  — may the UI paint? Granted as soon as EITHER the backup init
 *    settles OR a fallback timeout elapses, so a slow / hanging network-touching
 *    `init()` can never trap the user on a loading screen.
 *
 *  - `canPersist` — may we write state to localStorage? Granted ONLY once init
 *    has truly settled (resolve or reject), never on the timeout path. This is
 *    the invariant that prevents the silent restore-loss bug: an initial empty
 *    state is never written back before an auto-restore has had its chance, even
 *    when the UI has already been revealed by the timeout.
 *
 * Pure and synchronous so both invariants are unit-testable without a clock.
 */
export interface BootGate {
  readonly canRender: boolean;
  readonly canPersist: boolean;
  /** Fallback timeout elapsed: reveal the UI, but do NOT enable persistence. */
  onTimeout(): void;
  /** Backup init settled (resolved or rejected): reveal UI AND enable persistence. */
  onSettled(): void;
}

/**
 * @param notify called whenever a permission changes (wire to a React state
 *   setter so the component re-renders / re-runs its persistence effect).
 */
export function makeBootGate(notify: () => void): BootGate {
  let render = false;
  let persist = false;
  const gate: BootGate = {
    get canRender() { return render; },
    get canPersist() { return persist; },
    onTimeout() {
      if (render) return;
      render = true;
      notify();
    },
    onSettled() {
      if (render && persist) return;
      render = true;
      persist = true;
      notify();
    },
  };
  return gate;
}
