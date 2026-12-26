import { beforeEach, expect, test, vi } from "vitest";

import { recordPageExits } from "./testing/pageExit";

/** A worker being installed, whose state the test sets. */
class FakeWorker extends EventTarget {
  public state = "installing";

  public setState(state: string): void {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget {
  public installing: FakeWorker | null = null;

  /** Installs a new worker, as the browser does when it finds one. */
  public install(): FakeWorker {
    this.installing = new FakeWorker();
    this.dispatchEvent(new Event("updatefound"));
    return this.installing;
  }
}

let registration: FakeRegistration;
let container: {
  controller: object | null;
  getRegistration: () => Promise<FakeRegistration | undefined>;
  register: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  // Each test loads the module anew, as each document does.
  vi.resetModules();
  vi.stubEnv("PROD", true);
  registration = new FakeRegistration();
  container = {
    controller: null,
    getRegistration: async () => undefined,
    register: vi.fn(async () => registration),
  };
  vi.stubGlobal(
    "navigator",
    Object.create(navigator, { serviceWorker: { value: container } }),
  );
});

function setInstalled(): void {
  container.controller = {};
  container.getRegistration = async () => registration;
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
}

test("installs the service worker only once the page asks for it", async () => {
  const { registerServiceWorker, updateServiceWorker } = await import(
    "./serviceWorkerRegistration"
  );

  await updateServiceWorker();
  await flush();
  expect(container.register).not.toHaveBeenCalled();

  registerServiceWorker();
  registerServiceWorker();
  await flush();
  expect(container.register.mock.calls).toEqual([["/service-worker.js"]]);
});

test("finds the update of an installed service worker at startup", async () => {
  setInstalled();
  const { updateServiceWorker } = await import("./serviceWorkerRegistration");

  await updateServiceWorker();
  await flush();

  expect(container.register).toHaveBeenCalledTimes(1);
});

test("starts without a service worker when the browser refuses access to it", async () => {
  const reportedError = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new DOMException("Access is denied", "SecurityError");
  container.getRegistration = () => Promise.reject(error);
  const { updateServiceWorker } = await import("./serviceWorkerRegistration");

  await expect(updateServiceWorker()).resolves.toBeUndefined();
  expect(reportedError).toHaveBeenCalledWith(expect.any(String), error);
});

test("waits until the page has loaded", async () => {
  const readyState = vi.spyOn(document, "readyState", "get");
  readyState.mockReturnValue("interactive");
  const { registerServiceWorker } = await import("./serviceWorkerRegistration");

  registerServiceWorker();
  await flush();
  expect(container.register).not.toHaveBeenCalled();

  window.dispatchEvent(new Event("load"));
  await flush();
  expect(container.register).toHaveBeenCalledTimes(1);
});

test("opens the dashboard in the new version once an update is active", async () => {
  setInstalled();
  const pageExits = recordPageExits();
  const { updateServiceWorker } = await import("./serviceWorkerRegistration");
  await updateServiceWorker();
  await flush();
  window.history.replaceState(null, "", "/records");

  const worker = registration.install();
  worker.setState("installed");
  expect(pageExits).toEqual([]);

  worker.setState("activated");
  expect(pageExits).toEqual([new URL("/", window.location.origin).href]);
});

test("stays on the page when the browser's first service worker is active", async () => {
  const pageExits = recordPageExits();
  const { registerServiceWorker } = await import("./serviceWorkerRegistration");
  registerServiceWorker();
  await flush();

  const worker = registration.install();

  // The worker takes over the page before it reports that it is active.
  container.controller = {};
  worker.setState("activated");
  expect(pageExits).toEqual([]);
});
