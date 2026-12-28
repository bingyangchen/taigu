import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import { renderInApp } from "../../testing/appEnvironment";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import Api, { ApiError, ConnectionError } from "../../utils/api";
import { loadLoggedInPages } from "../../utils/loggedInPage";
import { SessionChangedError } from "../../utils/session";
import Login from "./Login";

vi.mock("../../utils/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/api")>()),
  default: { connectStore: vi.fn(), sendRequest: vi.fn() },
}));

vi.mock("../../utils/loggedInPage", () => ({ loadLoggedInPages: vi.fn() }));

const sendRequest = vi.mocked(Api.sendRequest);
const GOOGLE_RESULT_PATH = "/login?code=google-code&state=google-state";
const CANCELED_PATH = "/login?error=access_denied&state=google-state";

beforeEach(() => {
  sendRequest.mockReset();
  mockViewport(PHONE_PORTRAIT);
});

function renderLogin(initialPath = GOOGLE_RESULT_PATH): void {
  renderInApp(
    [
      { path: "/", element: <p>儀表板</p> },
      { path: "/login", element: <Login /> },
    ],
    { initialPath },
  );
}

test("[ACCT-R1.3] shows 正在登入 without the Google button until the sign-in finishes", async () => {
  let resolveAccount: (account: unknown) => void = () => {};
  sendRequest.mockImplementation((endpoint: string) => {
    if (endpoint === "account/me") {
      return new Promise((resolve) => {
        resolveAccount = resolve;
      });
    }
    return Promise.resolve({});
  });
  renderLogin();

  expect(screen.getByRole("status")).toHaveTextContent("正在登入…");
  expect(screen.queryByRole("button", { name: /使用 Google 帳號繼續/ })).toBeNull();

  await act(async () => resolveAccount(false));

  expect(await screen.findByText("儀表板")).toBeInTheDocument();
  expect(sendRequest).toHaveBeenCalledWith(
    "account/google-login",
    "post",
    expect.any(URLSearchParams),
    expect.anything(),
  );
});

function holdLoginCheck(): (account: unknown) => Promise<void> {
  let resolveAccount: (account: unknown) => void = () => {};
  sendRequest.mockImplementation((endpoint: string) => {
    if (endpoint === "account/me") {
      return new Promise((resolve) => {
        resolveAccount = resolve;
      });
    }
    return new Promise(() => {});
  });
  return (account) => act(async () => resolveAccount(account));
}

function authorizationRequestCount(): number {
  return sendRequest.mock.calls.filter(([endpoint]) =>
    endpoint.startsWith("account/authorization-url"),
  ).length;
}

test("downloads the next pages during the sign-in, but not for a visitor", () => {
  holdLoginCheck();

  renderLogin("/login");
  expect(loadLoggedInPages).not.toHaveBeenCalled();

  renderLogin(GOOGLE_RESULT_PATH);
  expect(loadLoggedInPages).toHaveBeenCalled();
});

test("[ACCT-R1.4] goes to the dashboard without going to Google when the Google button is clicked during the login check", async () => {
  const finishLoginCheck = holdLoginCheck();
  renderLogin("/login");
  const googleButton = screen.getByRole("button", { name: /使用 Google 帳號繼續/ });

  fireEvent.click(googleButton);

  expect(googleButton).toHaveAttribute("aria-busy", "true");
  await finishLoginCheck({ id: "account" });

  expect(await screen.findByText("儀表板")).toBeInTheDocument();
  expect(authorizationRequestCount()).toBe(0);
});

test("[ACCT-R1.5] goes to Google once the login check finds no login when the Google button is clicked during the check", async () => {
  const finishLoginCheck = holdLoginCheck();
  renderLogin("/login");

  fireEvent.click(screen.getByRole("button", { name: /使用 Google 帳號繼續/ }));
  await act(async () => {});

  expect(authorizationRequestCount()).toBe(0);

  await finishLoginCheck(false);

  await waitFor(() => expect(authorizationRequestCount()).toBe(1));
});

test("[ACCT-R1.6] goes to Google once the login check fails when the Google button is clicked during the check", async () => {
  let failLoginCheck: (error: unknown) => void = () => {};
  sendRequest.mockImplementation((endpoint: string) => {
    if (endpoint === "account/me") {
      return new Promise((_, reject) => {
        failLoginCheck = reject;
      });
    }
    return new Promise(() => {});
  });
  renderLogin("/login");

  fireEvent.click(screen.getByRole("button", { name: /使用 Google 帳號繼續/ }));
  await act(async () => {});

  expect(authorizationRequestCount()).toBe(0);

  await act(async () =>
    failLoginCheck(new ConnectionError(new TypeError("Failed to fetch"))),
  );

  await waitFor(() => expect(authorizationRequestCount()).toBe(1));
});

