/// <reference types="vitest/jsdom" />
/* global jsdom -- the jsdom instance that Vitest's jsdom environment exposes */
import { beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";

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
  public unregister = vi.fn(async () => true);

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

/** Opens the local site, whose server answers the worker's URL with `contentType`. */
function openLocalSite(contentType: string): void {
  const { href } = window.location;
  jsdom.reconfigure({ url: "https://local.taigu.tw/records" });
  onTestFinished(() => jsdom.reconfigure({ url: href }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { headers: { "Content-Type": contentType } })),
  );
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
}

test("installs the service worker only once the page asks for it", async () => {
  const { registerServiceWorker, followServiceWorkerUpdates } = await import(
    "./serviceWorkerRegistration"
  );

  await followServiceWorkerUpdates();
  await flush();
  expect(container.register).not.toHaveBeenCalled();

  registerServiceWorker();
  registerServiceWorker();
  await flush();
  expect(container.register.mock.calls).toEqual([["/service-worker.js"]]);
});

test("starts without a service worker when the browser refuses access to it", async () => {
  const reportedError = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new DOMException("Access is denied", "SecurityError");
  container.getRegistration = () => Promise.reject(error);
  const { followServiceWorkerUpdates } = await import("./serviceWorkerRegistration");

  await expect(followServiceWorkerUpdates()).resolves.toBeUndefined();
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
  const { followServiceWorkerUpdates } = await import("./serviceWorkerRegistration");
  await followServiceWorkerUpdates();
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

describe("on the local site", () => {
  test("removes the service worker of an old production build once the dev server is back", async () => {
    setInstalled();
    openLocalSite("text/html");
    const pageExits = recordPageExits();
    const { followServiceWorkerUpdates } = await import("./serviceWorkerRegistration");

    await followServiceWorkerUpdates();
    await flush();

    expect(registration.unregister).toHaveBeenCalledTimes(1);
    expect(pageExits).toEqual(["https://local.taigu.tw/records"]);
    expect(container.register).not.toHaveBeenCalled();
  });

  test("installs nothing when the server has no service worker", async () => {
    openLocalSite("text/html");
    const pageExits = recordPageExits();
    const { registerServiceWorker } = await import("./serviceWorkerRegistration");

    registerServiceWorker();
    await flush();

    expect(container.register).not.toHaveBeenCalled();
    expect(pageExits).toEqual([]);
  });

  test("installs the service worker of a production build", async () => {
    openLocalSite("text/javascript");
    const { registerServiceWorker } = await import("./serviceWorkerRegistration");

    registerServiceWorker();
    await flush();

    expect(container.register).toHaveBeenCalledTimes(1);
  });
});
