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

/**
 * Answers the login requests as the backend does. For `account`: `account/me` with
 * the account, the token refresh's session check, and the `account/open-session`
 * that every logged-in page sends when it opens. For null, as for a logged-out user,
 * whose access and refresh tokens are both missing or expired.
 */
export function stubLoginState(backend: FetchStub, account: Account | null): void {
  if (account === null) {
    backend.on("get", "account/me", { status: 401 });
    // Also replaces the session check that an earlier logged-in call answered.
    backend.on("get", "account/me?check_session=1", { status: 401 });
    backend.on("post", "account/refresh-token", { status: 401 });
    return;
  }
  backend.on("get", "account/me", { body: account });
  backend.on("get", "account/me?check_session=1", { body: {} });
  backend.on("post", "account/open-session", {});
}
