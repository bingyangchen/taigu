import { beforeEach, describe, expect, test } from "vitest";

import type { TradeRecord } from "../types";
import { computeTradeRecordState, runAppWorker, stubWorker } from "./worker";

const TRADE_RECORDS: TradeRecord[] = [
  {
    id: 1,
    sid: "2330",
    company_name: "台積電",
    deal_time: "2026-01-02",
    deal_price: 600,
    deal_quantity: 2,
    handling_fee: 0,
  },
  {
    id: 2,
    sid: "2330",
    company_name: "台積電",
    deal_time: "2026-01-05",
    deal_price: 610,
    deal_quantity: 1,
    handling_fee: 0,
  },
];

const TRADE_RECORD_WORKER_URL = new URL(
  "../workers/tradeRecordWorker.ts",
  import.meta.url,
);
const HISTOGRAM_WORKER_URL = new URL(
  "../workers/histogramChartWorker.ts",
  import.meta.url,
);

/** What the worker at `url` answers to `message`, as the page receives it. */
function askWorker(url: URL, message: unknown): Promise<unknown> {
  const worker = new Worker(url, { type: "module" });
  return new Promise((resolve) => {
    worker.onmessage = (event) => resolve(event.data);
    worker.postMessage(message);
  });
}

// A page that starts both workers, such as a stock's details page, must get each
// worker's own answer, or the histogram draws the trade record state.
test("each worker the page starts runs the app's own code by default", async () => {
  expect(await askWorker(HISTOGRAM_WORKER_URL, TRADE_RECORDS)).toEqual([600, 600, 610]);
  expect(await askWorker(TRADE_RECORD_WORKER_URL, TRADE_RECORDS)).toEqual(
    await computeTradeRecordState(TRADE_RECORDS),
  );
});

test("a worker named in the stub answers as stubbed, and the others run the app's", async () => {
  stubWorker({ histogramChartWorker: () => [1] });

  expect(await askWorker(HISTOGRAM_WORKER_URL, TRADE_RECORDS)).toEqual([1]);
  expect(await askWorker(TRADE_RECORD_WORKER_URL, [])).toEqual(
    await runAppWorker("tradeRecordWorker", []),
  );
});

test("a function answers for every worker", async () => {
  stubWorker((message) => ({ echoed: message }));

  expect(await askWorker(HISTOGRAM_WORKER_URL, "a")).toEqual({ echoed: "a" });
  expect(await askWorker(TRADE_RECORD_WORKER_URL, "b")).toEqual({ echoed: "b" });
});

// The stub of the test above must not answer this test's workers.
test("a test's stub is undone when the test ends", async () => {
  expect(await askWorker(HISTOGRAM_WORKER_URL, TRADE_RECORDS)).toEqual([600, 600, 610]);
});

describe("a stub set in beforeEach", () => {
  beforeEach(() => {
    stubWorker(() => "stubbed");
  });

  test("answers the test's workers", async () => {
    expect(await askWorker(HISTOGRAM_WORKER_URL, TRADE_RECORDS)).toBe("stubbed");
  });
});

// A stub set in `beforeEach` must end with its test, not stay for the whole file.
test("a beforeEach stub is undone when its test ends", async () => {
  expect(await askWorker(HISTOGRAM_WORKER_URL, TRADE_RECORDS)).toEqual([600, 600, 610]);
});
