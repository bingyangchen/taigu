import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, onTestFinished, test } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import { type FetchStub, stubFetch } from "../../../testing/fetch";
import { getCurrentPath, pressBack } from "../../../testing/router";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../../testing/viewport";

const user = userEvent.setup({ delay: null });

// jsdom has no element scrolling, which the settings page uses to restore its position.
Element.prototype.scrollTo = () => {};

const SENT_MESSAGE = "問題回報已送出，感謝你的回饋。";

beforeEach(() => {
  // The cookie the backend sets with the account; write requests carry it.
  document.cookie = "csrftoken=test-csrf-token";
});

afterEach(() => {
  document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

/** Opens the settings page of a logged-in user on `viewport`. */
async function openSettings(viewport: Viewport): Promise<FetchStub> {
  mockViewport(viewport);
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("post", "issue-reports", { body: { id: 1 } });
  renderApp("/settings");
  await screen.findByRole("button", { name: "問題回報" });
  await waitFor(() =>
    expect(backend.requestsTo("post", "account/open-session")).not.toEqual([]),
  );
  return backend;
}

async function clickIssueReportRow(): Promise<void> {
  await user.click(screen.getByRole("button", { name: "問題回報" }));
  endRipples();
}

/** Opens the issue report from the settings page, as a page or a modal by layout. */
async function openIssueReport(viewport: Viewport): Promise<FetchStub> {
  const backend = await openSettings(viewport);
  await clickIssueReportRow();
  return backend;
}

const getReportDialog = (): HTMLElement =>
  screen.getByRole("dialog", { name: "問題回報" });
const getSubmitButton = (): HTMLElement => screen.getByRole("button", { name: "送出" });
const getSentReports = (backend: FetchStub): unknown[] =>
  backend.requestsTo("post", "issue-reports").map((request) => request.body);

/** Sends the report, which the toast confirms once the backend has saved it. */
async function submitReport(): Promise<void> {
  await user.click(getSubmitButton());
  expect(await screen.findByRole("status")).toHaveTextContent(SENT_MESSAGE);
}

test("[ISSUE-R1.1] opens the issue report as a page in the narrow layout and as a modal in the wide one", async () => {
  await openIssueReport(PHONE_PORTRAIT);

  expect(getCurrentPath()).toBe("/settings/issue-report");
  expect(screen.getByRole("heading", { name: "問題回報" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox")).toHaveValue("");

  await openIssueReport(DESKTOP);

  expect(getCurrentPath()).toBe("/settings");
  expect(within(getReportDialog()).getByRole("textbox")).toHaveValue("");
});

test("[ISSUE-R2.1] keeps the send button off for a report of only spaces", async () => {
  const backend = await openIssueReport(DESKTOP);
  await user.type(screen.getByRole("textbox"), "  ");

  expect(getSubmitButton()).toBeDisabled();
  await user.click(getSubmitButton());

  expect(getReportDialog()).toBeInTheDocument();
  expect(getSentReports(backend)).toEqual([]);
});

test("[ISSUE-R2.2] keeps the send button off for a report over 5,000 characters", async () => {
  const backend = await openIssueReport(DESKTOP);
  await user.click(screen.getByRole("textbox"));
  await user.paste("測".repeat(5001));

  expect(getSubmitButton()).toBeDisabled();
  await user.click(getSubmitButton());

  expect(getReportDialog()).toBeInTheDocument();
  expect(getSentReports(backend)).toEqual([]);
});

test("[ISSUE-R2.3] sends a report of exactly 5,000 characters without the spaces around it", async () => {
  const backend = await openIssueReport(DESKTOP);
  await user.click(screen.getByRole("textbox"));
  await user.paste(`   ${"測".repeat(5000)}   `);

  expect(getSubmitButton()).toBeEnabled();
  await submitReport();

  expect(getSentReports(backend)).toEqual([
    { body: "測".repeat(5000), platform: "web" },
  ]);
});

test("[ISSUE-R3.1] sends the report from the page and returns to the settings page", async () => {
  const backend = await openIssueReport(PHONE_PORTRAIT);
  await user.type(screen.getByRole("textbox"), "點擊 Google 登入後畫面一直轉圈。");

  await submitReport();

  expect(getSentReports(backend)).toEqual([
    { body: "點擊 Google 登入後畫面一直轉圈。", platform: "web" },
  ]);
  await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

test("[ISSUE-R3.1] sends the report from the modal and closes it on the settings page", async () => {
  const backend = await openIssueReport(DESKTOP);
  await user.type(screen.getByRole("textbox"), "點擊 Google 登入後畫面一直轉圈。");

  await submitReport();

  expect(getSentReports(backend)).toEqual([
    { body: "點擊 Google 登入後畫面一直轉圈。", platform: "web" },
  ]);
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "問題回報" })).not.toBeInTheDocument(),
  );
  expect(getCurrentPath()).toBe("/settings");
});

test("[ISSUE-R3.2] sends the report without the spaces and line breaks around it", async () => {
  const backend = await openIssueReport(DESKTOP);

  await user.type(screen.getByRole("textbox"), "  第一行{Enter}第二行{Enter}{Enter}");
  await submitReport();

  expect(getSentReports(backend)).toEqual([
    { body: "第一行\n第二行", platform: "web" },
  ]);
});

test("[ISSUE-R3.3] sends the report from the PWA as the PWA", async () => {
  const backend = await openIssueReport({ ...PHONE_PORTRAIT, isPWA: true });
  await user.type(screen.getByRole("textbox"), "匯出的檔案打不開。");

  await submitReport();

  expect(getSentReports(backend)).toEqual([
    { body: "匯出的檔案打不開。", platform: "pwa" },
  ]);
});

/** Records the rejections that nothing handles until the test ends. */
function recordUnhandledRejections(): unknown[] {
  const rejections: unknown[] = [];
  const record = (reason: unknown): void => {
    rejections.push(reason);
  };
  process.on("unhandledRejection", record);
  onTestFinished(() => {
    process.off("unhandledRejection", record);
  });
  return rejections;
}

test("[ISSUE-R4.1] keeps the report when the backend cannot be reached", async () => {
  const backend = await openIssueReport(DESKTOP);
  backend.on("post", "issue-reports", "network-error");
  await user.type(screen.getByRole("textbox"), "測試網路中斷");
  const unhandledRejections = recordUnhandledRejections();

  await user.click(getSubmitButton());

  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(getReportDialog()).toBeInTheDocument();
  expect(screen.getByRole("textbox")).toHaveValue("測試網路中斷");
  await waitFor(() => expect(getSubmitButton()).toBeEnabled());

  // Node reports an unhandled rejection after the microtasks of the task it arose in.
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(unhandledRejections).toEqual([]);
});

const getBackButton = (): HTMLElement =>
  screen.getByRole("button", { name: "回帳號與設定" });
const queryDiscardDialog = (): HTMLElement | null =>
  screen.queryByRole("dialog", { name: "捨棄變更？" });

test("[ISSUE-R5.1] goes back without asking when the page holds only spaces and a line break", async () => {
  await openIssueReport(PHONE_PORTRAIT);
  await user.type(screen.getByRole("textbox"), "  {Enter}");

  await user.click(getBackButton());

  await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
  expect(queryDiscardDialog()).not.toBeInTheDocument();
});

test("[ISSUE-R5.2] asks before leaving the page with content", async () => {
  await openIssueReport(PHONE_PORTRAIT);
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");

  await user.click(getBackButton());

  const dialog = screen.getByRole("dialog", { name: "捨棄變更？" });
  expect(dialog).toHaveAccessibleDescription("離開後，尚未送出的內容不會被儲存。");
  expect(within(dialog).getByRole("button", { name: "繼續編輯" })).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "捨棄變更" })).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/settings/issue-report");
});