test("goes to the dashboard without the dev login when the dev button is clicked during the login check", async () => {
  const finishLoginCheck = holdLoginCheck();
  renderLogin("/login");

  fireEvent.click(screen.getByRole("button", { name: "以測試帳號登入" }));
  await finishLoginCheck({ id: "account" });

  expect(await screen.findByText("儀表板")).toBeInTheDocument();
  expect(sendRequest).not.toHaveBeenCalledWith(
    "account/dev-login",
    expect.anything(),
    expect.anything(),
    expect.anything(),
  );
});

test("[ACCT-R13.6] shows the login failure when checking the login state cannot reach the backend", async () => {
  sendRequest.mockRejectedValue(new ConnectionError(new TypeError("Failed to fetch")));
  renderLogin();

  expect(await screen.findByRole("alert")).toHaveTextContent("登入失敗，請重新登入。");
  expect(window.location.search).toBe("");
  expect(screen.queryByRole("status")).toBeNull();
  expect(
    screen.getByRole("button", { name: /使用 Google 帳號繼續/ }),
  ).toBeInTheDocument();
});

test("[ACCT-R13.6] shows the login failure when sending Google's code cannot reach the backend", async () => {
  sendRequest.mockImplementation((endpoint: string) =>
    endpoint === "account/me"
      ? Promise.resolve(false)
      : Promise.reject(new ConnectionError(new TypeError("Failed to fetch"))),
  );
  renderLogin();

  expect(await screen.findByRole("alert")).toHaveTextContent("登入失敗，請重新登入。");
  expect(window.location.search).toBe("");
});

test("[ACCT-R14.3] shows no error after canceling at Google even if the backend cannot be reached", async () => {
  sendRequest.mockRejectedValue(new ConnectionError(new TypeError("Failed to fetch")));
  renderLogin(CANCELED_PATH);

  await waitFor(() => expect(window.location.search).toBe(""));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(
    screen.getByRole("button", { name: /使用 Google 帳號繼續/ }),
  ).toBeInTheDocument();
});

test("[ACCT-R13.9] shows that Taigu cannot be reached when starting the login cannot reach the backend", async () => {
  sendRequest.mockImplementation((endpoint: string) =>
    endpoint === "account/me"
      ? Promise.resolve(false)
      : Promise.reject(new ConnectionError(new TypeError("Failed to fetch"))),
  );
  renderLogin("/login");
  const googleButton = screen.getByRole("button", { name: /使用 Google 帳號繼續/ });

  fireEvent.click(googleButton);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "無法連上 Taigu，請確認網路連線後再試一次。",
  );
  expect(window.location.pathname).toBe("/login");

  fireEvent.click(googleButton);

  await waitFor(() =>
    expect(
      sendRequest.mock.calls.filter(([endpoint]) =>
        endpoint.startsWith("account/authorization-url"),
      ),
    ).toHaveLength(2),
  );
});

test("[ACCT-R13.11] shows the login failure when starting the login gets an error from the backend", async () => {
  sendRequest.mockImplementation((endpoint: string) =>
    endpoint === "account/me"
      ? Promise.resolve(false)
      : Promise.reject(new ApiError({}, 500)),
  );
  renderLogin("/login");

  fireEvent.click(screen.getByRole("button", { name: /使用 Google 帳號繼續/ }));

  expect(await screen.findByRole("alert")).toHaveTextContent("登入失敗，請重新登入。");
  expect(window.location.pathname).toBe("/login");
});

test("shows no error when the account session changes while starting the login", async () => {
  // Another tab changed the session, and the page follows that change instead.
  let rejectAuthorizationUrl: (error: unknown) => void = () => {};
  sendRequest.mockImplementation((endpoint: string) =>
    endpoint === "account/me"
      ? Promise.resolve(false)
      : new Promise((_, reject) => {
          rejectAuthorizationUrl = reject;
        }),
  );
  renderLogin("/login");

  const googleButton = screen.getByRole("button", { name: /使用 Google 帳號繼續/ });
  fireEvent.click(googleButton);
  await waitFor(() => expect(authorizationRequestCount()).toBe(1));
  await act(async () => rejectAuthorizationUrl(new SessionChangedError()));

  await waitFor(() => expect(googleButton).not.toHaveAttribute("aria-busy"));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("logs in as the dev test account without going to Google", async () => {
  sendRequest.mockImplementation((endpoint: string) =>
    Promise.resolve(endpoint === "account/me" ? false : {}),
  );
  renderLogin("/login");

  fireEvent.click(await screen.findByRole("button", { name: "以測試帳號登入" }));

  expect(await screen.findByText("儀表板")).toBeInTheDocument();
  expect(sendRequest).toHaveBeenCalledWith(
    "account/dev-login",
    "post",
    expect.any(URLSearchParams),
    expect.anything(),
  );
  expect(sendRequest).not.toHaveBeenCalledWith(
    "account/authorization-url",
    expect.anything(),
    expect.anything(),
    expect.anything(),
  );
});
