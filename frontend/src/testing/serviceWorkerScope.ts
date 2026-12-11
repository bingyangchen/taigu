import { expect, type Mock, onTestFinished, vi } from "vitest";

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
  private readonly entries = new Map<string, Response>();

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
  private readonly caches = new Map<string, FakeCache>();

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

/** The Cache API a test reads and seeds the worker's caches through. */
export interface StandInCache {
  match: (request: Request | string) => Promise<Response | undefined>;
  put: (request: Request | string, response: Response) => Promise<void>;
}

/** The Cache Storage API a test reads and seeds the worker's caches through. */
export interface StandInCacheStorage {
  has: (name: string) => Promise<boolean>;
  open: (name: string) => Promise<StandInCache>;
  keys: () => Promise<string[]>;
  match: (
    request: Request | string,
    options?: { cacheName?: string },
  ) => Promise<Response | undefined>;
}

/** A tab the worker controls, as `clients.matchAll` returns it. */
export interface WorkerClient {
  id: string;
  navigate?: (url: string) => unknown;
}

export interface ServiceWorkerStandIn {
  /** The worker's Cache Storage, in memory. */
  cacheStorage: StandInCacheStorage;
  /** A page's GET request to `url`, which the worker answers. */
  requestFromPage: (url: string) => FakeFetchEvent;
  /**
   * A page's `postMessage` to the worker with `data`, from the tab `source`, with
   * one reply port.
   */
  messageFromPage: (
    data: unknown,
    source?: WorkerClient,
  ) => { event: FakeExtendableEvent; port: { postMessage: Mock } };
  /** The worker taking over from an older one. */
  activate: () => FakeExtendableEvent;
  /** Sets the tabs `clients.matchAll` returns; none by default. */
  setClients: (clients: WorkerClient[]) => void;
  /**
   * Answers the request the worker sent to the network once it has sent it, with
   * `response`, or fails it as `fetch` does without a network.
   */
  answerNetwork: (response: Response | "network-error") => Promise<void>;
  /** Waits until everything the event asked the worker to finish has finished. */
  settle: (event: FakeExtendableEvent) => Promise<void>;
}

/**
 * Runs the app's service worker module as the build ships it: the real
 * `service-worker.ts` and the real Workbox, on a stand-in for the worker's global
 * scope with an in-memory Cache Storage, tabs the test sets, and a network that the
 * test answers. jsdom has neither a service worker scope nor Cache Storage.
 *
 * Call it in a test or `beforeEach`. Every global it stands in (`self`, `caches`,
 * `fetch`, the event classes, `NODE_ENV`) is undone before the next test starts, and
 * `console.log` is restored when the test ends. It loads the app's modules anew
 * (`vi.resetModules`), so keep its tests in a file of their own.
 */
export async function runServiceWorker(): Promise<ServiceWorkerStandIn> {
  // The build compiles Workbox for production, which leaves out its dev checks.
  vi.stubEnv("NODE_ENV", "production");
  const cacheStorage = new FakeCacheStorage();
  let clients: WorkerClient[] = [];
  const scope = Object.assign(new EventTarget(), {
    // The build replaces this with the files it precaches.
    __WB_MANIFEST: [{ url: "/index.html", revision: "1" }],
    location: new URL("/service-worker.js", window.location.origin),
    caches: cacheStorage,
    clients: { matchAll: async () => clients, claim: async () => {} },
    skipWaiting: async () => {},
  });
  vi.stubGlobal("self", scope);
  vi.stubGlobal("caches", cacheStorage);
  vi.stubGlobal("ExtendableEvent", FakeExtendableEvent);
  vi.stubGlobal("FetchEvent", FakeFetchEvent);
  let waitingFetch: {
    resolve: (response: Response) => void;
    reject: (error: Error) => void;
  } | null = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>(
          (resolve, reject) => (waitingFetch = { resolve, reject }),
        ),
    ),
  );
  // The worker logs its version when it loads; Workbox, built for production, logs
  // nothing.
  const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
  onTestFinished(() => consoleLog.mockRestore());
  vi.resetModules();
  await import("../service-worker");

  const dispatch = <Event extends FakeExtendableEvent>(event: Event): Event => {
    scope.dispatchEvent(event);
    return event;
  };
  return {
    cacheStorage,
    requestFromPage: (url) => dispatch(new FakeFetchEvent(new Request(url))),
    messageFromPage: (data, source = { id: "page" }) => {
      const port = { postMessage: vi.fn() };
      return { event: dispatch(new FakeMessageEvent(data, source, [port])), port };
    },
    activate: () => dispatch(new FakeExtendableEvent("activate")),
    setClients: (newClients) => {
      clients = newClients;
    },
    answerNetwork: async (response) => {
      await vi.waitFor(() => expect(waitingFetch).not.toBeNull());
      if (response === "network-error")
        waitingFetch?.reject(new TypeError("Failed to fetch"));
      else waitingFetch?.resolve(response);
      waitingFetch = null;
    },
    settle: async (event) => {
      for (let done = -1; done !== event.pending.length; ) {
        done = event.pending.length;
        await Promise.allSettled(event.pending);
      }
    },
  };
}
