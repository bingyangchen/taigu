import { beforeEach, expect, test, vi } from "vitest";

import {
  registerServiceWorker,
  reloadOnServiceWorkerUpdate,
} from "./serviceWorkerRegistration";
import { recordPageExits } from "./testing/pageExit";

class FakeServiceWorkerContainer extends EventTarget {
  public controller: object | null = null;
  public register = vi.fn(async () => {});

  public changeController(): void {
    this.controller = {};
    this.dispatchEvent(new Event("controllerchange"));
  }
}

let container: FakeServiceWorkerContainer;

beforeEach(() => {
  container = new FakeServiceWorkerContainer();
  vi.stubGlobal(
    "navigator",
    Object.create(navigator, { serviceWorker: { value: container } }),
  );
});

test("installs the service worker in production only", () => {
  registerServiceWorker();
  expect(container.register).not.toHaveBeenCalled();

  vi.stubEnv("PROD", true);
  registerServiceWorker();
  expect(container.register).toHaveBeenCalledWith("/service-worker.js");
});

test("opens the dashboard in the new version when an update takes over", () => {
  container.controller = {};
  const pageExits = recordPageExits();
  reloadOnServiceWorkerUpdate();

  container.changeController();

  expect(pageExits).toEqual(["/"]);
});

test("stays on the page when the browser's first service worker takes over, and reloads for its update", () => {
  const pageExits = recordPageExits();
  reloadOnServiceWorkerUpdate();

  container.changeController();
  expect(pageExits).toEqual([]);

  container.changeController();
  expect(pageExits).toEqual(["/"]);
});
