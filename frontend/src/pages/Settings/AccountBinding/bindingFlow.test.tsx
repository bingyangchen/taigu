import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type DataRouter } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import { fetchAccountInfo } from "../../../redux/slices/AccountSlice";
import { store } from "../../../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { getSettingsAvatar, getToasts } from "../../../testing/accountScreens";
import { openUrl as openUrlInTab } from "../../../testing/addressBar";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import { type FetchStub, holdAnswer, stubFetch } from "../../../testing/fetch";
import {
  answerAuthorizationUrl,
  AUTHORIZATION_URL,
  GOOGLE_RESULT,
} from "../../../testing/googleAuthorization";
import { recordPageExits } from "../../../testing/pageExit";
import { getCurrentPath } from "../../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { Account } from "../../../types";

// A stand-in for the page a logged-out user lands on, which would send requests of
// its own.
vi.mock("../../Welcome/Welcome", () => ({ default: () => <p>歡迎頁</p> }));

const BINDING_PATH = "/settings/account-binding";
const BINDING_FAILED_MESSAGE = "更換綁定的帳號失敗，請再試一次。";

// The user renamed the account and set an avatar of their own.
const ACCOUNT: Account = {
  ...TEST_ACCOUNT,
  username: "小明",
  avatar_url: "https://example.com/own-avatar.png",
};

const REBOUND_ACCOUNT: Account = {
  ...ACCOUNT,
  email: "other@example.com",
  username: "Other Google User",
  avatar_url: "https://example.com/other_google_avatar.jpg",
};

const user = userEvent.setup({ delay: null });
let backend: FetchStub;
let router: DataRouter;

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  backend = stubFetch();
  stubLoginState(backend, ACCOUNT);
});

async function openUrl(path: string): Promise<void> {
  ({ router } = await openUrlInTab(path));
}

function answerBindingWithReboundAccount(): void {
  backend.on("post", "account/change-binding", () => {
    stubLoginState(backend, REBOUND_ACCOUNT);
    return { body: REBOUND_ACCOUNT };
  });
}

async function expectBindingUnchanged(): Promise<void> {
  await waitFor(() => expect(window.location.search).toBe(""));
  expect(getCurrentPath()).toBe(BINDING_PATH);
  expect(screen.getByText(ACCOUNT.email)).toBeInTheDocument();
}

async function expectSettingsShow(account: Account): Promise<void> {
  await act(() => router.navigate("/settings"));
  expect(await screen.findByRole("button", { name: account.username })).toBeVisible();
  expect(getSettingsAvatar(account.username)).toHaveAttribute(
    "src",
    account.avatar_url,
  );
}

test("[ACCT-R11.1] binds the other Google account and shows its profile", async () => {
  const pageExits = recordPageExits();
  answerAuthorizationUrl(backend);
  answerBindingWithReboundAccount();
  router = renderApp(BINDING_PATH);
  await user.click(await screen.findByRole("button", { name: "更換綁定的帳號" }));
  endRipples();
  await user.click(await screen.findByRole("button", { name: "綁定 Google 帳號" }));
  endRipples();
  await waitFor(() => expect(pageExits).toEqual([AUTHORIZATION_URL]));
  expect(
    backend.requestsTo("get", "account/authorization-url")[0].query.get("redirect_uri"),
  ).toBe(`${window.location.origin}${BINDING_PATH}`);

  await openUrl(`${BINDING_PATH}?${GOOGLE_RESULT}`);

  expect(await screen.findByText(REBOUND_ACCOUNT.email)).toBeInTheDocument();
  await waitFor(() => expect(getToasts()).toEqual([["status", "成功綁定"]]));
  expect(window.location.search).toBe("");
  expect(backend.requestsTo("post", "account/change-binding")[0].body).toEqual({
    code: "google-code",
    state: "google-state",
    redirect_uri: `${window.location.origin}${BINDING_PATH}`,
  });
  await expectSettingsShow(REBOUND_ACCOUNT);
});

