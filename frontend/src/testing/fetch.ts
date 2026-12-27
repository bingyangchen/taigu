import { act, waitFor } from "@testing-library/react";
import { afterEach, expect, onTestFinished } from "vitest";

import Env from "../utils/env";

export interface RecordedRequest {
  /** Lowercase, as `Api.sendRequest` takes it: `"get"`, `"post"`. */
  method: string;

  /**
   * Without the query: for the backend, the endpoint below `Env.backendUrl`, as
   * `Api.sendRequest` takes it (`account/me`); for the site's own files, the path from
   * `/` (`/service-worker.js`); for another host, the whole URL
   * (`https://www.gravatar.com/avatar/<md5>`).
   */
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

export const FRONTEND_TOO_OLD = {
  status: 406,
  body: {
    message: "Taigu 已更新到新版，請換頁或重新整理後再試一次。",
    code: "FRONTEND_TOO_OLD",
  },
};

export const TOO_MANY_REQUESTS = {
  status: 429,
  body: { message: "操作太頻繁，請稍後再試。" },
};

/**
 * A pending promise holds the response back. A function that returns `undefined`
 * declines the request, which then goes to the next rule that matches it, then to the
 * stub's fallback, and is unanswered if none answers.
 */
export type Responder =
  | StubbedResponse
  | ((
      request: RecordedRequest,
    ) => StubbedResponse | undefined | Promise<StubbedResponse | undefined>);

export interface FetchStub {
  /**
   * Replaces what an earlier call set for the same endpoint. `endpoint` is a backend
   * endpoint as `Api.sendRequest` takes it, a path from `/` for one of the site's own
   * files, or a whole URL for another host. Without
   * a query it answers its path whatever the query; with one, such as
   * `account/me?check_session=1`, it answers only requests that carry those
   * parameters, and wins over the path alone. Mind that the token refresh first asks
   * `account/me?check_session=1`, which the real backend answers with `{}` or 401,
   * not with the account; `stubLoginState` sets it.
   */
  on: (method: string, endpoint: string, responder: Responder) => void;

  /** Every request sent since the stub started, in order. */
  requests: RecordedRequest[];

  /**
   * Every request to `method endpoint` that carries the endpoint's query parameters,
   * in order, whichever rule answered it. So `requestsTo("get", "account/me")` also
   * returns the token refresh's `account/me?check_session=1`.
   */
  requestsTo: (method: string, endpoint: string) => RecordedRequest[];

  /**
   * With false, the backend cannot be reached: every later request fails as `fetch`
   * fails then, whatever the rules, and is still recorded. With true, the rules answer
   * again.
   */
  setReachable: (isReachable: boolean) => void;

