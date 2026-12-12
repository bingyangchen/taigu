import { beforeEach, expect, test } from "vitest";

import {
  runServiceWorker,
  type ServiceWorkerStandIn,
} from "./testing/serviceWorkerScope";
import { API_CACHE_FALLBACK_HEADER } from "./utils/cache";

const MARKET_INDEX_URL = `${window.location.origin}/api/market/market-index`;
const QUOTES = { date: "2026-11-24", tse: { 0: 23000 }, otc: { 0: 250 } };

let worker: ServiceWorkerStandIn;

beforeEach(async () => {
  worker = await runServiceWorker();
});

test("[MKT-R13.7] answers a failed market index request with the last quotes, marked as from the cache", async () => {
  const first = worker.requestFromPage(MARKET_INDEX_URL);
  await worker.answerNetwork(Response.json(QUOTES));
  const fromNetwork = await first.response;
  expect(fromNetwork?.headers.get(API_CACHE_FALLBACK_HEADER)).toBeNull();
  expect(await fromNetwork?.json()).toEqual(QUOTES);
  await worker.settle(first);

  const retry = worker.requestFromPage(MARKET_INDEX_URL);
  await worker.answerNetwork("network-error");
  const fromCache = await retry.response;

  expect(fromCache?.headers.get(API_CACHE_FALLBACK_HEADER)).toBe("1");
  expect(await fromCache?.json()).toEqual(QUOTES);
});
