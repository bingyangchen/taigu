import { afterEach, expect, test, vi } from "vitest";

import Env from "./env";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("uses the page's own host for the backend in dev, such as the URL make tunnel opens", () => {
  vi.stubGlobal("location", { hostname: "tunnel.example.com" });

  expect(Env.backendUrl).toBe("https://tunnel.example.com/api/");
});
