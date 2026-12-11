import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { store } from "../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../testing/account";
import { renderApp } from "../testing/app";
import { reloadApp } from "../testing/appEnvironment";
import { stubEmptyAccountData } from "../testing/emptyAccount";
import { type FetchStub, stubFetch } from "../testing/fetch";
import { getCurrentPath } from "../testing/router";
import { DESKTOP, mockViewport } from "../testing/viewport";

const user = userEvent.setup({ delay: null });

// jsdom has no element scrolling, which the pages use to restore their positions.
Element.prototype.scrollTo = () => {};

let visibilityState: Document["visibilityState"] = "visible";

beforeEach(() => {
  mockViewport(DESKTOP);

  // The cookie the backend sets with the account; write requests carry it.
  document.cookie = "csrftoken=test-csrf-token";
  visibilityState = "visible";
  vi.spyOn(Document.prototype, "visibilityState", "get").mockImplementation(
    () => visibilityState,
  );
});

afterEach(() => {
  document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

/** The user switches to another tab or app, then back to Taigu. */
function returnToPage(): void {
  act(() => {
    visibilityState = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    visibilityState = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function getOpenSessionPlatforms(backend: FetchStub): unknown[] {
  return backend
    .requestsTo("post", "account/open-session")
    .map((request) => (request.body as { platform: string }).platform);
}

async function stubLoggedInBackend(): Promise<FetchStub> {
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  await stubEmptyAccountData(backend);
  return backend;
}

/** Leaves the time for every request that the last action started to end. */
async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
}

/** Waits until the dashboard has loaded the account's records, which load last. */
async function expectDashboard(backend: FetchStub): Promise<void> {
  expect(await screen.findByText("年化報酬率")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/");
  await waitFor(() =>
    expect(backend.requestsTo("get", "trade-records")).not.toEqual([]),
  );
  await settle();
}

test("[USAGE-R1.1] records the web when the dashboard opens in a browser tab", async () => {
  const backend = await stubLoggedInBackend();

  renderApp("/");

  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));
});

test("[USAGE-R1.2] records the PWA when the dashboard opens in the PWA", async () => {
  mockViewport({ ...DESKTOP, isPWA: true });
  const backend = await stubLoggedInBackend();

  renderApp("/");

  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["pwa"]));
});

test("[USAGE-R1.3] records the web when the settings page opens directly", async () => {
  const backend = await stubLoggedInBackend();

  renderApp("/settings");

  expect(await screen.findByText("問題回報")).toBeInTheDocument();
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));
});

test("[USAGE-R1.4] records the web once the login leads to the dashboard", async () => {
  const backend = stubFetch();
  stubLoginState(backend, null);
  await stubEmptyAccountData(backend);
  backend.on("post", "account/google-login", () => {
    stubLoginState(backend, TEST_ACCOUNT);
    return {};
  });
  renderApp("/");
  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));
  await user.click(
    within(await screen.findByRole("banner")).getByRole("link", { name: "登入" }),
  );
  expect(getCurrentPath()).toBe("/login");

  // Google sends the browser back to the login page with its code.
  window.history.pushState(null, "", "/login?code=google-code&state=google-state");
  await reloadApp();

  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));
});

test("[USAGE-R1.7] records the web when the user returns to the tab", async () => {
  const backend = await stubLoggedInBackend();
  renderApp("/");
  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));

  returnToPage();

  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web", "web"]));
});

test("[USAGE-R1.8] records the web when the user moves to another page", async () => {
  const backend = await stubLoggedInBackend();
  renderApp("/");
  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));

  await user.click(screen.getByRole("link", { name: "市場" }));

  expect(getCurrentPath()).toBe("/market");
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web", "web"]));
});

test("[USAGE-R1.10] records nothing on a page that needs no login", async () => {
  const backend = await stubLoggedInBackend();

  renderApp("/privacy-policy");
  expect(
    await screen.findByRole("heading", { level: 1, name: "隱私權政策" }),
  ).toBeInTheDocument();
  returnToPage();
  await settle();

  expect(getOpenSessionPlatforms(backend)).toEqual([]);
});

