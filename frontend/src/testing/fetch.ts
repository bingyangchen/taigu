import { afterEach, beforeEach, onTestFinished } from "vitest";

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
 * What the backend answers: a status (200 by default) with a JSON body (`{}` by
 * default, as the backend's `JsonResponse({})`), or `"network-error"`, which rejects
 * the request the way `fetch` does when the backend cannot be reached.
 */
export type StubbedResponse =
  | { status?: number; body?: unknown; headers?: Record<string, string> }
  | "network-error";

/** A response, or a function that makes one per request; a pending promise holds it. */
export type Responder =
  | StubbedResponse
  | ((request: RecordedRequest) => StubbedResponse | Promise<StubbedResponse>);

export interface FetchStub {
  /**
   * Answers `method endpoint` with `responder`, replacing what an earlier call set
   * for the same endpoint. An endpoint without a query answers its path whatever the
   * query; one with a query, such as `account/me?check_session=1`, answers only
   * requests that carry those parameters, and wins over the path alone. Mind that
   * the token refresh first asks `account/me?check_session=1`, which the real
   * backend answers with `{}` or 401, not with the account; `stubLoginState` sets it.
   */
  on: (method: string, endpoint: string, responder: Responder) => void;

  /** Every request sent since the stub started, in order. */
  requests: RecordedRequest[];

  /** The requests sent to `method path`, in order, whatever their query. */
  requestsTo: (method: string, path: string) => RecordedRequest[];
}

interface Rule {
  method: string;
  path: string;
  query: URLSearchParams;
  responder: Responder;
}

function parseBody(body: BodyInit | null | undefined): unknown {
  if (body === null || body === undefined) return undefined;
  if (body instanceof URLSearchParams) return Object.fromEntries(body);
  if (typeof body === "string") return JSON.parse(body);
  throw new Error(`The fetch stub cannot read a ${body.constructor.name} body`);
}

function makeResponse(response: Exclude<StubbedResponse, "network-error">): Response {
  return new Response(JSON.stringify(response.body ?? {}), {
    status: response.status ?? 200,
    headers: { "Content-Type": "application/json", ...response.headers },
  });
}

function parseRequest(input: RequestInfo | URL, init?: RequestInit): RecordedRequest {
  const url = new URL(input instanceof Request ? input.url : input);
  return {
    method: (init?.method ?? "get").toLowerCase(),
    path: url.pathname.replace(/^\/api\//, ""),
    query: url.searchParams,
    body: parseBody(init?.body),
  };
}

const describeRequest = (request: RecordedRequest): string =>
  `${request.method} ${request.path}${request.query.size > 0 ? `?${request.query}` : ""}`;

function matches(rule: Rule, request: RecordedRequest): boolean {
  if (rule.method !== request.method || rule.path !== request.path) return false;
  return [...rule.query].every(([key, value]) => request.query.get(key) === value);
}

/**
 * Stands in for the backend behind `fetch` until the current test ends, so the page
 * goes through the real `Api` class: its token refresh and retry, its error toasts,
 * and its plan upsell all run. Each request gets the response of the rule `on` set
 * for it, or else `fallback`. A request that neither answers fails the test, which
 * lists it, because a page that swallows the failure would otherwise pass.
 *
 * Tests that use it also call `Api.connectStore(store.dispatch)`, as the app does on
 * load, unless they render through `renderApp`, which does.
 */
export function stubFetch(fallback?: Responder): FetchStub {
  const rules: Rule[] = [];
  const requests: RecordedRequest[] = [];
  const unanswered: string[] = [];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = parseRequest(input, init);
    requests.push(request);
    const candidates = rules.filter((rule) => matches(rule, request));
    const mostSpecific = Math.max(...candidates.map((rule) => rule.query.size));
    const responder =
      candidates.findLast((rule) => rule.query.size === mostSpecific)?.responder ??
      fallback;
    if (responder === undefined) {
      unanswered.push(describeRequest(request));
      throw new Error(`The fetch stub has no response for ${describeRequest(request)}`);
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
    on: (method, endpoint, responder) => {
      const [path, query = ""] = endpoint.split("?");
      const rule = {
        method: method.toLowerCase(),
        path,
        query: new URLSearchParams(query),
        responder,
      };
      const index = rules.findIndex(
        (other) =>
          other.method === rule.method &&
          other.path === rule.path &&
          other.query.toString() === rule.query.toString(),
      );
      if (index !== -1) rules.splice(index, 1);
      rules.push(rule);
    },
    requests,
    requestsTo: (method, path) =>
      requests.filter(
        (request) => request.method === method.toLowerCase() && request.path === path,
      ),
  };
}

/**
 * For `setupTests.ts`: tests have no backend, so a request that no `stubFetch`
 * answers fails at once instead of reaching the network, and fails the test that
 * sent it. Requests sent outside a test are ignored: importing the app's router sends
 * one, because the router starts as on the app's load and its login check reads the
 * account.
 */
export function refuseRequestsWithoutStub(): void {
  let refused: string[] = [];
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const description = describeRequest(parseRequest(input, init));
    refused.push(description);
    throw new Error(`Tests have no backend; answer ${description} with stubFetch`);
  };
  beforeEach(() => {
    refused = [];
  });
  afterEach(() => {
    if (refused.length > 0) {
      throw new Error(`Requests that no stubFetch answered: ${refused.join(", ")}`);
    }
  });
}
