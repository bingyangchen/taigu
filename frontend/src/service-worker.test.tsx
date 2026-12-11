// Runs the app's service worker module as the build ships it: the real module and the
// real Workbox, on a stand-in for the worker's global scope with an in-memory Cache
// Storage and a stubbed network. jsdom has neither a service worker scope nor Cache
// Storage, and a real browser could not hold a response back on cue.
import { beforeEach, expect, test, vi } from "vitest";

import { API_CACHE_NAME, LEGACY_API_CACHE_NAMES } from "./utils/cache";

class FakeExtendableEvent extends Event {
  public readonly pending: Promise<unknown>[] = [];

  public waitUntil(promise: Promise<unknown>): void {
    this.pending.push(promise);
  }
}

class FakeFetchEvent extends FakeExtendableEvent {
  public response: Promise<Response> | null = null;

  public constructor(public readonly request: Request) {
    super("fetch");
  }

  public respondWith(response: Promise<Response> | Response): void {
    this.response = Promise.resolve(response);
  }
}

class FakeMessageEvent extends FakeExtendableEvent {
  public constructor(
    public readonly data: unknown,
    public readonly source: { id: string },
    public readonly ports: { postMessage: (message: unknown) => void }[],
  ) {
    super("message");
  }
}

const urlOf = (request: Request | string): string =>
  request instanceof Request ? request.url : String(request);

class FakeCache {
  public readonly entries = new Map<string, Response>();

  public async match(request: Request | string): Promise<Response | undefined> {
    return this.entries.get(urlOf(request))?.clone();
  }

  public async put(request: Request | string, response: Response): Promise<void> {
    this.entries.set(urlOf(request), response);
  }

  public async delete(request: Request | string): Promise<boolean> {
    return this.entries.delete(urlOf(request));
  }

  public async keys(): Promise<Request[]> {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
}

class FakeCacheStorage {
  public readonly caches = new Map<string, FakeCache>();

  public async open(name: string): Promise<FakeCache> {
    if (!this.caches.has(name)) this.caches.set(name, new FakeCache());
    return this.caches.get(name) as FakeCache;
  }

  public async has(name: string): Promise<boolean> {
    return this.caches.has(name);
  }

  public async delete(name: string): Promise<boolean> {
    return this.caches.delete(name);
  }

  public async keys(): Promise<string[]> {
    return [...this.caches.keys()];
  }

  public async match(
    request: Request | string,
    { cacheName }: { cacheName?: string } = {},
  ): Promise<Response | undefined> {
    const names = cacheName === undefined ? [...this.caches.keys()] : [cacheName];
    for (const name of names) {
      const response = await this.caches.get(name)?.match(request);
      if (response) return response;
    }
    return undefined;
  }
}

const API_URL = `${window.location.origin}/api/cash-dividends`;

let cacheStorage: FakeCacheStorage;
let workerScope: EventTarget & { clients: { matchAll: () => Promise<unknown[]> } };
let waitingFetch: {
  resolve: (response: Response) => void;
  reject: (error: Error) => void;
} | null;

beforeEach(async () => {
  // The build compiles Workbox for production, which leaves out its dev checks.
  vi.stubEnv("NODE_ENV", "production");
  cacheStorage = new FakeCacheStorage();
  workerScope = Object.assign(new EventTarget(), {
    // The build replaces this with the files it precaches.
    __WB_MANIFEST: [{ url: "/index.html", revision: "1" }],
    location: new URL("/service-worker.js", window.location.origin),
    caches: cacheStorage,
    clients: { matchAll: async (): Promise<unknown[]> => [], claim: async () => {} },
    skipWaiting: async () => {},
  });
  vi.stubGlobal("self", workerScope);
  vi.stubGlobal("caches", cacheStorage);
  vi.stubGlobal("ExtendableEvent", FakeExtendableEvent);
  vi.stubGlobal("FetchEvent", FakeFetchEvent);
  waitingFetch = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>(
          (resolve, reject) => (waitingFetch = { resolve, reject }),
        ),
    ),
  );
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.resetModules();
  await import("./service-worker");
});

