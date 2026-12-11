import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { DataRouter } from "react-router-dom";
import { expect } from "vitest";

import { stubLoginState } from "./account";
import { endRipples } from "./animation";
import type { FetchStub } from "./fetch";
import { getCurrentPath } from "./router";

/**
 * Answers as the backend does once the login has ended, as on logout. Unlike
 * `stubLoginState(backend, null)` alone, this also replaces the `{}` that an earlier
 * `stubLoginState(backend, account)` gave the token refresh's session check, which
 * would otherwise tell the page that another tab has refreshed the login.
 */
export function stubLoggedOut(backend: FetchStub): void {
  stubLoginState(backend, null);
  backend.on("get", "account/me?check_session=1", { status: 401 });
}

/** Answers the logout as the backend does: it ends the login and its cookies. */
export function answerLogout(backend: FetchStub): void {
  backend.on("post", "account/logout", () => {
    stubLoggedOut(backend);
    return { body: {} };
  });
}

/** Clicks 「登出」 on the settings page and returns the confirmation dialog. */
export async function openLogoutDialog(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: "登出" }));
  endRipples();
  return await screen.findByRole("dialog", { name: "登出" });
}

/**
 * Logs out from the settings page: clicks 「登出」 and confirms. Ends once the dialog
 * has left its history entry, which it does by going back after the logout succeeds;
 * a navigation the test starts before then would be undone by that step back, which a
 * user never sees. So only call this for a logout that succeeds.
 */
export async function logOut(router: DataRouter): Promise<void> {
  const dialog = await openLogoutDialog();
  let hasDialogLeft = false;
  const unsubscribe = router.subscribe((state) => {
    if (state.historyAction !== "POP") return;
    hasDialogLeft = true;
    unsubscribe();
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "登出" }));
  await waitFor(() => expect(hasDialogLeft).toBe(true));
}

/**
 * Moves to the dashboard, which a logged-out user cannot see: the router runs the
 * same login check as when the dashboard's URL is opened.
 */
export async function expectLoggedOut(router: DataRouter): Promise<void> {
  await act(() => router.navigate("/"));
  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));
}