test("[USAGE-R1.11] shows no error when the backend cannot be reached on return", async () => {
  const backend = stubFetch("network-error");
  stubLoginState(backend, TEST_ACCOUNT);
  await stubEmptyAccountData(backend);
  renderApp("/");
  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));
  await settle();
  const answeredRequests = [...backend.requests];
  for (const { method, path, query } of answeredRequests) {
    backend.on(method, query.size > 0 ? `${path}?${query}` : path, "network-error");
  }

  returnToPage();
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web", "web"]));
  await settle();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(store.getState().toast.toasts).toEqual([]);
  await expectDashboard(backend);
});

test("[USAGE-R1.12] records the PWA when the user returns to the PWA", async () => {
  mockViewport({ ...DESKTOP, isPWA: true });
  const backend = await stubLoggedInBackend();
  renderApp("/");
  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["pwa"]));

  returnToPage();

  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["pwa", "pwa"]));
});

test("[USAGE-R1.13] records the web on the next page after a failed record", async () => {
  const backend = await stubLoggedInBackend();
  renderApp("/");
  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));
  backend.on("post", "account/open-session", "network-error");
  returnToPage();
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web", "web"]));
  await settle();

  backend.on("post", "account/open-session", {});
  await user.click(screen.getByRole("link", { name: "市場" }));

  await waitFor(() =>
    expect(getOpenSessionPlatforms(backend)).toEqual(["web", "web", "web"]),
  );
  await settle();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("[USAGE-R1.14] returns to the page after the login ends while the tab is hidden", async () => {
  const backend = await stubLoggedInBackend();
  renderApp("/settings");
  expect(await screen.findByText("問題回報")).toBeInTheDocument();
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));

  // Both tokens have expired.
  stubLoginState(backend, null);
  backend.on("get", "account/me?check_session=1", { status: 401 });
  backend.on("post", "account/open-session", { status: 401 });
  returnToPage();

  await waitFor(() => expect(window.location.pathname).toBe("/welcome"));
  expect(store.getState().toast.toasts).toEqual([]);
  // The welcome page loads anew, as the reload that ended the login does.
  await reloadApp();
  const header = await screen.findByRole("banner");
  expect(getCurrentPath()).toBe("/welcome");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  backend.on("post", "account/google-login", () => {
    stubLoginState(backend, TEST_ACCOUNT);
    backend.on("post", "account/open-session", {});
    return {};
  });
  await user.click(within(header).getByRole("link", { name: "登入" }));
  window.history.pushState(null, "", "/login?code=google-code&state=google-state");
  await reloadApp();

  await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
  expect(await screen.findByText("問題回報")).toBeInTheDocument();
});

function stubAdminData(backend: FetchStub): void {
  const pending = () => new Promise<never>(() => {});
  for (const endpoint of [
    "admin/usage",
    "admin/usage/daily",
    "admin/subscriptions",
    "admin/issue-reports/unhandled-count",
  ]) {
    backend.on("get", endpoint, pending);
  }
}

test("[USAGE-R1.15] records nothing in the admin pages", async () => {
  const backend = stubFetch();
  stubLoginState(backend, { ...TEST_ACCOUNT, is_superuser: true });
  stubAdminData(backend);

  renderApp("/admin/usage");
  await user.click(await screen.findByRole("link", { name: "訂閱" }));
  expect(getCurrentPath()).toBe("/admin/subscriptions");
  returnToPage();
  await settle();

  expect(getOpenSessionPlatforms(backend)).toEqual([]);
});

test("[USAGE-R1.17] records the web on the way back from the admin pages", async () => {
  const backend = stubFetch();
  stubLoginState(backend, { ...TEST_ACCOUNT, is_superuser: true });
  await stubEmptyAccountData(backend);
  stubAdminData(backend);
  renderApp("/admin/usage");
  await settle();
  expect(getOpenSessionPlatforms(backend)).toEqual([]);

  await user.click(await screen.findByRole("link", { name: "回到 Taigu" }));

  await expectDashboard(backend);
  await waitFor(() => expect(getOpenSessionPlatforms(backend)).toEqual(["web"]));
});
