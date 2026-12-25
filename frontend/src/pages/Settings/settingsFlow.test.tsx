import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import MD5 from "crypto-js/md5";
import { type DataRouter, Outlet } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { fetchAccountInfo } from "../../redux/slices/AccountSlice";
import { store } from "../../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../../testing/account";
import { expectAccountDataCleared, leaveAccountData } from "../../testing/accountData";
import { getSettingsAvatar } from "../../testing/accountScreens";
import { endRipples } from "../../testing/animation";
import { renderApp } from "../../testing/app";
import { type FetchStub, holdAnswer, stubFetch } from "../../testing/fetch";
import {
  answerLogout,
  expectLoggedOut,
  logOut,
  openLogoutDialog,
} from "../../testing/logout";
import { getCurrentPath, pressBack } from "../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import type { Account } from "../../types";

// Stand-ins for the pages outside the settings, which would send requests of their
// own, so a test reads which page the router drew.
vi.mock("../Welcome/Welcome", () => ({ default: () => <p>歡迎頁</p> }));
vi.mock("../Main/Main", () => ({ default: () => <Outlet /> }));
vi.mock("../Main/Dashboard/Dashboard", () => ({ default: () => <p>儀表板</p> }));

const GOOGLE_ACCOUNT: Account = {
  ...TEST_ACCOUNT,
  email: "google@example.com",
  username: "Google 使用者",
  avatar_url: "https://example.com/google_avatar.jpg",
};

let backend: FetchStub;
let router: DataRouter;

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  backend = stubFetch();
});

async function openSettings(account: Account = TEST_ACCOUNT): Promise<void> {
  stubLoginState(backend, account);
  router = renderApp("/settings");
  expect(await screen.findByText(account.email)).toBeInTheDocument();
}

async function clickRow(name: string | RegExp): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name }));
  endRipples();
}

test("[ACCT-R2.1, ACCT-R2.2] shows the account's avatar, name and Email", async () => {
  await openSettings({ ...GOOGLE_ACCOUNT, username: TEST_ACCOUNT.username });

  expect(getSettingsAvatar(TEST_ACCOUNT.username)).toHaveAttribute(
    "src",
    GOOGLE_ACCOUNT.avatar_url,
  );
  expect(
    screen.getByRole("button", { name: TEST_ACCOUNT.username }),
  ).toBeInTheDocument();
  expect(screen.getByText(GOOGLE_ACCOUNT.email)).toBeInTheDocument();
});

test("[ACCT-R15.4] shows the default avatar when the account has none", async () => {
  // The backend answers null whether Google's avatar was missing or empty.
  await openSettings({ ...TEST_ACCOUNT, avatar_url: null });

  expect(getSettingsAvatar(TEST_ACCOUNT.username)).not.toHaveAttribute("src");
});

describe("ACCT-R8 overview", () => {
  const TRIAL_ACCOUNT: Account = {
    ...GOOGLE_ACCOUNT,
    username: TEST_ACCOUNT.username,
    subscription: { plan: "standard", market_refresh_interval_seconds: 30 },
  };

  test.each([
    [TEST_ACCOUNT.username, "/settings/user-info"],
    [/Email/, "/settings/account-binding"],
    ["資料控制", "/settings/data-controls"],
    [/目前方案/, "/settings/current-plan"],
  ])(
    "[ACCT-R8.1] shows the account and the plan, and %s opens %s",
    async (rowName, path) => {
      backend.on(
        "get",
        `https://www.gravatar.com/avatar/${MD5(TRIAL_ACCOUNT.email).toString()}`,
        { status: 404 },
      );
      backend.on("get", "billing/subscription", () => new Promise(() => {}));
      backend.on("get", "cash-dividends", () => new Promise(() => {}));
      await openSettings(TRIAL_ACCOUNT);

      expect(getSettingsAvatar(TEST_ACCOUNT.username)).toHaveAttribute(
        "src",
        TRIAL_ACCOUNT.avatar_url,
      );
      expect(screen.getByText(TRIAL_ACCOUNT.email)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "目前方案 Standard" }),
      ).toBeInTheDocument();
      for (const entry of ["隱私權政策", "服務條款", "問題回報", "登出"]) {
        expect(screen.getByRole("button", { name: entry })).toBeInTheDocument();
      }

      await clickRow(rowName);

      await waitFor(() => expect(getCurrentPath()).toBe(path));
    },
  );

  test("[ACCT-R8.2] opens the welcome page from the logo and comes back logged in", async () => {
    await openSettings();

    fireEvent.click(screen.getByRole("link", { name: "前往 Taigu 介紹頁" }));

    expect(await screen.findByText("歡迎頁")).toBeInTheDocument();
    expect(getCurrentPath()).toBe("/welcome");

    await pressBack();

    expect(await screen.findByText(TEST_ACCOUNT.email)).toBeInTheDocument();
    expect(getCurrentPath()).toBe("/settings");
    expect(backend.requestsTo("post", "account/logout")).toEqual([]);
  });
});

describe("logout", () => {
  test("[ACCT-R7.1] logs out, clears the account data and goes to the login page", async () => {
    await leaveAccountData(store);
    answerLogout(backend);
    await openSettings();

    await logOut(router);

    expect(getCurrentPath()).toBe("/login");
    expect(backend.requestsTo("post", "account/logout")).toHaveLength(1);
    await expectAccountDataCleared(store);
    await expectLoggedOut();
  });

  test("[ACCT-R7.2] stays logged in on the settings page when the logout is canceled", async () => {
    await openSettings();
    const dialog = await openLogoutDialog();

    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getCurrentPath()).toBe("/settings");
    expect(screen.getByText(TEST_ACCOUNT.email)).toBeInTheDocument();
    expect(backend.requestsTo("post", "account/logout")).toEqual([]);
  });

  test("shows the logout button as busy only while it logs out", async () => {
    await openSettings();
    const answerAccount = holdAnswer(backend, "get", "account/me");
    act(() => void store.dispatch(fetchAccountInfo()));
    const dialog = await openLogoutDialog();
    const logoutButton = within(dialog).getByRole("button", { name: "登出" });
    expect(logoutButton).not.toHaveAttribute("aria-busy");
    await answerAccount({ body: TEST_ACCOUNT });

    const answerLogoutRequest = holdAnswer(backend, "post", "account/logout");
    fireEvent.click(logoutButton);
    expect(logoutButton).toHaveAttribute("aria-busy", "true");
    fireEvent.click(logoutButton);
    stubLoginState(backend, null);
    await answerLogoutRequest({ body: {} });

    await waitFor(() => expect(getCurrentPath()).toBe("/login"));
    expect(backend.requestsTo("post", "account/logout")).toHaveLength(1);
  });

  test("[ACCT-R16.7] gets a new CSRF token and sends the logout again", async () => {
    await leaveAccountData(store);
    await openSettings();
    let isFirstAttempt = true;
    backend.on("post", "account/logout", () => {
      if (isFirstAttempt) {
        isFirstAttempt = false;
        return { status: 403, body: { code: "CSRF_TOKEN_RECOVERABLE" } };
      }
      stubLoginState(backend, null);
      return { body: {} };
    });
    backend.on("get", "account/csrf-token", {});

    await logOut(router);

    expect(getCurrentPath()).toBe("/login");
    expect(backend.requestsTo("get", "account/csrf-token")).toHaveLength(1);
    expect(backend.requestsTo("post", "account/logout")).toHaveLength(2);
    await expectAccountDataCleared(store);
    await expectLoggedOut();
  });
});
