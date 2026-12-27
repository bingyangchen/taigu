import { expect, test, vi } from "vitest";

import { registerServiceWorker } from "./serviceWorkerRegistration";
import { stubServiceWorker } from "./testing/serviceWorkerContainer";

test("installs the service worker in production only", () => {
  const { register } = stubServiceWorker({ isControlled: false });
  registerServiceWorker();
  expect(register).not.toHaveBeenCalled();

  vi.stubEnv("PROD", true);
  registerServiceWorker();
  expect(register).toHaveBeenCalledWith("/service-worker.js");
});
