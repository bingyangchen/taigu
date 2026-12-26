import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { type DataRouter, Outlet } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { store } from "../../redux/store";
import LocalDatabase from "../../storage/localDatabase";
import { stubLoginState, TEST_ACCOUNT } from "../../testing/account";
import { expectAccountDataCleared, leaveAccountData } from "../../testing/accountData";
import { openUrl as openUrlInTab } from "../../testing/addressBar";
import { renderApp } from "../../testing/app";
import { type FetchStub, stubFetch } from "../../testing/fetch";
import {
  answerAuthorizationUrl,
  AUTHORIZATION_URL,
  GOOGLE_RESULT,
} from "../../testing/googleAuthorization";
import { answerLogout, expectLoggedOut, logOut } from "../../testing/logout";
import { recordPageExits } from "../../testing/pageExit";
import { getCurrentPath } from "../../testing/router";
import { makeStockInfo } from "../../testing/stockInfo";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import type { Account } from "../../types";
import { consumeReturnUrl } from "../../utils/returnUrl";
import { SESSION_CLEANUP_KEY } from "../../utils/session";

// Stand-ins for the pages the login leads to, which would send requests of their own,
// so a test reads which page the router drew.
vi.mock("../Welcome/Welcome", () => ({ default: () => <p>歡迎頁</p> }));
vi.mock("../Main/Main", () => ({ default: () => <Outlet /> }));
vi.mock("../Main/Dashboard/Dashboard", () => ({ default: () => <p>儀表板</p> }));
vi.mock("../Main/Records/Records", () => ({ default: () => <p>歷史紀錄頁</p> }));

const LOGIN_FAILED_MESSAGE = "登入失敗，請重新登入。";
const MINUTE = 60 * 1000;
const ACCOUNT_B: Account = { ...TEST_ACCOUNT, id: "2", email: "b@example.com" };

let backend: FetchStub;
let pageExits: string[];
let router: DataRouter;
let appStore: typeof store;

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  pageExits = recordPageExits();
  backend = stubFetch();
  stubLoginState(backend, null);
  answerAuthorizationUrl(backend);

  backend.on("post", "account/google-login", () => {
    stubLoginState(backend, TEST_ACCOUNT);
    return { body: {} };
  });
});

/** Loads the app at `path` in a tab that has not shown it yet. */
function startApp(path: string): void {
  router = renderApp(path);
  appStore = store;
}

async function openUrl(path: string): Promise<void> {
  ({ router, store: appStore } = await openUrlInTab(path));
}

async function goTo(path: string): Promise<void> {
  await act(() => router.navigate(path));
}

async function logOutFromSettings(): Promise<void> {
  answerLogout(backend);
  await goTo("/settings");
  await logOut(router);
  expect(getCurrentPath()).toBe("/login");
}

function answerGoogleLoginWith(account: Account): void {
  backend.on("post", "account/google-login", () => {
    stubLoginState(backend, account);
    return { body: {} };
  });
}

/**
 * The backend answers for 2330, the stock that `leaveAccountData` leaves as recently
 * opened.
 */
