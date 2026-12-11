import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { DataRouter } from "react-router-dom";
import { expect } from "vitest";

import { stubLoginState } from "./account";
import { openUrl } from "./addressBar";
import { endRipples } from "./animation";
import type { FetchStub } from "./fetch";
import { getCurrentPath } from "./router";

/** Answers the logout as the backend does: it ends the login and its cookies. */
export function answerLogout(backend: FetchStub): void {
  backend.on("post", "account/logout", () => {
    stubLoginState(backend, null);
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
 * Opens the dashboard's URL in the tab, which loads the app anew and lands a
 * logged-out user on the welcome page.
 */
export async function expectLoggedOut(): Promise<void> {
  await openUrl("/");
  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));
}
