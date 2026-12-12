import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import { getIssueReportsLink, makeReport, openAdmin } from "../../../testing/admin";
import type { FetchStub, StubbedResponse } from "../../../testing/fetch";
import type { AdminIssueReport } from "../../../types";
import styles from "./IssueReports.module.scss";

const user = userEvent.setup();

const getItems = (): HTMLElement[] => screen.queryAllByRole("listitem");

/** The report's check button, whichever way it is marked. */
const getCheckButton = (item: HTMLElement): HTMLElement =>
  within(item).getByRole("button", { name: /^(標記為已處理|改回未處理)$/u });

const findItem = async (email: string): Promise<HTMLElement> =>
  (await screen.findByText(email)).closest("li") as HTMLElement;

async function openIssueReports(
  reports: AdminIssueReport[],
  { unhandledCount = reports.length, nextCursor = null as string | null } = {},
): Promise<FetchStub> {
  const { backend } = openAdmin("/admin/issue-reports", {
    unhandledReports: { reports, next_cursor: nextCursor },
    unhandledCount: { body: { count: unhandledCount } },
  });
  await screen.findByRole("heading", { name: "問題回報" });
  if (reports.length > 0) await findItem(reports[0].email);
  return backend;
}

/** Answers the reports of the 「全部」 filter. */
function stubAllFilter(backend: FetchStub, reports: AdminIssueReport[]): void {
  backend.on("get", "admin/issue-reports?filter=all", {
    body: { reports, next_cursor: null },
  });
}

function answerMark(
  backend: FetchStub,
  report: AdminIssueReport,
  response: StubbedResponse | (() => Promise<StubbedResponse>),
): void {
  backend.on("post", `admin/issue-reports/${report.id}/handled`, response);
}

test("[ADMIN-R12.1] lists the unhandled reports, newest first", async () => {
  const reports = [makeReport(3), makeReport(2), makeReport(1)];
  await openIssueReports(reports);

  expect(getItems().map((item) => within(item).getByText(/@/u).textContent)).toEqual([
    "user3@example.com",
    "user2@example.com",
    "user1@example.com",
  ]);
  for (const item of getItems()) {
    expect(
      within(item).getByRole("button", { name: "標記為已處理" }),
    ).toBeInTheDocument();
  }
  expect(screen.queryByRole("button", { name: "載入更多" })).not.toBeInTheDocument();
});

test("[ADMIN-R12.2] lists every report under 「全部」", async () => {
  const reports = [
    makeReport(5),
    makeReport(4, { is_handled: true }),
    makeReport(3),
    makeReport(2, { is_handled: true }),
    makeReport(1),
  ];
  const backend = await openIssueReports(
    reports.filter((report) => !report.is_handled),
  );
  stubAllFilter(backend, reports);

  await user.click(screen.getByRole("tab", { name: "全部" }));

  await findItem("user4@example.com");
  expect(
    getItems().map((item) => {
      const check = getCheckButton(item);
      return [
        within(item).getByText(/@/u).textContent,
        check.getAttribute("aria-label"),
        check.classList.contains(styles.checked),
      ];
    }),
  ).toEqual([
    ["user5@example.com", "標記為已處理", false],
    ["user4@example.com", "改回未處理", true],
    ["user3@example.com", "標記為已處理", false],
    ["user2@example.com", "改回未處理", true],
    ["user1@example.com", "標記為已處理", false],
  ]);
});

test("[ADMIN-R12.3] loads the next 10 reports", async () => {
  const reports = Array.from({ length: 15 }, (_, i) => makeReport(15 - i));
  const backend = await openIssueReports(reports.slice(0, 10), {
    unhandledCount: 15,
    nextCursor: "cursor-10",
  });
  backend.on("get", "admin/issue-reports?filter=unhandled&cursor=cursor-10", {
    body: { reports: reports.slice(10), next_cursor: null },
  });
  expect(getItems()).toHaveLength(10);

  await user.click(screen.getByRole("button", { name: "載入更多" }));

  await findItem("user1@example.com");
  expect(getItems()).toHaveLength(15);
  expect(screen.queryByRole("button", { name: "載入更多" })).not.toBeInTheDocument();
});

test("[ADMIN-R12.6] shows the body as plain text", async () => {
  await openIssueReports([makeReport(1, { body: "<b>粗體</b>" })]);

  const item = await findItem("user1@example.com");
  expect(within(item).getByText("<b>粗體</b>")).toBeInTheDocument();
  expect(item.querySelector("b")).toBeNull();
});

test("[ADMIN-R12.7] writes that the platform and the User-Agent were not recorded", async () => {
  await openIssueReports([makeReport(1, { platform: null, user_agent: null })]);
  const item = await findItem("user1@example.com");
  expect(within(item).getByText("平台未記錄")).toBeInTheDocument();

  await user.click(within(item).getByRole("button", { name: "顯示 User-Agent" }));

  expect(within(item).getByText("User-Agent 未記錄")).toBeInTheDocument();
});

