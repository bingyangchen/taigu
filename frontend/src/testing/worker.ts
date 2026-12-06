import { vi } from "vitest";

/**
 * Stands in for `Worker`, which jsdom lacks: every message the page posts is answered,
 * on the next microtask, with what `makeReply` returns for it.
 */
export function stubWorker(makeReply: (message: unknown) => unknown): void {
  vi.stubGlobal(
    "Worker",
    class {
      public onmessage: ((event: { data: unknown }) => void) | null = null;
      public postMessage(message: unknown): void {
        queueMicrotask(() => this.onmessage?.({ data: makeReply(message) }));
      }
      public terminate(): void {}
    },
  );
}
