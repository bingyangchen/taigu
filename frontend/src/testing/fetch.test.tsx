import { expect, test } from "vitest";

import Env from "../utils/env";
import { stubFetch } from "./fetch";

// A test of what the page does while the backend is down must not have to replace
// every rule with a network error, and then set every rule again.
test("an unreachable backend fails every request until it is back", async () => {
  const backend = stubFetch();
  backend.on("get", "favorites", { body: { data: [] } });
  const url = `${Env.backendUrl}favorites`;

  backend.setReachable(false);
  await expect(fetch(url)).rejects.toThrow(new TypeError("Failed to fetch"));
  await expect(fetch(`${Env.backendUrl}not-answered`)).rejects.toThrow(
    new TypeError("Failed to fetch"),
  );
  expect(backend.requests.map((request) => request.path)).toEqual([
    "favorites",
    "not-answered",
  ]);

  backend.setReachable(true);
  expect(await (await fetch(url)).json()).toEqual({ data: [] });
});

// A test that answers only some requests to an endpoint, such as the quotes of some
// stocks, leaves the rest to the rules it set earlier or to the fallback.
test("a function that returns nothing leaves the request to the next rule", async () => {
  const backend = stubFetch(() => ({ body: "fallback" }));
  backend.on("get", "market/current-stock-info", () => ({ body: "path" }));
  backend.on("get", "market/current-stock-info?sids=2330", (request) =>
    request.query.get("fresh") === "1" ? { body: "2330" } : undefined,
  );
  backend.on("get", "favorites", () => undefined);
  const read = async (endpoint: string) =>
    (await fetch(`${Env.backendUrl}${endpoint}`)).json();

  expect(await read("market/current-stock-info?sids=2330&fresh=1")).toBe("2330");
  expect(await read("market/current-stock-info?sids=2330")).toBe("path");
  expect(await read("favorites")).toBe("fallback");
});

// Declined by every rule and with no fallback, the request is unanswered. The body
// ignores the rejected request, so only the stub's report of unanswered requests
// at the end of the test can fail it.
test.fails("a request that every rule declines is unanswered", async () => {
  const backend = stubFetch();
  backend.on("get", "favorites", () => undefined);

  await fetch(`${Env.backendUrl}favorites`).catch(() => undefined);
});
