import type { FetchStub } from "./fetch";
import { computeTradeRecordState, stubWorker } from "./worker";

/**
 * Answers what the pages under `Main` load, such as the dashboard, as the backend does
 * for an account that has no records, plans, favorites or discounts yet, on a day
 * without quotes. The login itself is `stubLoginState`'s.
 */
export async function stubEmptyAccountData(backend: FetchStub): Promise<void> {
  backend.on("get", "market/market-index", { body: { tse: {}, otc: {}, date: null } });
  backend.on("get", "market/current-stock-info", { body: {} });
  for (const endpoint of [
    "cash-dividends",
    "favorites",
    "trade-plans",
    "handling-fee/discount",
  ]) {
    backend.on("get", endpoint, { body: { data: [] } });
  }
  backend.on("get", "trade-records", {
    body: { last_revision: 0, updates: [], deletes: [], is_full_snapshot: true },
  });
  const tradeRecordState = await computeTradeRecordState([]);
  stubWorker(() => tradeRecordState);
}
