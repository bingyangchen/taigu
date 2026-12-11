import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Outlet } from "react-router-dom";
import { expect, test, vi } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../../testing/account";
import {
  makeReport,
  openAdmin,
  stubAdminBackend,
  SUPERUSER_ACCOUNT,
} from "../../testing/admin";
import { endRipples } from "../../testing/animation";
import { renderApp } from "../../testing/app";
import { reloadApp } from "../../testing/appEnvironment";
import { getCurrentPath, pressBack } from "../../testing/router";
import { DESKTOP, mockViewport } from "../../testing/viewport";

// Stand-ins for the dashboard's pages, which would send requests of their own, so a
// test reads that the router drew the dashboard.
vi.mock("../Main/Main", () => ({ default: () => <Outlet /> }));
vi.mock("../Main/Dashboard/Dashboard", () => ({ default: () => <p>儀表板</p> }));

const user = userEvent.setup();

const adminNav = () => within(screen.getByRole("navigation", { name: "後台" }));
const collapseButton = () => adminNav().getByRole("button", { name: /側邊欄/u });
const issueReportsLink = () => adminNav().getByRole("link", { name: /^問題回報/u });

async function expectUsagePage(): Promise<void> {
  expect(await screen.findByRole("heading", { name: "使用情況" })).toBeInTheDocument();
}

// In the collapsed sidebar a page's name shows only in a tooltip once its link takes
// focus.
async function expectNavShowsIconsOnly(iconsOnly: boolean): Promise<void> {
  const link = adminNav().getByRole("link", { name: "使用情況" });
  act(() => link.focus());
  if (iconsOnly) {
    expect(await screen.findByRole("tooltip", { name: "使用情況" })).toBeVisible();
  } else {
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  }
  act(() => link.blur());
}

test("[ADMIN-R1.1] opens the usage page from /admin", async () => {
  const { router } = openAdmin("/admin");

  await expectUsagePage();
  expect(getCurrentPath()).toBe("/admin/usage");

  // The redirect replaces /admin, so Back does not land on it again.
  expect(router.state.historyAction).toBe("REPLACE");
});

test("[ADMIN-R1.2] shows the 404 page to a user who is not a superuser", async () => {
  openAdmin("/admin/usage", { account: TEST_ACCOUNT });

  expect(
    await screen.findByRole("heading", { name: "找不到頁面" }),
  ).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/admin/usage");
  expect(screen.queryByRole("navigation", { name: "後台" })).not.toBeInTheDocument();
});

test("[ADMIN-R1.4] opens the console after the login it asked for", async () => {
  const backend = stubAdminBackend();
  stubLoginState(backend, null);
  mockViewport(DESKTOP);
  renderApp("/admin/usage");
  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));

  // Google sends the browser back to the login page of the same tab with a code.
  backend.on("post", "account/google-login", () => {
    stubLoginState(backend, SUPERUSER_ACCOUNT);
    return {};
  });
  window.history.pushState(null, "", "/login?code=google-code&state=google-state");
  await reloadApp();

  await expectUsagePage();
  expect(window.location.pathname).toBe("/admin/usage");
  expect(backend.requestsTo("post", "account/google-login")[0].body).toMatchObject({
    code: "google-code",
    state: "google-state",
  });
});

test("[ADMIN-R1.5] shows the 404 page on a reload after the superuser is revoked", async () => {
  const { backend } = openAdmin("/admin/usage");
  await expectUsagePage();

  backend.on("get", "account/me", { body: TEST_ACCOUNT });
  await reloadApp();

  expect(
    await screen.findByRole("heading", { name: "找不到頁面" }),
  ).toBeInTheDocument();
  expect(window.location.pathname).toBe("/admin/usage");
  expect(screen.queryByRole("heading", { name: "使用情況" })).not.toBeInTheDocument();
});

test("[ADMIN-R1.6] refreshes an expired access token and marks the report", async () => {
  const report = makeReport(1);
  const { backend } = openAdmin("/admin/issue-reports", {
    reports: { reports: [report], next_cursor: null },
    unhandledCount: { body: { count: 1 } },
  });
  const reportItem = await screen.findByText("user1@example.com");

  // The access token has expired: the backend answers 401 until it is refreshed.
  let hasRefreshed = false;
  backend.on("get", "account/me?check_session=1", { status: 401 });
  backend.on("post", "account/refresh-token", () => {
    hasRefreshed = true;
    return {};
  });
  backend.on("post", `admin/issue-reports/${report.id}/handled`, () =>
    hasRefreshed
      ? { body: { report: { ...report, is_handled: true }, unhandled_count: 0 } }
      : { status: 401 },
  );
  await user.click(screen.getByRole("button", { name: "標記為已處理" }));

  expect(await screen.findByRole("status")).toHaveTextContent("已標記為已處理。");
  expect(reportItem).not.toBeInTheDocument();
  expect(getCurrentPath()).toBe("/admin/issue-reports");
  expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(1);
  expect(backend.requestsTo("post", "account/logout")).toHaveLength(0);
});

