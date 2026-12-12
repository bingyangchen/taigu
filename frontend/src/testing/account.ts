import { onTestFinished } from "vitest";

import type { Account } from "../types";
import type { FetchStub } from "./fetch";

/** A Free plan account in the shape the backend's `account/me` returns. */
export const TEST_ACCOUNT: Account = {
  id: "1",
  email: "demo@example.com",
  username: "示範帳號",
  avatar_url: null,
  is_superuser: false,
  subscription: { plan: "free", market_refresh_interval_seconds: 600 },
};

/** `TEST_ACCOUNT` on the Standard plan, whose market data refreshes every 30 seconds. */
export const STANDARD_ACCOUNT: Account = {
  ...TEST_ACCOUNT,
  subscription: { plan: "standard", market_refresh_interval_seconds: 30 },
};

const CSRF_COOKIE = "csrftoken";

function setCsrfCookie(): void {
  document.cookie = `${CSRF_COOKIE}=test-csrf-token; path=/`;
}

function removeCsrfCookie(): void {
  document.cookie = `${CSRF_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
}

/**
 * Puts the browser in a login state and answers the login requests as the backend
 * does, until the current test ends. A call with null replaces every answer and the
 * cookie that an earlier call with an account set.
 *
 * For `account`: the `csrftoken` cookie that the backend sets with the account, which
 * write requests carry; `account/me` with the account; the token refresh's session
 * check; and the `account/open-session` that every logged-in page sends when it opens.
 *
 * For null, as for a logged-out user, whose access and refresh tokens are both missing
 * or expired: no `csrftoken` cookie, and 401 for `account/me`, the session check, the
 * token refresh and `account/open-session`.
 */
export function stubLoginState(backend: FetchStub, account: Account | null): void {
  onTestFinished(removeCsrfCookie);
  if (account === null) {
    removeCsrfCookie();
    backend.on("get", "account/me", { status: 401 });
    backend.on("get", "account/me?check_session=1", { status: 401 });
    backend.on("post", "account/refresh-token", { status: 401 });
    backend.on("post", "account/open-session", { status: 401 });
    return;
  }
  setCsrfCookie();
  backend.on("get", "account/me", { body: account });
  backend.on("get", "account/me?check_session=1", { body: {} });
  backend.on("post", "account/open-session", {});
}