async function getRecentStocks(): Promise<string[]> {
  backend.on("get", "market/current-stock-info", {
    body: { "2330": makeStockInfo({ sid: "2330", name: "台積電", close: 600 }) },
  });
  await goTo("/search");
  expect(await screen.findByRole("combobox")).toBeInTheDocument();

  // The list shows only after the prices arrive, which takes a few turns of the event
  // loop; waiting for them lets a stock that is still remembered show.
  await act(async () => {
    for (let turn = 0; turn < 10; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
  return screen.queryAllByRole("option").map((option) => option.textContent ?? "");
}

async function openNewTab(path: string): Promise<void> {
  sessionStorage.clear();
  await openUrl(path);
}

async function goToGoogle(): Promise<void> {
  const exitCount = pageExits.length;
  fireEvent.click(await screen.findByRole("button", { name: /使用 Google 帳號繼續/ }));
  await waitFor(() => expect(pageExits.slice(exitCount)).toEqual([AUTHORIZATION_URL]));
}

async function signInWithGoogle(googleResult = GOOGLE_RESULT): Promise<void> {
  await goToGoogle();
  await openUrl(`/login?${googleResult}`);
}

async function openRecordsLoggedOut(): Promise<void> {
  startApp("/records?sid=2330");
  expect(await screen.findByText("歡迎頁")).toBeInTheDocument();
}

/** A later login lands on the dashboard: the return URL is used up. */
function expectReturnUrlCleared(): void {
  expect(consumeReturnUrl()).toBe("/");
}

async function expectDashboard(): Promise<void> {
  expect(await screen.findByText("儀表板")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/");
}

async function expectRecordsOf2330(): Promise<void> {
  expect(await screen.findByText("歷史紀錄頁")).toBeInTheDocument();
  expect(window.location.pathname + window.location.search).toBe("/records?sid=2330");
}

async function expectLoginFailure(): Promise<void> {
  expect(await screen.findByRole("alert")).toHaveTextContent(LOGIN_FAILED_MESSAGE);
  expect(getCurrentPath()).toBe("/login");
  expect(window.location.search).toBe("");
}

test("[ACCT-R1.1] goes to Google from the login page and lands on the dashboard", async () => {
  const loginUrl = `${window.location.origin}/login`;
  startApp("/login");

  await signInWithGoogle();

  await expectDashboard();
  const [authorizationRequest] = backend.requestsTo("get", "account/authorization-url");
  expect(authorizationRequest.query.get("redirect_uri")).toBe(loginUrl);
  expect(backend.requestsTo("post", "account/google-login")[0].body).toEqual({
    code: "google-code",
    state: "google-state",
    redirect_uri: loginUrl,
  });
});

test("[ACCT-R1.2] sends a logged-in user from the login page to the dashboard", async () => {
  stubLoginState(backend, TEST_ACCOUNT);

  startApp("/login");

  await expectDashboard();
  expect(backend.requestsTo("post", "account/google-login")).toEqual([]);
});

describe("return URL", () => {
  test("[ACCT-R3.2] returns to the URL that sent the user to the welcome page", async () => {
    await openRecordsLoggedOut();
    await goTo("/login");

    await signInWithGoogle();

    await expectRecordsOf2330();
    expectReturnUrlCleared();
  });

  test("[ACCT-R18.24] loads that URL anew when the pages failed to download during the sign-in", async () => {
    await openRecordsLoggedOut();
    await goTo("/login");
    await goToGoogle();
    const exitCount = pageExits.length;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.doMock("../loggedInPages", () => {
      throw new Error("Failed to fetch dynamically imported module");
    });

    await openUrl(`/login?${GOOGLE_RESULT}`);
    await waitFor(() =>
      expect(pageExits.slice(exitCount)).toEqual([
        new URL("/records?sid=2330", window.location.origin).href,
      ]),
    );

    // The new document, which can download them.
    vi.doUnmock("../loggedInPages");
    await openUrl("/records?sid=2330");
    await expectRecordsOf2330();
  });

  test("[ACCT-R3.3] goes to the dashboard once 30 minutes have passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await openRecordsLoggedOut();
    await goTo("/login");
    await goToGoogle();

    vi.setSystemTime(Date.now() + 30 * MINUTE);
    await openUrl(`/login?${GOOGLE_RESULT}`);

    await expectDashboard();
    expectReturnUrlCleared();
  });

  test("[ACCT-R3.4] uses the return URL only once", async () => {
    await openRecordsLoggedOut();
    await goTo("/login");
    await signInWithGoogle();
    await expectRecordsOf2330();

    await logOutFromSettings();
    await signInWithGoogle();

    await expectDashboard();
  });

  test("[ACCT-R3.5, ACCT-R3.6] does not use the return URL of another tab", async () => {
    await openRecordsLoggedOut();

    await openNewTab("/login");
    await signInWithGoogle();

    await expectDashboard();
  });

  test("[ACCT-R3.7] does not restart the return URL's 30 minutes when the login is canceled", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await openRecordsLoggedOut();
    await goTo("/login");
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    await signInWithGoogle("error=access_denied&state=google-state");
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.queryByRole("alert")).toBeNull();

    vi.setSystemTime(Date.now() + 21 * MINUTE);
    await signInWithGoogle();

    await expectDashboard();
  });

  test("[ACCT-R3.8] clears the return URL when a logged-in user opens the login page", async () => {
    await openRecordsLoggedOut();
    // The user logs in from another tab.
    stubLoginState(backend, TEST_ACCOUNT);

    await openUrl("/login");

    await expectDashboard();
    expectReturnUrlCleared();
  });

  test.each([
    [29, "/records?sid=2330"],
    [30, "/"],
  ])(
    "[ACCT-R3.9] counts a restored tab's return URL from when it was first remembered (%i minutes)",
    async (minutes, landingUrl) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      await openRecordsLoggedOut();

      // Closed, then restored with the record the browser kept.
      vi.setSystemTime(Date.now() + 20 * MINUTE);
      await openUrl("/welcome");
      await openUrl("/login");
      vi.setSystemTime(Date.now() + (minutes - 20) * MINUTE);
      await signInWithGoogle();

      await waitFor(() =>
        expect(window.location.pathname + window.location.search).toBe(landingUrl),
      );
      expectReturnUrlCleared();
    },
  );
});

