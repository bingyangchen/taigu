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
 * Answers the requests that read the login as the backend does: for `account`, its
 * `account/me` and an open session; for null, a logged-out user, whose access and
 * refresh tokens are both missing or expired.
 */
export function stubLoginState(backend: FetchStub, account: Account | null): void {
  if (account === null) {
    backend.on("get", "account/me", { status: 401 });
    backend.on("post", "account/refresh-token", { status: 401 });
    return;
  }
  backend.on("get", "account/me", { body: account });
  backend.on("get", "account/me?check_session=1", { body: {} });
}
