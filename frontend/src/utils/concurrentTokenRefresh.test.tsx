// This test has a file of its own: it loads a second copy of the app's modules with
// `vi.resetModules()`, and `Api` keeps the store and session state in static fields.
// Vitest runs each file in its own module graph, so neither copy reaches another test.
import { beforeEach, expect, test, vi } from "vitest";

import { type FetchStub, type StubbedResponse, stubFetch } from "../testing/fetch";
import Api from "./api";
import Nav from "./nav";

let backend: FetchStub;

beforeEach(() => {
  backend = stubFetch();
});

/**
 * The backend as ACCT-R6 describes it, for one browser whose access token has
 * expired: a refresh replaces the refresh token, and a refresh with a replaced one
 * ends the login. The refresh answers after a turn of the event loop, so another
 * tab's request can be on its way meanwhile.
 */
function stubRotatingRefreshToken(): { isLoginEnded: () => boolean } {
  let validRefreshToken = 1;
  let cookieRefreshToken = 1;
  let isAccessTokenValid = false;
  let isLoginEnded = false;
  const answerIfLoggedIn = (body: unknown): StubbedResponse =>
    isAccessTokenValid && !isLoginEnded ? { body } : { status: 401 };

  backend.on("get", "trade-records", () => answerIfLoggedIn({ data: [] }));
  backend.on("get", "account/me?check_session=1", () => answerIfLoggedIn({}));
  backend.on("post", "account/refresh-token", async () => {
    const presented = cookieRefreshToken;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (isLoginEnded || presented !== validRefreshToken) {
      isLoginEnded = true;
      return { status: 401 };
    }
    validRefreshToken += 1;
    cookieRefreshToken = validRefreshToken;
    isAccessTokenValid = true;
    return { body: {} };
  });
  return { isLoginEnded: () => isLoginEnded };
}

test("[ACCT-R6.2] keeps every tab logged in when they refresh the access token at once", async () => {
  const session = stubRotatingRefreshToken();
  Api.connectStore(vi.fn());
  vi.spyOn(Nav, "goToWelcomePage").mockImplementation(() => {});

  // A second tab loads its own copy of the app's modules, sharing the browser's
  // storage and locks with the first.
  vi.resetModules();
  const { default: otherTabApi } = await import("./api");
  const { default: otherTabNav } = await import("./nav");
  otherTabApi.connectStore(vi.fn());
  vi.spyOn(otherTabNav, "goToWelcomePage").mockImplementation(() => {});

  const responses = await Promise.all([
    Api.sendRequest("trade-records", "get"),
    otherTabApi.sendRequest("trade-records", "get"),
  ]);

  // Both requests have answered, so a tab that lost its login would have left by now.
  expect(responses).toEqual([{ data: [] }, { data: [] }]);
  expect(session.isLoginEnded()).toBe(false);
  expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(1);
  expect(Nav.goToWelcomePage).not.toHaveBeenCalled();
  expect(otherTabNav.goToWelcomePage).not.toHaveBeenCalled();
});