function openSettings(account = SUPERUSER_ACCOUNT): void {
  stubAdminBackend({ account });
  mockViewport(DESKTOP);
  renderApp("/settings");
}

async function clickAdminRow(): Promise<void> {
  await screen.findByRole("heading", { name: "管理" });
  await user.click(screen.getByRole("button", { name: "後台" }));
  endRipples();
}

test("[ADMIN-R3.1] opens the console from the settings page", async () => {
  openSettings();

  await clickAdminRow();

  await expectUsagePage();
  expect(getCurrentPath()).toBe("/admin/usage");
});

test("[ADMIN-R3.2] has no admin block on the settings page of other users", async () => {
  openSettings(TEST_ACCOUNT);

  expect(await screen.findByRole("heading", { name: "關於" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "帳號" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "付款與方案" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "管理" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "後台" })).not.toBeInTheDocument();
});

test("[ADMIN-R3.3] goes back to the settings page from the console", async () => {
  openSettings();
  await clickAdminRow();
  await expectUsagePage();

  await pressBack();

  expect(getCurrentPath()).toBe("/settings");
  expect(await screen.findByRole("heading", { name: "管理" })).toBeInTheDocument();
});

test("[ADMIN-R4.1] marks the open page and counts the unhandled reports", async () => {
  openAdmin("/admin/usage", { unhandledCount: { body: { count: 3 } } });
  await expectUsagePage();

  expect(adminNav().getByRole("link", { name: "使用情況" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(
    await adminNav().findByRole("link", { name: "問題回報，未處理 3 則" }),
  ).toHaveTextContent("3");
});

test("[ADMIN-R4.2] shows no count without unhandled reports", async () => {
  openAdmin("/admin/usage", { unhandledCount: { body: { count: 0 } } });
  await expectUsagePage();

  expect(issueReportsLink()).toHaveAccessibleName("問題回報");
  expect(issueReportsLink()).toHaveTextContent(/^問題回報$/u);
});

test("[ADMIN-R4.3] goes back to the dashboard", async () => {
  openAdmin("/admin/subscriptions");
  expect(await screen.findByRole("heading", { name: "訂閱" })).toBeInTheDocument();

  await user.click(adminNav().getByRole("link", { name: "回到 Taigu" }));

  expect(getCurrentPath()).toBe("/");
  expect(await screen.findByText("儀表板")).toBeInTheDocument();
});

test("[ADMIN-R4.4] collapses the sidebar to icons and keeps the count", async () => {
  openAdmin("/admin/issue-reports", { unhandledCount: { body: { count: 3 } } });
  await screen.findByRole("heading", { name: "問題回報" });
  await adminNav().findByRole("link", { name: "問題回報，未處理 3 則" });
  expect(collapseButton()).toHaveAttribute("aria-expanded", "true");

  await user.click(collapseButton());

  expect(collapseButton()).toHaveAttribute("aria-expanded", "false");
  await expectNavShowsIconsOnly(true);
  expect(issueReportsLink()).toHaveAccessibleName("問題回報，未處理 3 則");
  expect(issueReportsLink()).toHaveTextContent("3");
});

test("[ADMIN-R4.5] keeps the sidebar collapsed in a new tab", async () => {
  openAdmin("/admin/usage");
  await expectUsagePage();
  await user.click(collapseButton());

  // A new tab of the same browser keeps localStorage and nothing else.
  sessionStorage.clear();
  await reloadApp();

  await expectUsagePage();
  expect(collapseButton()).toHaveAttribute("aria-expanded", "false");
  await expectNavShowsIconsOnly(true);
});

test("[ADMIN-R4.6] shows the page names while narrow and stays collapsed once wide", async () => {
  const { resize } = openAdmin("/admin/usage");
  await expectUsagePage();
  await user.click(collapseButton());

  act(() => resize({ width: 390, height: 844, canHover: false }));
  for (const name of ["使用情況", "訂閱", "問題回報"]) {
    expect(adminNav().getByRole("link", { name })).toHaveTextContent(name);
  }
  await expectNavShowsIconsOnly(false);

  act(() => resize(DESKTOP));
  expect(collapseButton()).toHaveAttribute("aria-expanded", "false");
  await expectNavShowsIconsOnly(true);
});

test("[ADMIN-R4.7] opens the sidebar expanded the first time", async () => {
  openAdmin("/admin/usage");
  await expectUsagePage();

  expect(collapseButton()).toHaveAttribute("aria-expanded", "true");
  await expectNavShowsIconsOnly(false);
  for (const name of ["使用情況", "訂閱", "問題回報"]) {
    expect(adminNav().getByRole("link", { name })).toHaveTextContent(name);
  }
});
