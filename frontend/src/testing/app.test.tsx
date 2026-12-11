import { act, screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";

import { pushToast } from "../redux/slices/ToastSlice";
import { store } from "../redux/store";
import Api from "../utils/api";
import { SESSION_VERSION_KEY } from "../utils/session";
import { stubLoginState } from "./account";
import { renderApp } from "./app";
import { reloadApp } from "./appEnvironment";
import { stubFetch } from "./fetch";
import { getCurrentPath, pressBack } from "./router";
import { mockViewport, PHONE_PORTRAIT } from "./viewport";

test("a logged-out user is sent to the welcome page", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubLoginState(stubFetch(), null);
  renderApp("/settings");
  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));
  // Clearing the account data started a new session, which the next test checks.
  expect(localStorage.getItem(SESSION_VERSION_KEY)).toBeTruthy();
});

// The logout above leaves a new session version, which the reset must accept as a
// newly loaded document does, or `Api` refuses every request of this test.
test("the next test's requests still reach the backend after a logout", async () => {
  const backend = stubFetch();
  backend.on("get", "market/company-names", { body: {} });
  await Api.sendRequest("market/company-names", "get");
  expect(backend.requestsTo("get", "market/company-names")).toHaveLength(1);
});

test("a reload starts the app anew on the same history entry", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubLoginState(stubFetch(), null);
  const router = renderApp("/welcome");
  await act(() => router.navigate("/login"));
  await act(() => store.dispatch(pushToast({ type: "success", text: "提示" })));
  sessionStorage.setItem("kept", "1");

  const reloaded = await reloadApp();

  expect(await screen.findByRole("button", { name: /Google/ })).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/login");
  expect(reloaded.store).not.toBe(store);
  expect(reloaded.store.getState().toast.toasts).toEqual([]);
  expect(sessionStorage.getItem("kept")).toBe("1");
  await pressBack();
  expect(getCurrentPath()).toBe("/welcome");
});

test("a reload drops the UI-state hash before the router reads the URL", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubLoginState(stubFetch(), null);
  renderApp("/login");
  // A modal's history entry, as a reload finds it after Back from ECPay.
  window.history.replaceState(window.history.state, "", "/login##");

  const { router } = await reloadApp();

  expect(router.state.location.hash).toBe("");
  expect(window.location.hash).toBe("");
  expect(await screen.findByRole("button", { name: /Google/ })).toBeInTheDocument();
});

test("a reload keeps any other hash", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubLoginState(stubFetch(), null);
  renderApp("/login");
  window.history.replaceState(window.history.state, "", "/login#section");

  const { router } = await reloadApp();

  expect(router.state.location.hash).toBe("#section");
});
