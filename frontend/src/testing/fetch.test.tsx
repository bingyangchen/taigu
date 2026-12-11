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