  /**
   * With true, the backend rejects every later request because the frontend is too old
   * (UPDATE-R3), whatever the rules. With false, the rules answer again.
   */
  setRejecting: (isRejecting: boolean) => void;
}

interface RequestPattern {
  method: string;
  path: string;
  query: URLSearchParams;
}

interface Rule extends RequestPattern {
  responder: Responder;
}

function parsePattern(method: string, endpoint: string): RequestPattern {
  const [path, query = ""] = endpoint.split("?");
  return { method: method.toLowerCase(), path, query: new URLSearchParams(query) };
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
  const url = new URL(
    input instanceof Request ? input.url : input,
    globalThis.location?.origin,
  );
  const address = `${url.origin}${url.pathname}`;
  return {
    method: (init?.method ?? "get").toLowerCase(),
    path: address.startsWith(Env.backendUrl)
      ? address.slice(Env.backendUrl.length)
      : url.origin === globalThis.location?.origin
        ? url.pathname
        : address,
    query: url.searchParams,
    body: parseBody(init?.body),
  };
}

const isBackendRequest = ({ path }: RecordedRequest): boolean =>
  !path.startsWith("/") && !path.startsWith("http");

const NETWORK_ERROR_MESSAGE = "Failed to fetch";

const describeRequest = (request: RecordedRequest): string =>
  `${request.method} ${request.path}${request.query.size > 0 ? `?${request.query}` : ""}`;

function matches(pattern: RequestPattern, request: RecordedRequest): boolean {
  if (pattern.method !== request.method || pattern.path !== request.path) return false;
  return [...pattern.query].every(([key, value]) => request.query.get(key) === value);
}

/**
 * Stands in for the backend behind `fetch` until the current test ends, so the page
 * goes through the real `Api` class: its token refresh and retry, its error toasts,
 * and its plan upsell all run. Each request gets the response of the rule `on` set
 * for it, or else `fallback`. A request that neither answers fails the test, which
 * lists it, because a page that swallows the failure would otherwise pass.
 *
 * Tests that use it also call `Api.connectStore(store.dispatch)`, as the app does on
 * load, unless they render through `renderInApp` or `renderApp`, which do.
 */
export function stubFetch(fallback?: Responder): FetchStub {
  const rules: Rule[] = [];
  const requests: RecordedRequest[] = [];
  const unanswered: string[] = [];
  let isReachable = true;
  let isRejecting = false;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = parseRequest(input, init);
    requests.push(request);
    if (!isReachable) throw new TypeError(NETWORK_ERROR_MESSAGE);
    if (isRejecting && isBackendRequest(request)) return makeResponse(FRONTEND_TOO_OLD);
    // The rules with more query parameters first, then the later set first.
    const responders = rules
      .filter((rule) => matches(rule, request))
      .reverse()
      .sort((a, b) => b.query.size - a.query.size)
      .map((rule) => rule.responder);
    if (fallback !== undefined) responders.push(fallback);
    for (const responder of responders) {
      const response =
        typeof responder === "function" ? await responder(request) : responder;
      if (response === undefined) continue;
      if (response === "network-error") throw new TypeError(NETWORK_ERROR_MESSAGE);
      return makeResponse(response);
    }
    unanswered.push(describeRequest(request));
    throw new Error(`The fetch stub has no response for ${describeRequest(request)}`);
  };
  onTestFinished(() => {
    globalThis.fetch = originalFetch;
    if (unanswered.length > 0) {
      throw new Error(`The fetch stub had no response for: ${unanswered.join(", ")}`);
    }
  });

  return {
    on: (method, endpoint, responder) => {
      const rule = { ...parsePattern(method, endpoint), responder };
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
    requestsTo: (method, endpoint) => {
      const pattern = parsePattern(method, endpoint);
      return requests.filter((request) => matches(pattern, request));
    },
    setReachable: (nextIsReachable) => {
      isReachable = nextIsReachable;
    },
    setRejecting: (nextIsRejecting) => {
      isRejecting = nextIsRejecting;
    },
  };
}

/** The returned function waits for such a request to arrive, then answers the latest one. */
export function holdAnswer(
  backend: FetchStub,
  method: string,
  endpoint: string,
): (response: StubbedResponse) => Promise<void> {
  let answer: ((response: StubbedResponse) => void) | null = null;
  backend.on(
    method,
    endpoint,
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  return async (response) => {
    await waitFor(() => expect(answer).not.toBeNull());
    await act(async () => answer?.(response));
  };
}

/**
 * For `setupTests.ts`: tests have no backend, so a request that no `stubFetch`
 * answers fails at once instead of reaching the network, and fails the test that
 * sent it. A request sent between tests, such as from a timer of a closed page, fails
 * the next test of the file.
 */
export function refuseRequestsWithoutStub(): void {
  let refused: string[] = [];
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const description = describeRequest(parseRequest(input, init));
    refused.push(description);
    throw new Error(`Tests have no backend; answer ${description} with stubFetch`);
  };
  afterEach(() => {
    const unanswered = refused;
    refused = [];
    if (unanswered.length > 0) {
      throw new Error(`Requests that no stubFetch answered: ${unanswered.join(", ")}`);
    }
  });
}