test("[ISSUE-R5.3] stays on the page with its content after 繼續編輯", async () => {
  await openIssueReport(PHONE_PORTRAIT);
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");
  await user.click(getBackButton());

  await user.click(screen.getByRole("button", { name: "繼續編輯" }));

  expect(queryDiscardDialog()).not.toBeInTheDocument();
  expect(getCurrentPath()).toBe("/settings/issue-report");
  expect(screen.getByRole("textbox")).toHaveValue("畫面一直轉圈");
});

test("[ISSUE-R5.4] returns to the settings page without sending after 捨棄變更", async () => {
  const backend = await openIssueReport(PHONE_PORTRAIT);
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");
  await user.click(getBackButton());

  await user.click(screen.getByRole("button", { name: "捨棄變更" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(getSentReports(backend)).toEqual([]);
});

test("[ISSUE-R6.1] closes the modal without asking when it holds only spaces and a line break", async () => {
  const backend = await openIssueReport(DESKTOP);
  await user.type(screen.getByRole("textbox"), "  {Enter}");

  await user.click(within(getReportDialog()).getByRole("button", { name: "取消" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(getCurrentPath()).toBe("/settings");

  await clickIssueReportRow();
  await user.type(screen.getByRole("textbox"), "  {Enter}");
  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(getCurrentPath()).toBe("/settings");
  expect(getSentReports(backend)).toEqual([]);
});

test("[ISSUE-R6.2] asks before Escape closes a report with content", async () => {
  await openIssueReport(DESKTOP);
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");

  await user.keyboard("{Escape}");

  const confirmation = await screen.findByRole("dialog", { name: "捨棄變更？" });
  await user.click(within(confirmation).getByRole("button", { name: "繼續編輯" }));

  await waitFor(() => expect(queryDiscardDialog()).not.toBeInTheDocument());
  expect(getReportDialog()).toBeInTheDocument();
  expect(screen.getByRole("textbox")).toHaveValue("畫面一直轉圈");
  expect(getCurrentPath()).toBe("/settings");
});

test("[ISSUE-R6.3] asks before the browser's Back closes a modal with content", async () => {
  await openIssueReport(DESKTOP);
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");

  for (let attempt = 0; attempt < 2; attempt++) {
    await pressBack();
    const confirmation = await screen.findByRole("dialog", { name: "捨棄變更？" });
    await user.click(within(confirmation).getByRole("button", { name: "繼續編輯" }));

    await waitFor(() => expect(queryDiscardDialog()).not.toBeInTheDocument());
    expect(getReportDialog()).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("畫面一直轉圈");
    expect(getCurrentPath()).toBe("/settings");
  }
});

test("keeps editing when the user goes Back from 捨棄變更？", async () => {
  await openIssueReport(PHONE_PORTRAIT);
  await user.type(screen.getByRole("textbox"), "畫面一直轉圈");
  await user.click(getBackButton());
  expect(screen.getByRole("dialog", { name: "捨棄變更？" })).toBeInTheDocument();

  await pressBack();

  await waitFor(() => expect(queryDiscardDialog()).not.toBeInTheDocument());
  expect(screen.getByRole("textbox")).toHaveValue("畫面一直轉圈");
  expect(getCurrentPath()).toBe("/settings/issue-report");
});
