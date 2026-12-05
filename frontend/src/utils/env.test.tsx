import { afterEach, expect, test, vi } from "vitest";

import Env from "./env";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("uses the page's own host for the backend in dev, such as the URL make tunnel opens", () => {
  vi.stubGlobal("location", {
    origin: "https://example.ngrok-free.app",
    hostname: "example.ngrok-free.app",
  });

  expect(Env.backendUrl).toBe("https://example.ngrok-free.app/api/");
});
