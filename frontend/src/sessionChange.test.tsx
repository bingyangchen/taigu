// This test has a file of its own: it loads `index.tsx`, which renders the app into
// `#root` and listens on `window` for as long as the file runs.
// Loads the app's modules before the test starts, so the test's own load of
// `index.tsx` below does not spend its time compiling them.
import "./appRouter";

import { screen } from "@testing-library/react";
import { Outlet } from "react-router-dom";
import { expect, onTestFinished, test, vi } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "./testing/account";
import { stubFetch } from "./testing/fetch";
import { recordPageExits } from "./testing/pageExit";
import { SESSION_VERSION_KEY } from "./utils/session";

vi.mock("@fontsource-variable/chiron-goround-tc", () => ({}));
vi.mock("./styles/base/index.scss", () => ({}));

// Stand-ins for the pages, which would send requests of their own.
vi.mock("./pages/Welcome/Welcome", () => ({ default: () => <p>歡迎頁</p> }));
vi.mock("./pages/Main/Main", () => ({ default: () => <Outlet /> }));
vi.mock("./pages/Main/Dashboard/Dashboard", () => ({ default: () => <p>儀表板</p> }));

test("[ACCT-R17.1, ACCT-R17.2] drops account A's data in another open tab and sends it to the login page when one tab clears it", async () => {
  const pageExits = recordPageExits();
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  window.history.pushState(null, "", "/");
  const root = document.createElement("div");
  root.id = "root";
  document.body.append(root);
  onTestFinished(() => root.remove());

  // This tab loads the app as the browser does, and shows account A's data.
  vi.resetModules();
  await import("./index");
  const { store } = await import("./redux/store");
  const { fakeAddToFavorites } = await import("./redux/slices/MemoSlice");
  expect(await screen.findByText("儀表板")).toBeInTheDocument();
  store.dispatch(fakeAddToFavorites("2330"));

  // Another tab logs out or finds the login ended, and starts a new session version,
  // which the browser reports to this tab.
  localStorage.setItem(SESSION_VERSION_KEY, crypto.randomUUID());
  window.dispatchEvent(new StorageEvent("storage", { key: SESSION_VERSION_KEY }));

  expect(store.getState().memo.favorites).toEqual([]);
  expect(pageExits).toEqual(["/login"]);
});