test("[ADMIN-R12.8] expands and collapses a body longer than 4 lines", async () => {
  // jsdom has no layout, so the body measures 20px a line, clamped to 4 lines.
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return (this.textContent ?? "").split("\n").length * 20;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(80);
  const body = Array.from({ length: 10 }, (_, i) => `第 ${i + 1} 行`).join("\n");
  const report = makeReport(1, { body });
  await openIssueReports([report]);
  const item = await findItem("user1@example.com");
  const bodyText = within(item).getByText(/^第 1 行/u);
  const userAgent = report.user_agent as string;
  expect(bodyText).toHaveClass(styles.clamped);
  expect(within(item).queryByText(userAgent)).not.toBeInTheDocument();

  await user.click(within(item).getByRole("button", { name: "展開全文與 User-Agent" }));

  expect(bodyText).not.toHaveClass(styles.clamped);
  expect(within(item).getByText(userAgent)).toBeInTheDocument();
  const collapse = within(item).getByRole("button", { name: "收合" });
  expect(collapse).toHaveAttribute("aria-expanded", "true");

  await user.click(collapse);

  expect(bodyText).toHaveClass(styles.clamped);
  expect(within(item).queryByText(userAgent)).not.toBeInTheDocument();
  expect(
    within(item).getByRole("button", { name: "展開全文與 User-Agent" }),
  ).toHaveAttribute("aria-expanded", "false");
});

test("[ADMIN-R13.1] marks a report as handled", async () => {
  const reports = [makeReport(3), makeReport(2), makeReport(1)];
  const backend = await openIssueReports(reports);
  answerMark(backend, reports[0], {
    body: { report: { ...reports[0], is_handled: true }, unhandled_count: 2 },
  });
  expect(getIssueReportsLink()).toHaveAccessibleName("問題回報，未處理 3 則");

  const top = await findItem("user3@example.com");
  await user.click(within(top).getByRole("button", { name: "標記為已處理" }));

  expect(await screen.findByRole("status")).toHaveTextContent("已標記為已處理。");
  expect(top).not.toBeInTheDocument();
  expect(getItems()).toHaveLength(2);
  expect(getIssueReportsLink()).toHaveAccessibleName("問題回報，未處理 2 則");
  expect(
    backend.requestsTo("post", `admin/issue-reports/${reports[0].id}/handled`)[0].body,
  ).toEqual({ is_handled: "true" });
});

test("[ADMIN-R13.2] marks a handled report as unhandled again", async () => {
  const handled = makeReport(1, { is_handled: true });
  const unhandled = [makeReport(3), makeReport(2)];
  const backend = await openIssueReports(unhandled);
  stubAllFilter(backend, [...unhandled, handled]);
  answerMark(backend, handled, {
    body: { report: { ...handled, is_handled: false }, unhandled_count: 3 },
  });
  await user.click(screen.getByRole("tab", { name: "全部" }));
  const item = await findItem("user1@example.com");
  expect(getCheckButton(item)).toHaveClass(styles.checked);

  await user.click(within(item).getByRole("button", { name: "改回未處理" }));

  expect(await screen.findByRole("status")).toHaveTextContent("已改回未處理。");
  expect(getCheckButton(item)).toHaveAccessibleName("標記為已處理");
  expect(getCheckButton(item)).not.toHaveClass(styles.checked);
  expect(getIssueReportsLink()).toHaveAccessibleName("問題回報，未處理 3 則");
});

test("[ADMIN-R13.4] keeps the report when the backend cannot be reached", async () => {
  const reports = [makeReport(2), makeReport(1)];
  const backend = await openIssueReports(reports);
  answerMark(backend, reports[0], "network-error");
  const item = await findItem("user2@example.com");

  await user.click(within(item).getByRole("button", { name: "標記為已處理" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "無法更新這則問題回報，請稍後再試。",
  );
  expect(item).toBeInTheDocument();
  expect(getCheckButton(item)).toHaveAccessibleName("標記為已處理");
  expect(getCheckButton(item)).not.toHaveClass(styles.checked);
  expect(getIssueReportsLink()).toHaveAccessibleName("問題回報，未處理 2 則");
});

test("[ADMIN-R13.6] ignores a second click before the backend answers", async () => {
  const report = makeReport(1);
  const backend = await openIssueReports([report]);
  stubAllFilter(backend, [report]);
  let answer: (response: StubbedResponse) => void = () => {};
  answerMark(
    backend,
    report,
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await user.click(screen.getByRole("tab", { name: "全部" }));
  const item = await findItem("user1@example.com");
  const button = within(item).getByRole("button", { name: "標記為已處理" });

  await user.click(button);
  expect(button).toHaveAttribute("aria-busy", "true");
  expect(button).toHaveAttribute("aria-disabled", "true");
  await user.click(button);
  answer({ body: { report: { ...report, is_handled: true }, unhandled_count: 0 } });

  expect(await screen.findByRole("status")).toHaveTextContent("已標記為已處理。");
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(getCheckButton(item)).toHaveAccessibleName("改回未處理");
  expect(getCheckButton(item)).toHaveClass(styles.checked);
  expect(getCheckButton(item)).not.toHaveAttribute("aria-busy");
  expect(
    backend.requestsTo("post", `admin/issue-reports/${report.id}/handled`),
  ).toHaveLength(1);
});

test("[ADMIN-R13.7] empties the list and the count with the last unhandled report", async () => {
  const report = makeReport(1);
  const backend = await openIssueReports([report]);
  answerMark(backend, report, {
    body: { report: { ...report, is_handled: true }, unhandled_count: 0 },
  });
  expect(getIssueReportsLink()).toHaveAccessibleName("問題回報，未處理 1 則");

  await user.click(screen.getByRole("button", { name: "標記為已處理" }));

  expect(await screen.findByRole("status")).toHaveTextContent("已標記為已處理。");
  expect(getItems()).toEqual([]);
  expect(screen.getByText("沒有未處理的問題回報。")).toBeInTheDocument();
  expect(getIssueReportsLink()).toHaveAccessibleName("問題回報");
});