test("shows the binding row as busy only while it binds", async () => {
  const answerBinding = holdAnswer(backend, "post", "account/change-binding");
  router = renderApp(`${BINDING_PATH}?${GOOGLE_RESULT}`);
  const row = await screen.findByRole("button", { name: "更換綁定的帳號" });
  await act(async () => void (await store.dispatch(fetchAccountInfo())));
  expect(row).toHaveAttribute("aria-busy", "true");

  await answerBinding({ body: REBOUND_ACCOUNT });
  await waitFor(() => expect(row).not.toHaveAttribute("aria-busy"));

  holdAnswer(backend, "get", "account/me");
  act(() => void store.dispatch(fetchAccountInfo()));
  expect(row).not.toHaveAttribute("aria-busy");
});

test("[ACCT-R11.3] shows a warning toast when the chosen Google account is already bound", async () => {
  const message = "目前已綁定這個 Google 帳號，無需更換。";
  backend.on("post", "account/change-binding", {
    status: 400,
    body: { code: "GOOGLE_ALREADY_BOUND", message },
  });

  router = renderApp(`${BINDING_PATH}?${GOOGLE_RESULT}`);

  await waitFor(() => expect(getToasts()).toEqual([["status", message]]));
  // The warning type is what draws the toast yellow.
  expect(screen.getByText(message).closest("[role=status]")).toHaveClass(/warning/);
  await expectBindingUnchanged();
  await expectSettingsShow(ACCOUNT);
});

// The backend answers 400 with the binding failure when the authorization was started
// in another browser (R12.2), when Google rejects the changed `code` (R13.2), and when
// another tab started a later authorization (R13.5).
test("[ACCT-R12.2, ACCT-R13.2, ACCT-R13.5] shows the binding failure when the backend rejects the Google result", async () => {
  backend.on("post", "account/change-binding", {
    status: 400,
    body: { message: BINDING_FAILED_MESSAGE },
  });

  router = renderApp(`${BINDING_PATH}?${GOOGLE_RESULT}`);

  await waitFor(() => expect(getToasts()).toEqual([["alert", BINDING_FAILED_MESSAGE]]));
  await expectBindingUnchanged();
});

test("[ACCT-R12.5] logs in first, then shows the binding failure for another person's link", async () => {
  const bindingUrl = `${BINDING_PATH}?${GOOGLE_RESULT}`;
  stubLoginState(backend, null);
  backend.on("post", "account/change-binding", {
    status: 400,
    body: { message: BINDING_FAILED_MESSAGE },
  });
  backend.on("post", "account/google-login", () => {
    stubLoginState(backend, ACCOUNT);
    return { body: {} };
  });

  router = renderApp(bindingUrl);
  expect(await screen.findByText("歡迎頁")).toBeInTheDocument();
  expect(backend.requestsTo("post", "account/change-binding")).toEqual([]);
  // The user logs in with their own Google account in the same tab.
  await openUrl("/login?code=own-code&state=own-state");

  await waitFor(() => expect(getToasts()).toEqual([["alert", BINDING_FAILED_MESSAGE]]));
  await expectBindingUnchanged();
  expect(backend.requestsTo("post", "account/change-binding")[0].body).toMatchObject({
    code: "google-code",
    state: "google-state",
  });
});

test("[ACCT-R12.6] refreshes the expired access token and binds the Google account", async () => {
  let isFirstAttempt = true;
  backend.on("post", "account/change-binding", () => {
    if (isFirstAttempt) {
      isFirstAttempt = false;
      return { status: 401 };
    }
    stubLoginState(backend, REBOUND_ACCOUNT);
    return { body: REBOUND_ACCOUNT };
  });
  backend.on("get", "account/me?check_session=1", { status: 401 });
  backend.on("post", "account/refresh-token", {});

  router = renderApp(`${BINDING_PATH}?${GOOGLE_RESULT}`);

  expect(await screen.findByText(REBOUND_ACCOUNT.email)).toBeInTheDocument();
  await waitFor(() => expect(getToasts()).toEqual([["status", "成功綁定"]]));
  expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(1);
  const [first, retry] = backend.requestsTo("post", "account/change-binding");
  expect(retry.body).toEqual(first.body);
});

test("[ACCT-R14.2] shows no error when the user cancels at Google", async () => {
  router = renderApp(`${BINDING_PATH}?error=access_denied&state=google-state`);

  await expectBindingUnchanged();
  expect(getToasts()).toEqual([]);
  expect(backend.requestsTo("post", "account/change-binding")).toEqual([]);
});
