// Parts of the window that Firefox's script builds differently with Nova:
// other elements, in another order. A stylesheet cannot change that, and
// Proton's rules do not fit Nova's elements, so the restore leaves these
// parts and everything inside them as Nova has them. Each is on the list of
// what cannot be restored.

/** Selectors for the roots of those parts. */
export const BUILT_DIFFERENTLY: readonly string[] = [
  // The list of results under the URL bar. With Proton's rules on Nova's
  // rows, each row breaks into three lines and the list fills the window
  // (observed on 161.0, Linux).
  ".urlbarView",
];
