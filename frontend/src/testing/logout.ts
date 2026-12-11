import { fireEvent, waitFor, within } from "@testing-library/react";
import type { DataRouter } from "react-router-dom";
import { expect } from "vitest";

import { stubLoginState } from "./account";
import type { FetchStub } from "./fetch";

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

/**
 * Clicks 「登出」 in the settings page's logout dialog and waits until the dialog has
 * left its history entry, which it does by going back once the logout succeeds. A
 * navigation the test starts before then would be undone by that step back, which a
 * user never sees, so only call this for a logout that succeeds.
 */
export async function confirmLogout(
  router: DataRouter,
  dialog: HTMLElement,
): Promise<void> {
  let hasDialogLeft = false;
  const unsubscribe = router.subscribe((state) => {
    if (state.historyAction !== "POP") return;
    hasDialogLeft = true;
    unsubscribe();
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "登出" }));
  await waitFor(() => expect(hasDialogLeft).toBe(true));
}