/**
 * Answers the request the worker sent to the network once it has sent it, with
 * `response`, or fails it as `fetch` does without a network.
 */
async function answerNetwork(response: Response | "network-error"): Promise<void> {
  await vi.waitFor(() => expect(waitingFetch).not.toBeNull());
  if (response === "network-error")
    waitingFetch?.reject(new TypeError("Failed to fetch"));
  else waitingFetch?.resolve(response);
  waitingFetch = null;
}

/** Waits until everything the event asked the worker to finish has finished. */
async function settle(event: FakeExtendableEvent): Promise<void> {
  for (let done = -1; done !== event.pending.length; ) {
    done = event.pending.length;
    await Promise.allSettled(event.pending);
  }
}

/** A page's request to the backend, which the worker answers. */
function requestFromPage(url = API_URL): FakeFetchEvent {
  const event = new FakeFetchEvent(new Request(url));
  workerScope.dispatchEvent(event);
  return event;
}

/** The page's message that its account data is being cleared, with the reply port. */
function clearAccountData(source = { id: "page" }): { postMessage: () => void } {
  const port = { postMessage: vi.fn() };
  const event = new FakeMessageEvent({ type: "CLEAR_ACCOUNT_DATA" }, source, [port]);
  workerScope.dispatchEvent(event);
  pendingMessage = event;
  return port;
}
let pendingMessage: FakeMessageEvent;

test("keeps an API response so it can answer when the network fails", async () => {
  const request = requestFromPage();
  await answerNetwork(Response.json({ data: "account A" }));
  expect(await (await request.response)?.json()).toEqual({ data: "account A" });
  await settle(request);

  expect(cacheStorage.caches.get(API_CACHE_NAME)?.entries.has(API_URL)).toBe(true);

  const retry = requestFromPage();
  await answerNetwork("network-error");
  expect(await (await retry.response)?.json()).toEqual({ data: "account A" });
});

test("[ACCT-R17.1, ACCT-R17.2] keeps no API response that arrives after the account data is cleared", async () => {
  const request = requestFromPage();

  clearAccountData();
  await settle(pendingMessage);
  await answerNetwork(Response.json({ data: "account A" }));
  await request.response;
  await settle(request);

  expect(cacheStorage.caches.get(API_CACHE_NAME)?.entries.has(API_URL) ?? false).toBe(
    false,
  );
});

test("[ACCT-R17.1, ACCT-R17.2] clears the API cache and sends the other tabs to the login page", async () => {
  const pageOfLogout = { id: "page", navigate: vi.fn() };
  const otherTab = { id: "other", navigate: vi.fn() };
  workerScope.clients.matchAll = async () => [pageOfLogout, otherTab];
  const request = requestFromPage();
  await answerNetwork(Response.json({ data: "account A" }));
  await settle(request);

  const port = clearAccountData(pageOfLogout);
  await settle(pendingMessage);

  expect(otherTab.navigate).toHaveBeenCalledWith("/login");
  expect(pageOfLogout.navigate).not.toHaveBeenCalled();
  expect(await cacheStorage.has(API_CACHE_NAME)).toBe(false);
  expect(port.postMessage).toHaveBeenCalledWith("cleared");
});

test("[ACCT-R17.1] deletes older workers' API caches when it takes over, and never reads them", async () => {
  for (const name of LEGACY_API_CACHE_NAMES) {
    // An older worker wrote this after the account data was cleared.
    await (await cacheStorage.open(name)).put(API_URL, Response.json({ data: "A" }));
  }
  const request = requestFromPage();
  await answerNetwork("network-error");
  await expect(request.response).rejects.toThrow();
  await settle(request);

  const activation = new FakeExtendableEvent("activate");
  workerScope.dispatchEvent(activation);
  await settle(activation);

  for (const name of LEGACY_API_CACHE_NAMES) {
    expect(await cacheStorage.has(name)).toBe(false);
  }
});