test("[ACCT-R5.2, ACCT-R5.3] clears the account data when the login has ended and returns after logging in again", async () => {
  await leaveAccountData(store);

  startApp("/records");

  expect(await screen.findByText("歡迎頁")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/welcome");
  await expectAccountDataCleared(store, { isReturnUrlKept: true });

  await openUrl("/login");
  await signInWithGoogle();

  expect(await screen.findByText("歷史紀錄頁")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/records");
});

test("[ACCT-R5.4] keeps the login page and clears the account data when the login has ended", async () => {
  await leaveAccountData(store);

  startApp("/login");

  // Waits on state that reading leaves alone: the assertion below reads the return
  // URL, which uses it up, so a retry would pass on the second read.
  await waitFor(async () => {
    expect(await LocalDatabase.hasAccountData()).toBe(false);
    expect(localStorage.getItem(SESSION_CLEANUP_KEY)).toBeNull();
  });
  await expectAccountDataCleared(store);
  expect(getCurrentPath()).toBe("/login");
  expect(
    screen.getByRole("button", { name: /使用 Google 帳號繼續/ }),
  ).toBeInTheDocument();
});

describe("ACCT-R17 account data", () => {
  test("[ACCT-R17.1] clears account A's data on logout before account B logs in", async () => {
    await leaveAccountData(store);
    stubLoginState(backend, TEST_ACCOUNT);
    startApp("/");
    await expectDashboard();

    await logOutFromSettings();

    await expectAccountDataCleared(appStore);
    answerGoogleLoginWith(ACCOUNT_B);
    await signInWithGoogle();
    // Not account A's return URL.
    await expectDashboard();
    await expectAccountDataCleared(appStore);
    expect(await getRecentStocks()).toEqual([]);
  });

  test("[ACCT-R17.2] clears account A's data when its login ends before account B logs in", async () => {
    await leaveAccountData(store);

    await openRecordsLoggedOut();

    await expectAccountDataCleared(appStore, { isReturnUrlKept: true });
    await goTo("/login");
    answerGoogleLoginWith(ACCOUNT_B);
    await signInWithGoogle();
    await expectRecordsOf2330();
    await expectAccountDataCleared(appStore);
    expect(await getRecentStocks()).toEqual([]);
  });

  // Shows that the two tests above would see a stock that is still remembered, and
  // that the search page reads the recent stocks where `leaveAccountData` leaves them.
  test("the search page lists the stock that account data left behind", async () => {
    await leaveAccountData(store);
    stubLoginState(backend, TEST_ACCOUNT);
    startApp("/");
    await expectDashboard();

    expect(await getRecentStocks()).toEqual([expect.stringContaining("台積電")]);
  });
});

describe("the backend does not complete the login", () => {
  async function expectFailureWhenBackendAnswers(status: number): Promise<void> {
    backend.on("post", "account/google-login", {
      status,
      body: { message: LOGIN_FAILED_MESSAGE },
    });

    startApp(`/login?${GOOGLE_RESULT}`);

    await expectLoginFailure();
    await expectLoggedOut();
  }

  // The backend answers 400 when the authorization was started in another browser, so
  // this one has no record of it (R12.1), when the browser's record expired after 10
  // minutes (R12.3), and when Google rejects the changed `code` (R13.1).
  test("[ACCT-R12.1, ACCT-R12.3, ACCT-R13.1] shows the login failure when the backend rejects the Google result", async () => {
    await expectFailureWhenBackendAnswers(400);
  });

  test("[ACCT-R13.3] shows the login failure when the backend cannot reach Google", async () => {
    await expectFailureWhenBackendAnswers(502);
  });
});

test("[ACCT-R12.4] logs in only the tab whose login started last", async () => {
  // The backend accepts only the authorization that the browser started last.
  backend.on("post", "account/google-login", (request) => {
    if ((request.body as Record<string, string>).state !== "state-b") {
      return { status: 400, body: { message: LOGIN_FAILED_MESSAGE } };
    }
    stubLoginState(backend, TEST_ACCOUNT);
    return { body: {} };
  });
  startApp("/login");
  await signInWithGoogle("code=code-a&state=state-a");
  await expectLoginFailure();

  await openNewTab("/login");
  await signInWithGoogle("code=code-b&state=state-b");

  await expectDashboard();
});

test("[ACCT-R13.4] shows the login failure when Google brings back an error other than canceling", async () => {
  startApp("/login?error=server_error&state=test");

  await expectLoginFailure();
  expect(backend.requestsTo("post", "account/google-login")).toEqual([]);
  await expectLoggedOut();
});

test("[ACCT-R14.1] shows no error when the user cancels at Google", async () => {
  startApp("/login");

  await signInWithGoogle("error=access_denied&state=google-state");

  await waitFor(() => expect(window.location.search).toBe(""));
  expect(getCurrentPath()).toBe("/login");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(
    screen.getByRole("button", { name: /使用 Google 帳號繼續/ }),
  ).toBeInTheDocument();
  expect(backend.requestsTo("post", "account/google-login")).toEqual([]);
});

test("[ACCT-R16.10] gets a new CSRF token and sends the same Google result again", async () => {
  let isFirstAttempt = true;
  backend.on("post", "account/google-login", () => {
    if (isFirstAttempt) {
      isFirstAttempt = false;
      return { status: 403, body: { code: "CSRF_TOKEN_RECOVERABLE" } };
    }
    stubLoginState(backend, TEST_ACCOUNT);
    return { body: {} };
  });
  backend.on("get", "account/csrf-token", {});
  startApp("/login");

  await signInWithGoogle();

  await expectDashboard();
  const [first, retry] = backend.requestsTo("post", "account/google-login");
  expect(retry.body).toEqual(first.body);
  expect(retry.body).toMatchObject({ code: "google-code", state: "google-state" });
  expect(backend.requestsTo("get", "account/csrf-token")).toHaveLength(1);
});
