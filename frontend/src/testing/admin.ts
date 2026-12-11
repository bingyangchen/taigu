// For tests of the admin console: a superuser, the backend's admin responses, a way
// to open a console page in the whole app, and readers of what the console shows.

import { screen, within } from "@testing-library/react";
import type { EChartsOption, TooltipComponentOption } from "echarts";
import type { DataRouter } from "react-router-dom";
import { onTestFinished } from "vitest";

import type {
  Account,
  AdminIssueReport,
  DailyUsage,
  IssueReportsResponse,
  SubscriptionsResponse,
  UsageResponse,
} from "../types";
import { stubLoginState, TEST_ACCOUNT } from "./account";
import { renderApp } from "./app";
import { type FetchStub, type Responder, stubFetch } from "./fetch";
import { DESKTOP, mockViewport, type Viewport } from "./viewport";

// `router.tsx` imports the console with `React.lazy`, so the test runner transforms
// and evaluates the console's modules the first time a test opens it. That takes about
// a second, more under load, and counts against Testing Library's 1-second waits.
// Importing it here, before any test starts, keeps it out of them. This must import
// the same module as that `React.lazy`, and every module behind its own lazy boundary.
await import("../pages/Admin/Admin");

export const SUPERUSER_ACCOUNT: Account = { ...TEST_ACCOUNT, is_superuser: true };

/**
 * `admin/usage` with a summary but no daily counts and no retention, so the page
 * draws no chart and no table.
 */
export const USAGE_WITHOUT_DAYS: UsageResponse = {
  recording_started_on: "2026-11-01",
  summary: {
    yesterday: "2026-12-09",
    compared_with: "2026-12-02",
    dau: { value: 2, change: 0 },
    wau: { value: 9, change: 0 },
    mau: { value: 20, change: 0 },
    registered: { value: 412, change: 15 },
  },
  days: [],
  retention: [],
};

export const EMPTY_SUBSCRIPTIONS: SubscriptionsResponse = {
  statuses: { trialing: 0, auto_renewing: 0, auto_renewal_stopped: 0, unsubscribed: 0 },
  whitelisted: 0,
  trial_conversions: [],
  monthly_payments: [],
};

/**
 * The days from `first` to `last` ("YYYY-MM-DD", both included), as `admin/usage`
 * sends them, with the counts `makeCounts` gives each day.
 */
export function makeDays(
  first: string,
  last: string,
  makeCounts: (date: string) => Partial<Omit<DailyUsage, "date">> = () => ({}),
): DailyUsage[] {
  const days: DailyUsage[] = [];
  const end = new Date(`${last}T00:00:00Z`);
  for (let day = new Date(`${first}T00:00:00Z`); day <= end; ) {
    const date = day.toISOString().slice(0, 10);
    days.push({
      date,
      dau: 1,
      wau: 1,
      mau: 1,
      signups: 0,
      is_incomplete: false,
      ...makeCounts(date),
    });
    day = new Date(day.getTime() + 24 * 60 * 60 * 1000);
  }
  return days;
}

/** An unhandled report from `user<id>@example.com`, sent from the PWA. */
export function makeReport(
  id: number,
  overrides: Partial<AdminIssueReport> = {},
): AdminIssueReport {
  return {
    id,
    email: `user${id}@example.com`,
    platform: "pwa",
    user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)",
    body: `第 ${id} 則回報`,
    created_at: "2026-12-09T08:00:00Z",
    is_handled: false,
    ...overrides,
  };
}

/** What the backend answers in place of the defaults of `stubAdminBackend`. */
export interface AdminResponses {
  /** The logged-in account; null for a logged-out user. */
  account?: Account | null;
  unhandledCount?: Responder;
  usage?: Responder;
  subscriptions?: Responder;

  /**
   * The first page of the 「未處理」 filter. Other filters and later pages have no
   * default, so a test that opens them answers them itself.
   */
  unhandledReports?: IssueReportsResponse;
}

/**
 * Answers the login and every read of the admin console as the backend does for a
 * superuser, with `responses` in place of the defaults: no report, no daily usage and
 * no subscription.
 */
export function stubAdminBackend(responses: AdminResponses = {}): FetchStub {
  const backend = stubFetch();
  stubLoginState(
    backend,
    responses.account === undefined ? SUPERUSER_ACCOUNT : responses.account,
  );
  backend.on(
    "get",
    "admin/issue-reports/unhandled-count",
    responses.unhandledCount ?? { body: { count: 0 } },
  );
  backend.on("get", "admin/usage", responses.usage ?? { body: USAGE_WITHOUT_DAYS });
  backend.on(
    "get",
    "admin/subscriptions",
    responses.subscriptions ?? { body: EMPTY_SUBSCRIPTIONS },
  );
  // This rule would also answer a later page, which carries a cursor too, so such a
  // request fails the test as a request without a response does, unless the test
  // answers it with a rule of its own.
  const unansweredPages: string[] = [];
  backend.on("get", "admin/issue-reports?filter=unhandled", (request) => {
    if (request.query.has("cursor")) {
      unansweredPages.push(`get ${request.path}?${request.query}`);
      throw new Error(
        `No response for the later page get ${request.path}?${request.query}`,
      );
    }
    return { body: responses.unhandledReports ?? { reports: [], next_cursor: null } };
  });
  onTestFinished(() => {
    if (unansweredPages.length > 0) {
      throw new Error(
        `stubAdminBackend had no response for: ${unansweredPages.join(", ")}`,
      );
    }
  });
  return backend;
}

/**
 * Opens `path` in the whole app on `viewport` (a desktop browser by default), with
 * the backend that `stubAdminBackend` makes from `responses`.
 */
export function openAdmin(
  path: string,
  responses: AdminResponses = {},
  viewport: Viewport = DESKTOP,
): {
  backend: FetchStub;
  router: DataRouter;
  resize: (next: Partial<Viewport>) => void;
} {
  const backend = stubAdminBackend(responses);
  const { resize } = mockViewport(viewport);
  return { backend, router: renderApp(path), resize };
}

export const getAdminNav = () =>
  within(screen.getByRole("navigation", { name: "後台" }));

/** The nav link of the issue reports, whose name carries the unhandled count. */
export const getIssueReportsLink = (): HTMLElement =>
  getAdminNav().getByRole("link", { name: /^問題回報/u });

/** The rows of the page's table below its header, each as the text of its cells. */
export function getTableRows(): string[][] {
  return within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent ?? ""),
    );
}

/** What the chart's tooltip shows when the pointer is on the point at `index`. */
export function getTooltipText(option: EChartsOption, index: number): string {
  const tooltip = option.tooltip as TooltipComponentOption;
  const formatter = tooltip.formatter as (params: { dataIndex: number }[]) => string;
  return formatter([{ dataIndex: index }]);
}
