import { vi } from "vitest";

import type { ComputedTradeRecordState, TradeRecord } from "../types";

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

/**
 * What the trade records worker posts for `tradeRecords`, computed by the worker's own
 * code on the page, since jsdom has no Worker. Like LocalDatabase, it hands the worker
 * the records newest first, and within a day, the last added first.
 */
export async function computeTradeRecordState(
  tradeRecords: TradeRecord[],
): Promise<ComputedTradeRecordState> {
  await import("../workers/tradeRecordWorker");
  const postMessage = vi.spyOn(window, "postMessage").mockImplementation(() => {});
  const newestFirst = [...tradeRecords].sort(
    (a, b) => b.deal_time.localeCompare(a.deal_time) || b.id - a.id,
  );
  window.onmessage?.(new MessageEvent("message", { data: newestFirst }));
  const state = postMessage.mock.calls[0][0] as ComputedTradeRecordState;
  postMessage.mockRestore();
  return state;
}
