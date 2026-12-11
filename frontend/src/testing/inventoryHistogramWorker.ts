import { vi } from "vitest";

import type { ComputedTradeRecordState } from "../types";

type MessageHandler = (event: MessageEvent) => void;

let computePrices: MessageHandler | null = null;

/**
 * The inventory histogram worker's own message handler. Importing the worker sets it
 * as `window.onmessage`, once per test file, so it is kept here and the handler that
 * was there before is put back for `computeTradeRecordState`.
 */
async function getComputePrices(): Promise<MessageHandler> {
  if (computePrices) return computePrices;
  const previousHandler = window.onmessage;
  await import("../workers/histogramChartWorker");
  computePrices = window.onmessage as MessageHandler;
  window.onmessage = previousHandler;
  return computePrices;
}

/**
 * Stands in for `Worker`, which jsdom lacks, in the app: the inventory histogram worker
 * answers each message, on the next microtask, with what its own code posts for it,
 * and the trade records worker with `tradeRecordState`. A page that starts any other
 * worker fails the test.
 */
export async function stubInventoryHistogramWorker(
  tradeRecordState: ComputedTradeRecordState,
): Promise<void> {
  const handleMessage = await getComputePrices();
  vi.stubGlobal(
    "Worker",
    class {
      public onmessage: ((event: { data: unknown }) => void) | null = null;
      private readonly isTradeRecordWorker: boolean;
      public constructor(url: URL) {
        this.isTradeRecordWorker = url.pathname.endsWith("/tradeRecordWorker.ts");
        if (
          !this.isTradeRecordWorker &&
          !url.pathname.endsWith("/histogramChartWorker.ts")
        ) {
          throw new Error(`No stub for the worker ${url.pathname}`);
        }
      }
      public postMessage(message: unknown): void {
        if (this.isTradeRecordWorker) {
          queueMicrotask(() => this.onmessage?.({ data: tradeRecordState }));
          return;
        }
        const postMessage = vi
          .spyOn(window, "postMessage")
          .mockImplementation(() => {});
        handleMessage(new MessageEvent("message", { data: message }));
        const reply: unknown = postMessage.mock.calls[0][0];
        postMessage.mockRestore();
        queueMicrotask(() => this.onmessage?.({ data: reply }));
      }
      public terminate(): void {}
    },
  );
}
