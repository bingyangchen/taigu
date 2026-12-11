import { screen } from "@testing-library/react";
import { Outlet } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import { store } from "../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../testing/account";
import { expectAccountDataCleared, leaveAccountData } from "../testing/accountData";
import { renderApp } from "../testing/app";
import { type FetchStub, type StubbedResponse, stubFetch } from "../testing/fetch";
import { getCurrentPath } from "../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../testing/viewport";
import { consumeReturnUrl } from "./returnUrl";

// Stand-ins for the pages, which would send requests of their own, so a test reads
// which page the router drew.
vi.mock("../pages/Welcome/Welcome", () => ({ default: () => <p>歡迎頁</p> }));
vi.mock("../pages/Main/Main", () => ({ default: () => <Outlet /> }));
vi.mock("../pages/Main/Records/Records", () => ({ default: () => <p>歷史紀錄頁</p> }));

const RECOVERABLE_CSRF_FAILURE: StubbedResponse = {
  status: 403,
  body: { code: "CSRF_TOKEN_RECOVERABLE" },
};

let backend: FetchStub;

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  backend = stubFetch();
});

/**
 * Answers as the backend does for a browser whose access token has expired while its
 * refresh token is still valid: requests that need login get 401 until a token
 * refresh succeeds. `refreshResponses` answer the token refreshes in turn before the
 * refresh succeeds.
 */
function stubExpiredAccessToken(...refreshResponses: StubbedResponse[]): void {
  stubLoginState(backend, null);
  backend.on("get", "account/me?check_session=1", { status: 401 });
  const remaining = [...refreshResponses];
  backend.on("post", "account/refresh-token", () => {
    const response = remaining.shift();
    if (response !== undefined) return response;
    stubLoginState(backend, TEST_ACCOUNT);
    return { body: {} };
  });
}

async function expectRecordsShown(): Promise<void> {
  expect(await screen.findByText("歷史紀錄頁")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/records");
  expect(screen.queryByText("歡迎頁")).toBeNull();
}

test("[ACCT-R5.1] keeps the login when the access token has expired", async () => {
  // The browser kept the refresh cookie, which the backend sets to last 30 days.
  stubExpiredAccessToken();

  renderApp("/records");

  await expectRecordsShown();
  expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(1);
});

test("[ACCT-R16.6] gets a new CSRF token while refreshing the access token", async () => {
  stubExpiredAccessToken(RECOVERABLE_CSRF_FAILURE);
  backend.on("get", "account/csrf-token", {});

  renderApp("/records");

  await expectRecordsShown();
  expect(backend.requestsTo("get", "account/csrf-token")).toHaveLength(1);
  expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(2);
});

test("[ACCT-R16.8] ends the login when the refresh after the CSRF recovery is rejected", async () => {
  const cacheNames = await leaveAccountData(store);
  stubLoginState(backend, null);
  backend.on("get", "account/csrf-token", {});
  let isFirstAttempt = true;
  backend.on("post", "account/refresh-token", () => {
    if (!isFirstAttempt) return { status: 401 };
    isFirstAttempt = false;
    return RECOVERABLE_CSRF_FAILURE;
  });

  renderApp("/records");

  expect(await screen.findByText("歡迎頁")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/welcome");
  expect(backend.requestsTo("get", "account/csrf-token")).toHaveLength(1);
  expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(2);
  await expectAccountDataCleared(store, cacheNames, { isReturnUrlKept: true });
  // The next login lands where the page was.
  expect(consumeReturnUrl()).toBe("/records");
});
