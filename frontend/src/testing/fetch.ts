import { onTestFinished } from "vitest";

/** A request the page sent to the backend, as a test reads it. */
export interface RecordedRequest {
  /** Lowercase, as `Api.sendRequest` takes it: `"get"`, `"post"`. */
  method: string;

  /** The endpoint below `/api/`, without the query, as `Api.sendRequest` takes it. */
  path: string;
  query: URLSearchParams;

  /**
   * A JSON body parsed, a form body (`URLSearchParams`) as a plain object, and
   * `undefined` for a request without a body.
   */
  body: unknown;
}

/**
 * What the backend answers: a status (200 by default) with a JSON body, or
 * `"network-error"`, which rejects the request the way `fetch` does when the backend
 * cannot be reached.
 */
export type StubbedResponse =
  | { status?: number; body?: unknown; headers?: Record<string, string> }
  | "network-error";

/** A response, or a function that makes one per request; a pending promise holds it. */
export type Responder =
  | StubbedResponse
  | ((request: RecordedRequest) => StubbedResponse | Promise<StubbedResponse>);

export interface FetchStub {
  /** Answers `method path` with `responder`, replacing what an earlier call set. */
  on: (method: string, path: string, responder: Responder) => void;

  /** Every request sent since the stub started, in order. */
  requests: RecordedRequest[];

  /** The requests sent to `method path`, in order. */
  requestsTo: (method: string, path: string) => RecordedRequest[];
}

function parseBody(body: BodyInit | null | undefined): unknown {
  if (body === null || body === undefined) return undefined;
  if (body instanceof URLSearchParams) return Object.fromEntries(body);
  if (typeof body === "string") return JSON.parse(body);
  throw new Error(`The fetch stub cannot read a ${body.constructor.name} body`);
}

function makeResponse(response: Exclude<StubbedResponse, "network-error">): Response {
  return new Response(
    response.body === undefined ? null : JSON.stringify(response.body),
    {
      status: response.status ?? 200,
      headers: { "Content-Type": "application/json", ...response.headers },
    },
  );
}

/**
 * Stands in for the backend behind `fetch` until the current test ends, so the page
 * goes through the real `Api` class: its token refresh and retry, its error toasts,
 * and its plan upsell all run. Each request gets the response `on` set for its method
 * and path, or else `fallback`. A request that neither answers fails the test, which
 * lists it, because a page that swallows the failure would otherwise pass.
 *
 * Tests that use it also call `Api.connectStore(store.dispatch)`, as the app does on
 * load, unless they render through `renderApp`, which does.
 */
export function stubFetch(fallback?: Responder): FetchStub {
  const keyToResponder = new Map<string, Responder>();
  const requests: RecordedRequest[] = [];
  const unanswered: string[] = [];
  const keyOf = (method: string, path: string) => `${method.toLowerCase()} ${path}`;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const request: RecordedRequest = {
      method: (init?.method ?? "get").toLowerCase(),
      path: url.pathname.replace(/^\/api\//, ""),
      query: url.searchParams,
      body: parseBody(init?.body),
    };
    requests.push(request);
    const responder =
      keyToResponder.get(keyOf(request.method, request.path)) ?? fallback;
    if (responder === undefined) {
      const key = keyOf(request.method, request.path);
      unanswered.push(key);
      throw new Error(`The fetch stub has no response for ${key}`);
    }
    const response =
      typeof responder === "function" ? await responder(request) : responder;

    // What fetch rejects with when the backend cannot be reached.
    if (response === "network-error") throw new TypeError("Failed to fetch");
    return makeResponse(response);
  };
  onTestFinished(() => {
    globalThis.fetch = originalFetch;
    if (unanswered.length > 0) {
      throw new Error(`The fetch stub had no response for: ${unanswered.join(", ")}`);
    }
  });

  return {
    on: (method, path, responder) => {
      keyToResponder.set(keyOf(method, path), responder);
    },
    requests,
    requestsTo: (method, path) =>
      requests.filter(
        (request) => keyOf(request.method, request.path) === keyOf(method, path),
      ),
  };
}
