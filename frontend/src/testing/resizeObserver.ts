import { vi } from "vitest";

/** Stands in for ResizeObserver, which jsdom lacks; `vi.unstubAllGlobals()` undoes it. */
export function stubResizeObserver(): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
}
